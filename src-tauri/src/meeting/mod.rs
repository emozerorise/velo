pub mod bot;
mod captions;
#[cfg(any(target_os = "macos", target_os = "windows"))]
mod capture;
#[cfg(any(test, target_os = "macos", target_os = "windows"))]
mod mix;
mod wave;

use crate::{
    dictation::{
        audio::has_speech_energy,
        permission::{request_microphone_permission, MicPermission},
    },
    jobs::{JobCancel, JobGate, JobResource},
    transcript::{engine, model, types::TranscriptSegment, TranscriptState},
};
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc,
    },
};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::oneshot;

type Result<T> = std::result::Result<T, String>;

#[derive(Serialize)]
pub struct Devices {
    inputs: Vec<String>,
    system: bool,
    default_mic: Option<String>,
}

#[derive(Clone, Serialize)]
struct CaptureProgress {
    elapsed: f64,
    mic: f32,
    system: f32,
}

#[derive(Clone, Serialize)]
struct CaptureEvent {
    id: String,
    progress: Option<CaptureProgress>,
    ended: bool,
    error: Option<String>,
}

#[derive(Clone, Default)]
pub struct MeetingCapture {
    active: Arc<Mutex<Option<Session>>>,
    preview: Arc<Mutex<Option<PreviewJob>>>,
}

struct PreviewJob {
    id: String,
    cancel: JobCancel,
}

struct Session {
    id: String,
    paused: Arc<AtomicBool>,
    stopped: Arc<AtomicBool>,
    permission: JobCancel,
    clock: Arc<AtomicU64>,
    recording: bool,
    caption_bridge: Option<captions::Bridge>,
}

impl MeetingCapture {
    pub fn stop(&self) {
        if let Some(session) = self.active.lock().as_ref() {
            session.permission.cancel();
            session.stopped.store(true, Ordering::Release);
        }
        if let Some(preview) = self.preview.lock().as_ref() {
            preview.cancel.cancel();
        }
    }
}

fn valid_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| {
            if [8, 13, 18, 23].contains(&i) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}

fn directory(state: &TranscriptState) -> PathBuf {
    state.app_data_dir.join("meetings")
}

pub(crate) fn is_recording(state: &TranscriptState, path: &str) -> bool {
    let Ok(root) = directory(state).canonicalize() else {
        return false;
    };
    let Ok(path) = Path::new(path).canonicalize() else {
        return false;
    };
    path.parent() == Some(root.as_path())
        && path.extension().is_some_and(|extension| extension == "wav")
        && path
            .file_stem()
            .and_then(|id| id.to_str())
            .is_some_and(valid_id)
        && path.with_extension("json").is_file()
}

fn audio_path(root: &Path, id: &str) -> Result<PathBuf> {
    if !valid_id(id) {
        return Err("invalid".into());
    }
    Ok(root.join(format!("{id}.wav")))
}

#[tauri::command]
pub async fn meeting_devices() -> Result<Devices> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    return capture::devices();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    Ok(Devices {
        inputs: Vec::new(),
        system: false,
        default_mic: None,
    })
}

#[tauri::command]
pub async fn meeting_start(
    app: AppHandle,
    meeting: State<'_, MeetingCapture>,
    transcript: State<'_, TranscriptState>,
    id: String,
    source: Option<String>,
    microphone: Option<String>,
    check_only: Option<bool>,
) -> Result<()> {
    let root = directory(&transcript);
    let path = audio_path(&root, &id)?;
    let path = if check_only.unwrap_or_default() {
        None
    } else {
        fs::create_dir_all(&root).map_err(|_| "storage")?;
        Some(path)
    };
    let paused = Arc::new(AtomicBool::new(false));
    let stopped = Arc::new(AtomicBool::new(false));
    let permission = JobCancel::new();
    let clock = Arc::new(AtomicU64::new(0));
    {
        let mut active = meeting.active.lock();
        if active.is_some() {
            return Err("busy".into());
        }
        *active = Some(Session {
            id: id.clone(),
            paused: paused.clone(),
            stopped: stopped.clone(),
            permission: permission.clone(),
            clock: clock.clone(),
            recording: path.is_some(),
            caption_bridge: None,
        });
    }
    let allowed = request_microphone_permission(permission).await;
    if !matches!(allowed, Ok(MicPermission::Granted)) || stopped.load(Ordering::Acquire) {
        meeting.active.lock().take();
        return Err("permission".into());
    }

    let (sender, receiver) = oneshot::channel();
    let active = meeting.inner().clone();
    let thread_result = std::thread::Builder::new()
        .name("velo-meeting-capture".into())
        .spawn(move || {
            let mut ready = Some(sender);
            #[cfg(any(target_os = "macos", target_os = "windows"))]
            let result = capture::run(
                capture::Inputs {
                    path,
                    source,
                    microphone,
                },
                paused,
                stopped,
                &mut ready,
                |progress| {
                    clock.store(
                        (progress.elapsed * 1000.0).round() as u64,
                        Ordering::Release,
                    );
                    let _ = app.emit(
                        "velo://meeting-capture",
                        CaptureEvent {
                            id: id.clone(),
                            progress: Some(progress),
                            ended: false,
                            error: None,
                        },
                    );
                },
            );
            #[cfg(not(any(target_os = "macos", target_os = "windows")))]
            let result: Result<()> = {
                let _ = (path, source, microphone, paused, stopped, clock);
                Err("device".into())
            };
            active.active.lock().take();
            if let Some(sender) = ready {
                let _ = sender.send(result);
            } else {
                let _ = app.emit(
                    "velo://meeting-capture",
                    CaptureEvent {
                        id,
                        progress: None,
                        ended: true,
                        error: result.err(),
                    },
                );
            }
        });
    if thread_result.is_err() {
        meeting.active.lock().take();
        return Err("device".into());
    }
    receiver.await.map_err(|_| "device")?
}

#[tauri::command]
pub async fn meeting_control(
    state: State<'_, MeetingCapture>,
    id: String,
    action: String,
) -> Result<()> {
    let mut active = state.active.lock();
    let session = active
        .as_mut()
        .filter(|session| session.id == id)
        .ok_or("ended")?;
    match action.as_str() {
        "pause" => session.paused.store(true, Ordering::Release),
        "resume" => session.paused.store(false, Ordering::Release),
        "stop" => {
            session.caption_bridge.take();
            session.stopped.store(true, Ordering::Release);
            session.permission.cancel();
        }
        _ => return Err("invalid".into()),
    }
    Ok(())
}

#[tauri::command]
pub fn meeting_pair_captions(
    app: AppHandle,
    state: State<'_, MeetingCapture>,
    id: String,
) -> Result<String> {
    let mut active = state.active.lock();
    let session = active
        .as_mut()
        .filter(|active| {
            active.id == id && active.recording && !active.stopped.load(Ordering::Acquire)
        })
        .ok_or("ended")?;
    let (bridge, pairing_code) =
        captions::Bridge::start(app, id, session.clock.clone(), session.paused.clone())?;
    session.caption_bridge = Some(bridge);
    Ok(pairing_code)
}

#[tauri::command]
pub fn meeting_unpair_captions(state: State<'_, MeetingCapture>, id: String) {
    if let Some(session) = state
        .active
        .lock()
        .as_mut()
        .filter(|active| active.id == id)
    {
        session.caption_bridge.take();
    }
}

#[tauri::command]
pub async fn meeting_save(
    state: State<'_, TranscriptState>,
    id: String,
    record: Value,
) -> Result<()> {
    let root = directory(&state);
    audio_path(&root, &id)?;
    if record["id"].as_str() != Some(&id) {
        return Err("invalid".into());
    }
    fs::create_dir_all(&root).map_err(|_| "storage")?;
    let bytes = serde_json::to_vec(&record).map_err(|_| "invalid")?;
    let temp = root.join(format!("{id}.tmp"));
    fs::write(&temp, bytes).map_err(|_| "storage")?;
    fs::rename(&temp, root.join(format!("{id}.json"))).map_err(|_| "storage".into())
}

#[tauri::command]
pub async fn meeting_list(state: State<'_, TranscriptState>) -> Result<Vec<Value>> {
    let root = directory(&state);
    let entries = match fs::read_dir(&root) {
        Ok(entries) => entries,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(_) => return Err("storage".into()),
    };
    Ok(entries
        .filter_map(|entry| {
            let path = entry.ok()?.path();
            let id = path.file_stem()?.to_str()?;
            if path.extension()?.to_str()? != "json" || !audio_path(&root, id).ok()?.is_file() {
                return None;
            }
            let mut value: Value = serde_json::from_slice(&fs::read(&path).ok()?).ok()?;
            if value["id"].as_str() != Some(id) {
                return None;
            }
            let seconds = wave::duration(&audio_path(&root, id).ok()?).ok()?;
            value["duration"] = serde_json::json!(seconds);
            Some(value)
        })
        .collect())
}

#[tauri::command]
pub async fn meeting_recording(state: State<'_, TranscriptState>, id: String) -> Result<String> {
    audio_path(&directory(&state), &id)?
        .canonicalize()
        .map_err(|_| "storage")?
        .into_os_string()
        .into_string()
        .map_err(|_| "storage".into())
}

fn check_range(start: f64, end: f64) -> Result<()> {
    if !start.is_finite()
        || !end.is_finite()
        || start < 0.0
        || end <= start
        || end - start > 60.0
        || end > 60.0 * 60.0 * 12.0 + 1.0
    {
        return Err("invalid".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn meeting_clip(
    state: State<'_, TranscriptState>,
    id: String,
    start: f64,
    end: f64,
) -> Result<tauri::ipc::Response> {
    check_range(start, end)?;
    let path = audio_path(&directory(&state), &id)?;
    Ok(tauri::ipc::Response::new(
        wave::clip(&path, start, end).map_err(|_| "storage")?,
    ))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn meeting_transcribe(
    state: State<'_, TranscriptState>,
    meeting: State<'_, MeetingCapture>,
    storage: State<'_, crate::commands::StorageState>,
    jobs: State<'_, JobGate>,
    id: String,
    start: f64,
    end: f64,
) -> Result<Vec<TranscriptSegment>> {
    check_range(start, end)?;
    let path = audio_path(&directory(&state), &id)?;
    let model = model::resolve(&state.app_data_dir).ok_or("model")?;
    let lease = jobs
        .try_acquire(JobResource::Whisper, "live-meeting")
        .map_err(|_| "busy")?;
    let cancel = JobCancel::new();
    *meeting.preview.lock() = Some(PreviewJob {
        id,
        cancel: cancel.clone(),
    });
    let preview = meeting.preview.clone();
    let settings = storage.settings.load().transcript;
    tauri::async_runtime::spawn_blocking(move || {
        // Release the shared Whisper lease only after its worker has exited.
        let result = (|| {
            let samples = wave::pcm(&path, start, end).map_err(|_| "storage")?;
            if !has_speech_energy(&samples) {
                return Ok(Vec::new());
            }
            let (_, mut lines) = engine::transcribe_with_fallback(
                &model,
                &samples,
                &settings.language,
                &settings.prompt,
                &cancel.flag(),
                Arc::new(|_| {}),
                settings.device,
                Arc::new(|_| {}),
            )
            .map_err(|_| "transcription")?;
            for line in &mut lines {
                line.start = (start + line.start).min(end);
                line.end = (start + line.end).min(end);
            }
            lines.retain(|line| line.end > line.start);
            Ok(lines)
        })();
        preview.lock().take();
        drop(lease);
        result
    })
    .await
    .map_err(|_| "transcription")?
}

#[tauri::command]
pub fn meeting_cancel_preview(meeting: State<'_, MeetingCapture>, id: String) {
    if let Some(preview) = meeting
        .preview
        .lock()
        .as_ref()
        .filter(|preview| preview.id == id)
    {
        preview.cancel.cancel();
    }
}
