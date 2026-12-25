use crate::transcript::{Transcript, TranscriptSegment, TranscriptState};
use reqwest::{redirect::Policy, Client, Url};
use serde::{Deserialize, Serialize};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::State;

const CAPTION_MODEL: &str = "google-meet-captions";
pub(crate) const AUDIO_MODEL: &str = "google-meet-live-thai";
const CAPTION_PREFIX: &str = "meet-captions/";

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Start,
    StartAudio,
    Status,
    Finish,
    Cancel,
}

#[derive(Deserialize, Serialize)]
pub struct ServerJob {
    id: String,
    phase: Option<String>,
    count: Option<usize>,
    error: Option<String>,
    mode: Option<String>,
    #[serde(rename = "audioFrames")]
    audio_frames: Option<usize>,
    #[serde(rename = "voicedFrames")]
    voiced_frames: Option<usize>,
    tracks: Option<usize>,
    #[serde(default, skip_serializing)]
    rows: Vec<Caption>,
    #[serde(default)]
    source: Option<String>,
}

#[derive(Deserialize)]
struct Caption {
    speaker: String,
    text: String,
    start: f64,
    end: f64,
}

fn valid_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(index, byte)| match index {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        })
}

pub(crate) fn is_caption_source(path: &str, transcript: &Transcript) -> bool {
    matches!(transcript.model.as_str(), CAPTION_MODEL | AUDIO_MODEL)
        && transcript.path == path
        && path.strip_prefix(CAPTION_PREFIX).is_some_and(valid_id)
}

fn source_for_mode(id: &str, rows: Vec<Caption>, audio: bool) -> Result<Transcript, String> {
    let mut segments: Vec<_> = rows
        .into_iter()
        .filter(|row| {
            !row.speaker.trim().is_empty()
                && row.speaker.chars().count() <= 80
                && !row.text.trim().is_empty()
                && row.text.chars().count() <= 2000
                && row.start >= 0.0
                && row.end > row.start
                && row.end.is_finite()
        })
        .map(|row| TranscriptSegment {
            start: row.start,
            end: row.end,
            text: format!("{}: {}", row.speaker.trim(), row.text.trim()),
        })
        .collect();
    if segments.is_empty() || segments.len() > 4000 {
        return Err("no_captions".into());
    }
    segments.sort_by(|left, right| left.start.total_cmp(&right.start));
    Ok(Transcript {
        speakers: None,
        run: None,
        path: format!("{CAPTION_PREFIX}{id}"),
        model: if audio { AUDIO_MODEL } else { CAPTION_MODEL }.into(),
        language: if audio { "th" } else { "auto" }.into(),
        prompt: String::new(),
        created_at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs(),
        segments,
    })
}

#[tauri::command]
pub async fn meeting_bot_request(
    storage: State<'_, crate::commands::settings::StorageState>,
    transcripts: State<'_, TranscriptState>,
    action: Action,
    input: String,
) -> Result<ServerJob, String> {
    let configured =
        std::env::var("VELO_MEET_BOT_URL").unwrap_or_else(|_| "http://127.0.0.1:47819".into());
    let mut url = Url::parse(&configured).map_err(|_| "bot_address")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if matches!(action, Action::StartAudio) && !local {
        return Err("bot_address".into());
    }
    let token = std::env::var("VELO_MEET_BOT_TOKEN").unwrap_or_default();
    if !(url.scheme() == "https" || (local && url.scheme() == "http"))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || (!local && token.is_empty())
    {
        return Err("bot_address".into());
    }
    let builder = Client::builder();
    let client = if local { builder.no_proxy() } else { builder }
        .redirect(Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "bot_connection")?;
    let base = url.path().trim_end_matches('/').to_owned();
    let mut request = match action {
        Action::Start | Action::StartAudio => {
            url.set_path(&format!("{base}/jobs"));
            let mode = if matches!(action, Action::StartAudio) {
                "audio"
            } else {
                "captions"
            };
            let mut body = serde_json::json!({ "url": input, "mode": mode });
            if mode == "audio" {
                let mut opts = storage.settings.load().transcript.asr;
                let ready = crate::transcript::edge::resolve(&transcripts.app_data_dir).is_some();
                if opts.mode != crate::transcript::options::Mode::Manual && ready {
                    opts.model = crate::transcript::options::Recognizer::Typhoon;
                    opts.threads = Some(2);
                }
                opts.resolve(true, ready)
                    .map_err(|_| "invalid_vocabulary")?;
                if opts.model == crate::transcript::options::Recognizer::Typhoon {
                    if !ready {
                        return Err("thai_model_unavailable".into());
                    }
                    body["asr"] = serde_json::json!(opts);
                }
            }
            client.post(url).json(&body)
        }
        _ if !valid_id(&input) => return Err("bot_job".into()),
        Action::Status => {
            url.set_path(&format!("{base}/jobs/{input}"));
            client.get(url)
        }
        Action::Finish | Action::Cancel => {
            let suffix = if matches!(action, Action::Finish) {
                "finish"
            } else {
                "cancel"
            };
            url.set_path(&format!("{base}/jobs/{input}/{suffix}"));
            client.post(url)
        }
    };
    if !token.is_empty() {
        request = request.bearer_auth(token);
    }
    let response = request.send().await.map_err(|_| "bot_connection")?;
    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            400 => "invalid_meeting",
            401 => "bot_authorization",
            404 => "job_not_found",
            409 => "bot_busy",
            503 => "thai_model_unavailable",
            _ => "bot_connection",
        }
        .into());
    }
    let mut job: ServerJob = response.json().await.map_err(|_| "bot_response")?;
    if !valid_id(&job.id)
        || (!matches!(action, Action::Start | Action::StartAudio) && job.id != input)
    {
        return Err("bot_response".into());
    }
    job.source = None;
    if job.phase.as_deref() == Some("ready") {
        let transcript = source_for_mode(
            &job.id,
            std::mem::take(&mut job.rows),
            job.mode.as_deref() == Some("audio"),
        )?;
        if transcripts.store.load(&transcript.path).is_none() {
            transcripts.store.save(&transcript).map_err(|_| "storage")?;
        }
        job.source = Some(transcript.path);
    }
    Ok(job)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_text_only_source_with_speaker_names_and_times() {
        let rows = vec![Caption {
            speaker: "กานต์".into(),
            text: "ตกลงส่งรายงานวันจันทร์".into(),
            start: 1.5,
            end: 3.0,
        }];
        let result = source_for_mode("12345678-1234-1234-1234-123456789abc", rows, true).unwrap();
        assert_eq!(result.model, AUDIO_MODEL);
        assert_eq!(result.language, "th");
        assert!(is_caption_source(&result.path, &result));
        assert!(!is_caption_source("/regular-media.wav", &result));
        assert_eq!(result.segments[0].start, 1.5);
        assert_eq!(result.segments[0].text, "กานต์: ตกลงส่งรายงานวันจันทร์");
    }
}
