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

    let mut transcript = transcripts.store.load(&path).ok_or_else(|| {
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
    let revision = transcript.revision();
    if crate::summary::prompt::resolve_language(&settings.summary.language, &transcript.language)
        == "th"
    {
        if let Some(speakers) = &mut transcript.speakers {
            // Only change the in-memory labels, never the saved roster or actual speech.
            for name in &mut speakers.names {
                *name = thai_speaker_label(name);
            }
        }
    }
    transcript.attribute();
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
        revision,
    )
}

fn thai_speaker_label(name: &str) -> String {
    let titled = [
        "คุณ",
        "พี่",
        "น้อง",
        "อาจารย์",
        "อ.",
        "ดร.",
        "นาย",
        "นาง",
        "หมอ",
        "ท่าน",
        "ผู้พูด",
        "ทีม",
        "ฝ่าย",
        "พนักงาน",
        "หัวหน้า",
    ];
    if name.starts_with(|c: char| ('ก'..='ฮ').contains(&c))
        && !titled.iter().any(|title| name.starts_with(title))
    {
        format!("คุณ{name}")
    } else {
        name.to_owned()
    }
}

#[test]
fn polite_labels_preserve_existing_titles_and_unknown_speakers() {
    assert_eq!(thai_speaker_label("มายด์"), "คุณมายด์");
    for label in ["พี่ต้น", "คุณมายด์", "ดร.สมชาย", "", "AI"]
    {
        assert_eq!(thai_speaker_label(label), label);
    }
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

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NameRequest {
    id: String,
    path: String,
    revision: u64,
    draft_id: Option<String>,
    provider: String,
    model: String,
    base_url: String,
    allow_remote: bool,
}

#[tauri::command]
pub fn speaker_names_cancel(summary: State<'_, SummaryState>, id: String) {
    if let Some((active, token)) = summary.name_job.lock().as_ref() {
        if active == &id {
            token.cancel()
        }
    }
}

#[tauri::command]
pub async fn speaker_names(
    summary: State<'_, SummaryState>,
    transcripts: State<'_, TranscriptState>,
    storage: State<'_, StorageState>,
    jobs: State<'_, JobGate>,
    request: NameRequest,
) -> Result<Vec<crate::summary::speaker_names::Suggestion>> {
    let settings = storage.settings.load().summary;
    let local = local_ollama(&settings.provider, &settings.base_url, &settings.model);
    let invalid = || VeloError::InvalidParameter("Speaker context changed".into());
    if settings.provider != request.provider
        || settings.base_url != request.base_url
        || settings.model != request.model
        || settings.model.trim().is_empty()
        || (!local && !request.allow_remote)
    {
        return Err(invalid());
    }
    let t = super::transcript::speaker_source(&transcripts, &request.path, request.revision)?;
    if (t.model == crate::meeting::bot::AUDIO_MODEL && !local)
        || crate::meeting::bot::is_caption_source(&request.path, &t)
    {
        return Err(invalid());
    }
    let (rows, groups) = if let Some(id) = request.draft_id {
        let locked = transcripts.draft.lock();
        let (_, _, d) = locked
            .as_ref()
            .filter(|(p, r, d)| p == &request.path && *r == request.revision && d.id == id)
            .ok_or_else(invalid)?;
        (d.segments.clone(), d.groups.clone())
    } else {
        (t.segments, t.speakers.ok_or_else(invalid)?.groups)
    };
    let _lease = jobs.try_acquire(JobResource::ChatModel, "speaker-names")?;
    let key = summary.load_api_key(&settings)?;
    let token = crate::jobs::JobCancel::new();
    let flag = token.flag();
    *summary.name_job.lock() = Some((request.id, token.clone()));
    let result = tokio::select! {
        _=token.cancelled()=>Err(invalid()),
        output=crate::summary::speaker_names::suggest(&settings,key.as_deref(),&rows,&groups,&flag)=>output,
    };
    summary.name_job.lock().take();
    result
}

pub(super) fn can_auto_name(settings: &crate::storage::settings_store::SummarySettings) -> bool {
    !settings.model.trim().is_empty()
        && local_ollama(&settings.provider, &settings.base_url, &settings.model)
}

pub(super) async fn auto_name(
    t: &mut crate::transcript::Transcript,
    draft: crate::transcript::speakers::Draft,
    settings: &crate::storage::settings_store::SummarySettings,
    key: Option<&str>,
    cancel: &std::sync::atomic::AtomicBool,
) -> Result<Vec<crate::summary::speaker_names::Suggestion>> {
    if !can_auto_name(settings)
        || !draft.review.ai
        || t.speakers.is_some()
        || t.path.starts_with("meet-captions/")
        || cancel.load(std::sync::atomic::Ordering::Relaxed)
    {
        return Ok(vec![]);
    }
    if draft.groups.iter().all(Option::is_none) {
        return Ok(vec![]);
    }
    let guesses = tokio::time::timeout(
        std::time::Duration::from_secs(90),
        crate::summary::speaker_names::suggest(
            settings,
            key,
            &draft.segments,
            &draft.groups,
            cancel,
        ),
    )
    .await
    .map_err(|_| VeloError::Summary("speaker_names_timeout".into()))??;
    if !guesses.is_empty() && !cancel.load(std::sync::atomic::Ordering::Relaxed) {
        apply_names(t, draft, &guesses)?;
    }
    Ok(guesses)
}

fn apply_names(
    t: &mut crate::transcript::Transcript,
    draft: crate::transcript::speakers::Draft,
    guesses: &[crate::summary::speaker_names::Suggestion],
) -> Result<()> {
    let Some(last) = draft.groups.iter().flatten().max() else {
        return Ok(());
    };
    let mut names = vec![String::new(); last + 1];
    for guess in guesses {
        if guess.automatic(&draft.segments, &draft.review.flags) {
            names[guess.group].clone_from(&guess.name);
        }
    }
    // Keep anonymous groups available for review even when all names were withheld.
    let mut named = t.clone();
    named.segments = draft.segments;
    named.set_speakers(draft.groups, names)?;
    if let Some(s) = &mut named.speakers {
        s.review = Some(draft.review);
    }
    *t = named;
    Ok(())
}

#[tokio::test]
#[ignore = "Needs an explicit recording, local diarization and Ollama"]
async fn automatic_recording() {
    use crate::transcript::{audio, speakers, Transcript};
    let file = std::path::PathBuf::from(std::env::var("VELO_DIAR_TRANSCRIPT").unwrap());
    let root = file.parent().unwrap().parent().unwrap();
    let mut t: Transcript = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    if let Some(review) = t
        .speakers
        .take()
        .and_then(|s| s.review)
        .filter(|r| !r.original.is_empty())
    {
        t.segments = review.original;
    }
    let config: serde_json::Value =
        serde_json::from_slice(&std::fs::read(root.join("settings.json")).unwrap()).unwrap();
    let settings = serde_json::from_value(config["summary"].clone()).unwrap();
    assert!(can_auto_name(&settings));
    let cancel = std::sync::Arc::default();
    let wav = std::env::temp_dir().join(format!("velo-check-{}.wav", getrandom::u64().unwrap()));
    let extracted = audio::extract(&t.path, &wav, &cancel, &|_| {});
    let draft = extracted
        .ok()
        .and_then(|_| speakers::from_wav(&t, &root.join("speaker-ai"), &wav, &cancel));
    let _ = std::fs::remove_file(wav);
    let d = draft.unwrap();
    println!(
        "{} turns, {} groups",
        d.groups.len(),
        d.groups.iter().flatten().max().unwrap() + 1
    );
    let suggestions = auto_name(&mut t, d.clone(), &settings, None, &cancel)
        .await
        .unwrap();
    for s in &suggestions {
        println!(
            "{} accepted={}",
            serde_json::to_string(s).unwrap(),
            s.automatic(&d.segments, &d.review.flags)
        );
        for &i in &s.evidence {
            println!(
                "{}s {} {:?}",
                d.segments[i].start,
                d.review.flags[i],
                d.review.flags.get(i + 1)
            );
        }
    }
    println!(
        "assigned={}",
        serde_json::to_string(&t.speakers.map(|s| s.names)).unwrap()
    );
}

#[test]
fn only_clear_names_reach_the_summary_copy() {
    use crate::{
        summary::speaker_names::Suggestion,
        transcript::{
            speakers::{Draft, Review},
            Transcript,
        },
    };
    let mut t: Transcript = serde_json::from_value(serde_json::json!({
        "path":"sample.wav","language":"th","model":"test","created_at":1,
        "segments":[{"start":0,"end":2,"text":"ผมชื่อเอกครับ"},{"start":2,"end":4,"text":"ฉันชื่อนิดค่ะ"}]
    }))
    .unwrap();
    let draft = Draft {
        id: String::new(),
        segments: t.segments.clone(),
        groups: vec![Some(0), Some(1)],
        review: Review {
            ai: true,
            flags: vec!["high".into(), "mixed".into()],
            original: vec![],
        },
    };
    let guesses = ["เอก", "นิด"]
        .into_iter()
        .enumerate()
        .map(|(group, name)| Suggestion {
            group,
            name: name.to_owned(),
            introduction: true,
            evidence: vec![group],
        })
        .collect::<Vec<_>>();
    apply_names(&mut t, draft, &guesses).unwrap();
    assert_eq!(t.speakers.as_ref().unwrap().names, ["เอก", ""]);
    assert_eq!(t.segments[0].text, "ผมชื่อเอกครับ");
    t.attribute();
    assert_eq!(t.segments[0].text, "เอก: ผมชื่อเอกครับ");
    assert_eq!(t.segments[1].text, "ฉันชื่อนิดค่ะ");
}
