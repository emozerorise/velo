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
    state.start(
        app,
        path,
        language.unwrap_or_else(|| "auto".into()),
        prompt.unwrap_or_default(),
        device.unwrap_or_default(),
        options.unwrap_or_default(),
        jobs.try_acquire(JobResource::Whisper, "transcript")?,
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
