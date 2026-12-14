use crate::errors::{Result, VeloError};
use serde::{Deserialize, Serialize};

#[derive(Default, Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Recognizer {
    #[default]
    Whisper,
    Auto,
    Typhoon,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Term {
    pub text: String,
    pub spoken: Vec<String>,
}

#[derive(Default, Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Auto,
    Speed,
    Detail,
    #[default]
    Manual,
}

#[derive(Default, Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Options {
    pub mode: Mode,
    pub model: Recognizer,
    pub threads: Option<usize>,
    pub vad: bool,
    pub enabled: bool,
    pub dictionary: Vec<Term>,
}

impl Options {
    pub fn resolve(&mut self, thai: bool, available: bool) -> Result<()> {
        if self.model == Recognizer::Auto {
            self.model = if thai && available {
                Recognizer::Typhoon
            } else {
                Recognizer::Whisper
            };
        }
        if !self.enabled {
            self.dictionary.clear();
        }
        if !matches!(self.threads, None | Some(2 | 4))
            || self.dictionary.len() > 100
            || self.dictionary.iter().any(|term| {
                term.spoken.len() > 8
                    || std::iter::once(&term.text).chain(&term.spoken).any(|s| {
                        s.trim().is_empty()
                            || s.chars().count() > 80
                            || s.chars().any(char::is_control)
                    })
            })
            || serde_json::to_vec(&self.dictionary).map_or(true, |data| data.len() > 24000)
        {
            return Err(VeloError::InvalidParameter(
                "Invalid transcription options".into(),
            ));
        }
        Ok(())
    }

    pub(super) fn backup(&self, language: &str) -> Option<Recognizer> {
        if self.mode == Mode::Manual || language != "th" {
            return None;
        }
        match self.model {
            Recognizer::Typhoon => Some(Recognizer::Whisper),
            Recognizer::Whisper => Some(Recognizer::Typhoon),
            Recognizer::Auto => None,
        }
    }

    pub fn vocabulary(&self, prompt: &str) -> String {
        if !self.enabled || self.dictionary.is_empty() {
            return prompt.to_string();
        }
        self.dictionary
            .iter()
            .map(|e| e.text.as_str())
            .chain(std::iter::once(prompt.trim()))
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(", ")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn auto_requires_thai_and_an_installed_model() {
        for (thai, installed, expected) in [
            (true, true, Recognizer::Typhoon),
            (false, true, Recognizer::Whisper),
            (true, false, Recognizer::Whisper),
        ] {
            let mut options = Options {
                model: Recognizer::Auto,
                ..Default::default()
            };
            options.resolve(thai, installed).unwrap();
            assert_eq!(options.model, expected);
        }
    }
    #[test]
    fn backup_is_limited_to_explicit_thai_in_adaptive_modes() {
        let mut o = Options::default();
        assert_eq!(o.backup("th"), None);
        for mode in [Mode::Auto, Mode::Speed, Mode::Detail] {
            o.mode = mode;
            o.model = Recognizer::Whisper;
            for language in ["auto", "en", "th-en"] {
                assert_eq!(o.backup(language), None);
            }
            assert_eq!(o.backup("th"), Some(Recognizer::Typhoon));
            o.model = Recognizer::Typhoon;
            assert_eq!(o.backup("th"), Some(Recognizer::Whisper));
        }
    }
    #[test]
    fn prompt_does_not_leak_spellings() {
        let mut options = Options {
            enabled: true,
            dictionary: vec![Term {
                text: "API".into(),
                spoken: vec!["เอพีไอ".into()],
            }],
            ..Default::default()
        };
        assert_eq!(options.vocabulary("test"), "API, test");
        options.enabled = false;
        options.resolve(true, true).unwrap();
        assert!(options.dictionary.is_empty());
        assert_eq!(options.vocabulary("test"), "test");
    }
}
