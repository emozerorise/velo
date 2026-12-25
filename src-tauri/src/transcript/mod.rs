//! Offline transcription: extract audio with mpv, run it through whisper.cpp,
//! and cache the timestamped result next to the rest of Velo's state.

pub mod audio;
mod cloud;
pub mod edge;
pub mod engine;
pub mod options;
pub mod profile;
mod vad;
use options::{Options, Recognizer};
pub mod model;
pub mod speakers;
pub mod store;
pub mod types;
pub mod worker;

pub use store::TranscriptStore;
pub use types::{EngineStatus, ModelProgress, Transcript, TranscriptProgress, TranscriptSegment};

use crate::errors::{Result, VeloError};
use crate::jobs::JobLease;
use parking_lot::Mutex;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tracing::{info, warn};

pub struct TranscriptState {
    pub draft: Arc<Mutex<Option<(String, u64, speakers::Draft)>>>,
    pub grouping: Arc<AtomicBool>,
    pub profiling: Arc<AtomicBool>,
    pub store: Arc<TranscriptStore>,
    pub app_data_dir: PathBuf,
    /// The one transcription allowed to run at a time, with its cancel flag.
    pub active: Mutex<Option<ActiveJob>>,
    /// Set while the model is downloading, with its own cancel flag.
    pub download: Mutex<Option<Arc<AtomicBool>>>,
}

#[derive(Clone)]
pub struct ActiveJob {
    pub path: String,
    pub cancel: Arc<AtomicBool>,
}

/// Serialized in `velo://transcript-error` and `velo://transcript-model-error`.
#[derive(serde::Serialize, Clone)]
struct TranscriptError {
    path: String,
    message: String,
}

impl TranscriptState {
    pub fn new(app_handle: &tauri::AppHandle) -> Result<Self> {
        use tauri::Manager;
        let app_data_dir = app_handle
            .path()
            .app_data_dir()
            .map_err(|e| VeloError::Storage(format!("Could not get app data dir: {}", e)))?;

        Ok(Self {
            draft: Arc::default(),
            grouping: Arc::new(AtomicBool::new(false)),
            profiling: Arc::new(AtomicBool::new(false)),
            store: Arc::new(TranscriptStore::new(app_handle)?),
            app_data_dir,
            active: Mutex::new(None),
            download: Mutex::new(None),
        })
    }

    pub fn engine_status(&self) -> EngineStatus {
        let model_path = model::resolve(&self.app_data_dir);
        EngineStatus {
            typhoon_managed: edge::resolve(&self.app_data_dir)
                .is_some_and(|p| p == self.app_data_dir.join("typhoon-edge-33m"))
                && std::env::var_os("VELO_TYPHOON_MODEL").is_none(),
            typhoon_ready: edge::resolve(&self.app_data_dir).is_some(),
            ready: model_path.is_some(),
            model_path: model_path.map(|p| p.to_string_lossy().into_owned()),
            model_name: model::MODEL_FILE.to_string(),
            model_bytes: model::MODEL_BYTES,
            downloading: self.download.lock().is_some(),
            model_managed: model::managed(&self.app_data_dir).is_some(),
        }
    }

    /// Delete the downloaded model. Refuses while it is in use, since the
    /// running job would keep working off a file the user thinks is gone.
    pub fn remove_model(&self, typhoon: bool) -> Result<u64> {
        if self.active.lock().is_some() {
            return Err(VeloError::InvalidParameter(
                "A transcription is still running".into(),
            ));
        }
        if self.download.lock().is_some() {
            return Err(VeloError::InvalidParameter(
                "The model is still downloading".into(),
            ));
        }

        if typhoon {
            return edge::install::remove(&self.app_data_dir);
        }
        model::remove(&self.app_data_dir)
    }

    pub fn cancel(&self) {
        if let Some(job) = self.active.lock().as_ref() {
            job.cancel.store(true, Ordering::Relaxed);
        }
    }

    pub fn cancel_download(&self) {
        if let Some(cancel) = self.download.lock().as_ref() {
            cancel.store(true, Ordering::Relaxed);
        }
    }

    /// Fetch the model, reporting bytes as they arrive. Errors if one is
    /// already on its way, so two panels cannot race for the same file.
    pub async fn download_model(&self, app: AppHandle, typhoon: bool) -> Result<()> {
        let cancel = {
            let mut download = self.download.lock();
            if download.is_some() {
                return Err(VeloError::InvalidParameter(
                    "The model is already downloading".into(),
                ));
            }
            let cancel = Arc::new(AtomicBool::new(false));
            *download = Some(cancel.clone());
            cancel
        };

        let progress_app = app.clone();
        let progress = move |received, total| {
            let _ = progress_app.emit(
                "velo://transcript-model-progress",
                ModelProgress { received, total },
            );
        };
        let result = if typhoon {
            edge::install::download(&self.app_data_dir, cancel, progress).await
        } else {
            model::download(&self.app_data_dir, cancel, progress).await
        };

        *self.download.lock() = None;

        match result {
            Ok(_) => {
                let _ = app.emit("velo://transcript-model-ready", ());
                Ok(())
            }
            Err(e) => {
                warn!("model download failed");
                Err(e)
            }
        }
    }

    /// Kick off extraction + transcription on a worker thread. Progress and
    /// the finished transcript arrive as `velo://transcript-*` events, so the
    /// UI never blocks on a job that can run for an hour.
    #[allow(clippy::too_many_arguments)]
    pub fn start(
        &self,
        app: AppHandle,
        media_path: String,
        language: String,
        prompt: String,
        device: engine::TranscriptionDevice,
        mut options: Options,
        lease: JobLease,
        after_recognition: impl FnOnce(&mut Transcript, &std::path::Path, &AtomicBool) + Send + 'static,
    ) -> Result<()> {
        let store = self.store.clone();
        let work_dir = store.work_dir()?;
        let mut active = self.active.lock();
        if active.is_some() {
            return Err(VeloError::InvalidParameter(
                "A transcription is already running".into(),
            ));
        }

        let edge = edge::resolve(&self.app_data_dir);
        options.resolve(language == "th", edge.is_some())?;
        let resolve = |kind| {
            if kind == Recognizer::Typhoon {
                edge.clone()
            } else {
                model::resolve(&self.app_data_dir)
            }
        };
        let original = options.model;
        let model = resolve(original)
            .or_else(|| {
                let other = options.backup(&language)?;
                let path = resolve(other)?;
                options.model = other;
                options.threads = Some(if other == Recognizer::Typhoon { 2 } else { 4 });
                Some(path)
            })
            .ok_or_else(|| {
                VeloError::InvalidParameter("The speech model has not been downloaded yet".into())
            })?;
        if original != options.model {
            notify_model_change(&app, &media_path, options.model);
        }

        let cancel = Arc::new(AtomicBool::new(false));
        *active = Some(ActiveJob {
            path: media_path.clone(),
            cancel: cancel.clone(),
        });
        drop(active);

        let failure_cancel = cancel.clone();
        let failure_app = app.clone();

        std::thread::Builder::new()
            .name("velo-transcribe".into())
            .spawn(move || {
                let cleanup = TranscriptCleanup {
                    app: app.clone(),
                    cancel: cancel.clone(),
                };
                let wav = work_dir.join("job.wav");
                let result = run_job(
                    &app,
                    &model,
                    &media_path,
                    &language,
                    &prompt,
                    device,
                    &options,
                    original != options.model,
                    &wav,
                    &cancel,
                )
                .and_then(|mut transcript| {
                    // Reuse the extracted audio before publishing a single revision
                    // to the cache and the chained summary listener.
                    after_recognition(&mut transcript, &wav, &cancel);
                    if cancel.load(Ordering::Relaxed) {
                        return Err(VeloError::Player("Transcription cancelled".into()));
                    }
                    store.save(&transcript)?;
                    Ok(transcript)
                });
                let _ = std::fs::remove_file(&wav);

                // A ready listener may immediately acquire the decoder for speaker review.
                drop(cleanup);
                drop(lease);
                match result {
                    Ok(transcript) => {
                        info!("transcript ready");
                        let _ = app.emit("velo://transcript-ready", transcript);
                    }
                    Err(e) => {
                        warn!("transcription failed");
                        let _ = app.emit(
                            "velo://transcript-error",
                            TranscriptError {
                                path: media_path.clone(),
                                message: e.to_string(),
                            },
                        );
                    }
                }
            })
            .map_err(|_| {
                drop(TranscriptCleanup {
                    app: failure_app,
                    cancel: failure_cancel,
                });
                VeloError::Player("Could not start transcription".into())
            })?;

        Ok(())
    }
}

#[derive(Clone, serde::Serialize)]
struct TranscriptDeviceEvent {
    path: String,
    #[serde(flatten)]
    status: engine::ExecutionStatus,
}

struct TranscriptCleanup {
    app: AppHandle,
    cancel: Arc<AtomicBool>,
}
impl Drop for TranscriptCleanup {
    fn drop(&mut self) {
        if let Some(state) = app_state(&self.app) {
            let mut active = state.active.lock();
            if active
                .as_ref()
                .is_some_and(|job| Arc::ptr_eq(&job.cancel, &self.cancel))
            {
                *active = None;
            }
        }
    }
}

fn app_state(app: &AppHandle) -> Option<tauri::State<'_, TranscriptState>> {
    use tauri::Manager;
    app.try_state::<TranscriptState>()
}

fn notify_model_change(app: &AppHandle, path: &str, model: Recognizer) {
    let _ = app.emit(
        "velo://transcript-model-fallback",
        serde_json::json!({"path":path,"model":model}),
    );
}

#[allow(clippy::too_many_arguments)]
fn run_job(
    app: &AppHandle,
    model: &std::path::Path,
    media_path: &str,
    language: &str,
    prompt: &str,
    device: engine::TranscriptionDevice,
    options: &Options,
    mut fallback: bool,
    wav: &std::path::Path,
    cancel: &Arc<AtomicBool>,
) -> Result<Transcript> {
    let started = std::time::Instant::now();
    let emit = {
        let app = app.clone();
        let path = media_path.to_string();
        move |stage: &str, progress: f64, cloud| {
            let _ = app.emit(
                "velo://transcript-progress",
                TranscriptProgress {
                    path: path.clone(),
                    stage: stage.to_string(),
                    progress,
                    cloud,
                },
            );
        }
    };

    let source = std::cell::RefCell::new(cloud::monitor(media_path));
    let extracting = |p| emit("extracting", p, source.borrow_mut()());
    extracting(-1.0);
    audio::extract(media_path, wav, cancel, &extracting)?;
    let samples = audio::read_samples(wav)?;

    emit("transcribing", -1.0, None);
    let transcribe_progress: engine::ProgressFn = {
        let emit = emit.clone();
        Arc::new(move |p| emit("transcribing", p, None))
    };
    let mut selected = options.clone();
    let mut current = model.to_path_buf();
    let execution = Arc::new(Mutex::new(None));
    let (detected, segments, vocabulary, typhoon) = loop {
        let options = &selected;
        let vocabulary = options.vocabulary(prompt);
        let typhoon = options.model == Recognizer::Typhoon;
        let result = engine::transcribe_configured(
            &current,
            &samples,
            if language == "th-en" { "th" } else { language },
            if typhoon { prompt } else { &vocabulary },
            cancel,
            transcribe_progress.clone(),
            if typhoon {
                engine::TranscriptionDevice::Cpu
            } else {
                device
            },
            options,
            {
                let app = app.clone();
                let path = media_path.to_string();
                let execution = execution.clone();
                Arc::new(move |status| {
                    *execution.lock() = Some(status.clone());
                    let _ = app.emit(
                        "velo://transcript-device",
                        TranscriptDeviceEvent {
                            path: path.clone(),
                            status,
                        },
                    );
                })
            },
        );
        match result {
            Ok((detected, segments)) => break (detected, segments, vocabulary, typhoon),
            Err(error) => {
                let Some(backup) = options.backup(language) else {
                    return Err(error);
                };
                if fallback || cancel.load(Ordering::Relaxed) {
                    return Err(error);
                }
                let Some(state) = app_state(app) else {
                    return Err(error);
                };
                let alternative = if typhoon {
                    model::resolve(&state.app_data_dir)
                } else {
                    edge::resolve(&state.app_data_dir)
                };
                let Some(path) = alternative else {
                    return Err(error);
                };
                current = path;
                selected.model = backup;
                selected.threads = Some(if typhoon { 4 } else { 2 });
                fallback = true;
                notify_model_change(app, media_path, backup);
            }
        }
    };
    if cancel.load(Ordering::Relaxed) {
        return Err(VeloError::Player("Transcription cancelled".into()));
    }
    if segments.is_empty() && (selected.vad || typhoon) {
        return Err(VeloError::Player("No speech detected".into()));
    }
    let transcript = Transcript {
        speakers: None,
        run: Some(types::RunStats {
            elapsed_ms: started.elapsed().as_millis() as u64,
            mode: options.mode,
            model_fallback: fallback,
            execution: execution.lock().clone(),
            requested_language: language.into(),
        }),
        path: media_path.to_string(),
        language: detected,
        model: if typhoon {
            "typhoon-edge-33m".into()
        } else {
            current
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default()
        },
        prompt: vocabulary,
        created_at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0),
        segments,
    };

    Ok(transcript)
}
