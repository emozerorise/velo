//! Serializable transcript types shared with the frontend.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptSegment {
    /// Seconds from the start of the media, matching the player timeline.
    pub start: f64,
    pub end: f64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunStats {
    pub elapsed_ms: u64,
    pub execution: Option<super::engine::ExecutionStatus>,
    pub mode: super::options::Mode,
    pub model_fallback: bool,
    pub requested_language: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Transcript {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speakers: Option<super::speakers::Speakers>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run: Option<RunStats>,
    pub path: String,
    /// Language whisper reported, not the one that was requested.
    pub language: String,
    pub model: String,
    /// The vocabulary prompt this run used, so a disappointing transcript can
    /// be judged against what the model was actually told.
    #[serde(default)]
    pub prompt: String,
    pub created_at: u64,
    pub segments: Vec<TranscriptSegment>,
}

/// Emitted on `velo://transcript-progress` while a job runs.
#[derive(Debug, Clone, Serialize)]
pub struct TranscriptProgress {
    pub path: String,
    /// "extracting" | "transcribing"
    pub stage: String,
    /// 0.0..1.0, or -1.0 when the stage cannot report a fraction.
    pub progress: f64,
    pub cloud: Option<super::cloud::CloudSource>,
}

/// What the engine has to work with. whisper itself is compiled into the
/// binary, so the model is the only piece that can be missing.
#[derive(Debug, Clone, Serialize)]
pub struct EngineStatus {
    pub typhoon_ready: bool,
    pub typhoon_managed: bool,
    pub ready: bool,
    pub model_path: Option<String>,
    pub model_name: String,
    pub model_bytes: u64,
    pub downloading: bool,
    /// True when the model is the app's own downloaded copy, and so is the
    /// app's to delete. False for a `VELO_WHISPER_MODEL` override.
    pub model_managed: bool,
}

/// Emitted on `velo://transcript-model-progress` while the model downloads.
#[derive(Debug, Clone, Serialize)]
pub struct ModelProgress {
    pub received: u64,
    pub total: u64,
}
