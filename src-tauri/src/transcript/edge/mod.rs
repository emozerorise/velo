use super::{options::Options, vad, TranscriptSegment};
use crate::errors::{Result, VeloError};
use std::path::{Path, PathBuf};
use typhoon_asr::{Boost, Entry, Keyword, Model};
pub mod install;
pub mod live;

pub fn resolve(root: &Path) -> Option<PathBuf> {
    let path = std::env::var_os("VELO_TYPHOON_MODEL")
        .map(PathBuf::from)
        .unwrap_or_else(|| root.join("typhoon-edge-33m"));
    ["config.json", "model.safetensors", "vocab.json"]
        .iter()
        .all(|name| path.join(name).is_file())
        .then_some(path)
}

pub struct Decoder {
    model: Model,
    keywords: Vec<Keyword>,
}
impl Decoder {
    pub fn new(path: &Path, opts: &Options, prompt: &str) -> Result<Self> {
        let threads = opts
            .threads
            .unwrap_or(2)
            .min(std::thread::available_parallelism().map_or(2, usize::from));
        typhoon_asr::pool::init(threads);
        let _ = rayon::ThreadPoolBuilder::new()
            .num_threads(threads)
            .build_global();
        let model = Model::load(path).map_err(|e| VeloError::Player(format!("Typhoon: {e}")))?;
        let mut entries: Vec<_> = opts
            .dictionary
            .iter()
            .map(|term| Entry {
                text: term.text.clone(),
                spoken: term.spoken.clone(),
                tau: None,
            })
            .collect();
        for word in prompt
            .split([',', '\n'])
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .take(100)
        {
            if !entries.iter().any(|e| e.text.eq_ignore_ascii_case(word)) {
                entries.push(Entry {
                    text: word.into(),
                    spoken: vec![],
                    tau: None,
                });
            }
        }
        let keywords = if entries.is_empty() {
            vec![]
        } else {
            model
                .compile_entries(&entries)
                .map_err(|e| VeloError::InvalidParameter(format!("Typhoon vocabulary: {e}")))?
        };
        Ok(Self { model, keywords })
    }
    pub fn decode(&self, samples: &[f32]) -> Result<String> {
        let boost = (!self.keywords.is_empty()).then_some(Boost {
            keywords: &self.keywords,
            tau: None,
            entries: None,
        });
        self.model
            .transcribe_boosted(samples, boost)
            .map(|r| r.text.trim().to_owned())
            .map_err(|e| VeloError::Player(format!("Typhoon: {e}")))
    }
    pub fn transcribe(
        &self,
        samples: &[f32],
        gate: bool,
        progress: impl Fn(f64),
    ) -> Result<(String, Vec<TranscriptSegment>)> {
        let mut rows = vec![];
        for span in vad::ranges(samples, 16000 * 20, gate) {
            let text = self.decode(&samples[span.clone()])?;
            if !text.is_empty() {
                rows.push(TranscriptSegment {
                    start: span.start as f64 / 16000.,
                    end: span.end as f64 / 16000.,
                    text,
                });
            }
            progress(span.end as f64 / samples.len() as f64);
        }
        progress(1.);
        Ok(("th".into(), rows))
    }
}
