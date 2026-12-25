//! Tauri IPC commands for offline transcription.

use crate::errors::Result;
use crate::jobs::{JobGate, JobResource};
use crate::transcript::{EngineStatus, Transcript, TranscriptState};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn transcript_engine_status(state: State<'_, TranscriptState>) -> Result<EngineStatus> {
    Ok(state.engine_status())
}

#[tauri::command]
pub async fn transcript_download_model(
    typhoon: Option<bool>,
    app: AppHandle,
    state: State<'_, TranscriptState>,
) -> Result<()> {
    state.download_model(app, typhoon.unwrap_or_default()).await
}

#[tauri::command]
pub async fn transcript_cancel_download(state: State<'_, TranscriptState>) -> Result<()> {
    state.cancel_download();
    Ok(())
}

/// Returns the bytes freed, so the UI can report what it recovered.
#[tauri::command]
pub async fn transcript_remove_model(
    typhoon: Option<bool>,
    state: State<'_, TranscriptState>,
    jobs: State<'_, JobGate>,
) -> Result<u64> {
    let _lease = jobs.try_acquire(JobResource::Whisper, "remove-model")?;
    state.remove_model(typhoon.unwrap_or_default())
}

#[tauri::command]
pub async fn transcript_get(
    state: State<'_, TranscriptState>,
    path: String,
) -> Result<Option<Transcript>> {
    Ok(state.store.load(&path))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn transcript_generate(
    options: Option<crate::transcript::options::Options>,
    app: AppHandle,
    state: State<'_, TranscriptState>,
    jobs: State<'_, JobGate>,
    path: String,
    language: Option<String>,
    prompt: Option<String>,
    device: Option<crate::transcript::engine::TranscriptionDevice>,
) -> Result<()> {
    use tauri::Manager;
    let settings = app
        .state::<super::settings::StorageState>()
        .settings
        .load()
        .summary;
    let root = state.app_data_dir.join("speaker-ai");
    let gate = jobs.inner().clone();
    let handle = app.clone();
    state.start(
        app,
        path,
        language.unwrap_or_else(|| "auto".into()),
        prompt.unwrap_or_default(),
        device.unwrap_or_default(),
        options.unwrap_or_default(),
        jobs.try_acquire(JobResource::Whisper, "transcript")?,
        move |t, wav, cancel| {
            if !super::summary::can_auto_name(&settings) || t.segments.is_empty() {
                return;
            }
            use tauri::Emitter;
            let _ = handle.emit(
                "velo://transcript-progress",
                crate::transcript::TranscriptProgress {
                    path: t.path.clone(),
                    stage: "naming".into(),
                    progress: -1.0,
                    cloud: None,
                },
            );
            let Some(draft) = crate::transcript::speakers::from_wav(t, &root, wav, cancel) else {
                return;
            };
            let Ok(_lease) = gate.try_acquire(JobResource::ChatModel, "automatic-speakers") else {
                return;
            };
            let Ok(key) = handle
                .state::<crate::summary::SummaryState>()
                .load_api_key(&settings)
            else {
                return;
            };
            // Name extraction is optional. An unavailable model must never discard ASR.
            if tauri::async_runtime::block_on(super::summary::auto_name(
                t,
                draft,
                &settings,
                key.as_deref(),
                cancel,
            ))
            .is_err()
            {
                tracing::warn!("automatic speaker naming unavailable");
            }
        },
    )
}

#[tauri::command]
pub async fn transcript_cancel(state: State<'_, TranscriptState>) -> Result<()> {
    state.cancel();
    Ok(())
}

#[tauri::command]
pub async fn transcript_delete(state: State<'_, TranscriptState>, path: String) -> Result<()> {
    state.store.delete(&path)
}

#[tauri::command]
pub async fn transcript_profile(
    force: bool,
    state: State<'_, TranscriptState>,
    jobs: State<'_, JobGate>,
) -> Result<crate::transcript::profile::Profile> {
    let lease = jobs.try_acquire(JobResource::Whisper, "benchmark")?;
    let root = state.app_data_dir.clone();
    let cancel = state.profiling.clone();
    cancel.store(false, std::sync::atomic::Ordering::Relaxed);
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        crate::transcript::profile::run(&root, force, &cancel)
    })
    .await
    .map_err(|e| crate::errors::VeloError::Player(e.to_string()))?
}

#[tauri::command]
pub fn transcript_stop_profile(state: State<'_, TranscriptState>) {
    state
        .profiling
        .store(true, std::sync::atomic::Ordering::Relaxed);
}

pub(super) fn speaker_source(
    state: &TranscriptState,
    path: &str,
    revision: u64,
) -> Result<Transcript> {
    state
        .store
        .load(path)
        .filter(|t| {
            t.path == path
                && !path.starts_with("meet-captions/")
                && t.revision() == revision
                && !t.segments.is_empty()
        })
        .ok_or_else(|| crate::errors::VeloError::InvalidParameter("Transcript changed".into()))
}

#[tauri::command]
pub async fn speaker_groups(
    state: State<'_, TranscriptState>,
    jobs: State<'_, JobGate>,
    path: String,
    revision: u64,
) -> Result<crate::transcript::speakers::Draft> {
    let lease = jobs.try_acquire(JobResource::Whisper, "speaker-groups")?;
    let transcript = speaker_source(&state, &path, revision)?;
    let work = state.store.work_dir()?;
    let drafts = state.draft.clone();
    let root = state.app_data_dir.join("speaker-ai");
    let cancel = state.grouping.clone();
    cancel.store(false, std::sync::atomic::Ordering::Relaxed);
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        let d = crate::transcript::speakers::analyse(&transcript, &work, &root, &cancel)?;
        *drafts.lock() = Some((path, revision, d.clone()));
        Ok(d)
    })
    .await
    .map_err(|e| crate::errors::VeloError::Player(e.to_string()))?
}

#[tauri::command]
pub fn speaker_cancel(state: State<'_, TranscriptState>) {
    state
        .grouping
        .store(true, std::sync::atomic::Ordering::Relaxed);
}

#[tauri::command]
pub fn speaker_save(
    state: State<'_, TranscriptState>,
    jobs: State<'_, JobGate>,
    path: String,
    revision: u64,
    groups: Vec<Option<usize>>,
    names: Vec<String>,
    draft_id: Option<String>,
) -> Result<Transcript> {
    let _lease = jobs.try_acquire(JobResource::Whisper, "speaker-save")?;
    let _chat = jobs.try_acquire(JobResource::ChatModel, "speaker-save")?;
    let mut transcript = speaker_source(&state, &path, revision)?;
    if let Some(id) = draft_id.as_ref() {
        let draft = state.draft.lock();
        let (_, _, d) = draft
            .as_ref()
            .filter(|(p, r, d)| p == &path && *r == revision && &d.id == id)
            .ok_or_else(|| {
                crate::errors::VeloError::InvalidParameter("Speaker review expired".into())
            })?;
        transcript.segments = d.segments.clone();
        transcript.set_speakers(groups, names)?;
        if let Some(s) = &mut transcript.speakers {
            s.review = Some(d.review.clone())
        }
    } else {
        transcript.set_speakers(groups, names)?;
    }
    state.store.save(&transcript)?;
    Ok(transcript)
}
