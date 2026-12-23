//! Tauri IPC commands for meeting summarisation.
//!
//! This is the only place the summary and transcript modules meet: the
//! summariser needs segments and the transcript's vocabulary, and gets both
//! handed to it here rather than reaching across for them.

use crate::commands::settings::StorageState;
use crate::errors::{Result, VeloError};
use crate::jobs::{JobGate, JobResource};
use crate::summary::{JobInput, Summary, SummaryState, SummaryStatus};
use crate::transcript::TranscriptState;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn summary_status(
    summary: State<'_, SummaryState>,
    storage: State<'_, StorageState>,
) -> Result<SummaryStatus> {
    summary.status(&storage.settings.load().summary)
}

/// The models the provider actually has. Used as the preflight before a
/// chained run, and to fill the model picker in settings.
#[tauri::command]
pub async fn summary_probe(
    summary: State<'_, SummaryState>,
    storage: State<'_, StorageState>,
) -> Result<Vec<String>> {
    let settings = storage.settings.load().summary;
    summary.probe(&settings).await
}

// Only the official endpoint may verify a replacement before it reaches Keychain.
fn deepseek_key<'a>(base: &str, key: &'a str) -> Result<&'a str> {
    let key = key.trim();
    let key = key.strip_prefix("Bearer ").unwrap_or(key).trim();
    if key.is_empty()
        || !key.bytes().all(|b| b.is_ascii_graphic())
        || !matches!(
            base.trim_end_matches('/'),
            "https://api.deepseek.com" | "https://api.deepseek.com/v1"
        )
    {
        return Err(VeloError::InvalidParameter(
            "Check the DeepSeek endpoint and API key".into(),
        ));
    }
    Ok(key)
}

#[tauri::command]
pub async fn summary_set_api_key(
    summary: State<'_, SummaryState>,
    storage: State<'_, StorageState>,
    key: String,
) -> Result<()> {
    let settings = storage.settings.load().summary;
    if settings.provider == "deepseek" {
        let key = deepseek_key(&settings.base_url, &key)?;
        crate::summary::transport::list_models(
            &crate::summary::transport::DeepSeek,
            &settings.base_url,
            Some(key),
        )
        .await?;
        return summary.set_api_key(&settings, key);
    }
    summary.set_api_key(&settings, &key)
}

#[tauri::command]
pub async fn summary_clear_api_key(
    summary: State<'_, SummaryState>,
    storage: State<'_, StorageState>,
) -> Result<()> {
    summary.clear_api_key(&storage.settings.load().summary)
}

#[tauri::command]
pub async fn summary_get(
    summary: State<'_, SummaryState>,
    path: String,
) -> Result<Option<Summary>> {
    Ok(summary.store.load(&path))
}

#[tauri::command]
pub async fn summary_generate(
    app: AppHandle,
    summary: State<'_, SummaryState>,
    transcripts: State<'_, TranscriptState>,
    storage: State<'_, StorageState>,
    jobs: State<'_, JobGate>,
    path: String,
) -> Result<()> {
    let settings = storage.settings.load();
    let api_key = summary.load_api_key(&settings.summary)?;

    let transcript = transcripts.store.load(&path).ok_or_else(|| {
        VeloError::InvalidParameter("There is no transcript for this file yet".into())
    })?;

    if transcript.model == crate::meeting::bot::AUDIO_MODEL
        && !local_ollama(
            &settings.summary.provider,
            &settings.summary.base_url,
            &settings.summary.model,
        )
    {
        return Err(VeloError::InvalidParameter(
            "Live audio requires local Ollama".into(),
        ));
    }
    let live_meeting = crate::meeting::is_recording(&transcripts, &path)
        || crate::meeting::bot::is_caption_source(&path, &transcript);
    summary.start(
        app,
        JobInput {
            path,
            transcript_language: transcript.language,
            segments: transcript.segments,
            settings: settings.summary,
            vocabulary: settings.transcript.prompt,
            api_key,
        },
        jobs.try_acquire(JobResource::ChatModel, "summary")?,
        live_meeting,
        transcript.created_at,
    )
}

#[tauri::command]
pub async fn summary_cancel(summary: State<'_, SummaryState>) -> Result<()> {
    summary.cancel();
    Ok(())
}

#[tauri::command]
pub async fn summary_delete(summary: State<'_, SummaryState>, path: String) -> Result<()> {
    summary.store.delete(&path)
}

fn local_ollama(provider: &str, base: &str, model: &str) -> bool {
    let name = model.trim().to_ascii_lowercase();
    provider == "ollama"
        && !name.ends_with(":cloud")
        && !name.ends_with("-cloud")
        && reqwest::Url::parse(base).is_ok_and(|url| {
            matches!(url.scheme(), "http" | "https")
                && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
                && url.username().is_empty()
                && url.password().is_none()
        })
}

#[cfg(test)]
mod tests {
    use super::local_ollama;
    #[test]
    fn deepseek_replacement_is_bound_to_the_official_host() {
        let host = "https://api.deepseek.com/";
        assert_eq!(super::deepseek_key(host, " Bearer test ").unwrap(), "test");
        assert!(super::deepseek_key(host, " ").is_err());
        assert!(super::deepseek_key(host, "a\nb").is_err());
        assert!(super::deepseek_key("https://api.deepseek.com.example.org", "test").is_err());
    }
    #[test]
    fn live_audio_stays_local() {
        let local = "http://127.0.0.1:11434";
        assert!(local_ollama("ollama", local, "qwen3"));
        assert!(!local_ollama("ollama", local, "model:cloud"));
        assert!(!local_ollama(
            "ollama",
            "http://localhost.example.com",
            "qwen3"
        ));
        assert!(!local_ollama("custom", local, "qwen3"));
    }
}
