//! File-local, provisional voice clusters. Never use a cluster as an identity.
use super::{audio, Transcript, TranscriptSegment};
use crate::errors::{Result, VeloError};
use rustfft::{num_complex::Complex32, FftPlanner};
use serde::{Deserialize, Serialize};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

mod ai;
pub use ai::{Draft, Review};
pub const LIMIT: usize = 32;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Speakers {
    pub names: Vec<String>,
    pub groups: Vec<Option<usize>>,
    pub revision: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review: Option<Review>,
}

impl Transcript {
    pub fn revision(&self) -> u64 {
        self.speakers
            .as_ref()
            .map_or(self.created_at, |s| s.revision)
    }

    pub fn set_speakers(
        &mut self,
        groups: Vec<Option<usize>>,
        mut names: Vec<String>,
    ) -> Result<()> {
        for name in &mut names {
            *name = name.trim().to_owned();
        }
        if names.len() > LIMIT
            || groups.len() != self.segments.len()
            || groups.iter().flatten().any(|&i| i >= names.len())
            || names.iter().enumerate().any(|(i, n)| {
                n.chars().count() > 60
                    || n.chars()
                        .any(|c| c.is_control() || "[]<>|:#`{}\u{2028}\u{2029}".contains(c))
                    || (!n.is_empty() && names[..i].contains(n))
            })
        {
            return Err(VeloError::InvalidParameter(
                "Invalid speaker assignment".into(),
            ));
        }
        let revision = self
            .speakers
            .as_ref()
            .map_or_else(|| self.created_at.saturating_mul(1000), |s| s.revision)
            .saturating_add(1);
        self.speakers = Some(Speakers {
            names,
            groups,
            revision,
            review: self.speakers.as_mut().and_then(|s| s.review.take()),
        });
        Ok(())
    }

    // Only decorate the in-memory copy handed to a model. Repeated renames must
    // never leave a previous name in the source text.
    pub fn attribute(&mut self) {
        if let Some(s) = &self.speakers {
            for (row, id) in self.segments.iter_mut().zip(&s.groups) {
                if let Some(name) = id.and_then(|i| s.names.get(i)).filter(|n| !n.is_empty()) {
                    row.text = format!("{}: {}", name, row.text);
                }
            }
        }
    }
}

pub(crate) fn from_wav(
    t: &Transcript,
    root: &Path,
    wav: &Path,
    cancel: &AtomicBool,
) -> Option<Draft> {
    let turns = ai::detect(root, wav, cancel)?;
    Some(ai::align(&t.segments, &turns, String::new()))
}

pub fn analyse(t: &Transcript, dir: &Path, root: &Path, cancel: &Arc<AtomicBool>) -> Result<Draft> {
    let id = getrandom::u64()
        .map_err(|e| VeloError::Storage(e.to_string()))?
        .to_string();
    let wav = dir.join(format!("speakers-{id}.wav"));
    let result = audio::extract(&t.path, &wav, cancel, &|_| {}).and_then(|_| {
        if let Some(turns) = ai::detect(root, &wav, cancel) {
            // Re-evaluate the original boundaries even after saving a split.
            let rows = t
                .speakers
                .as_ref()
                .and_then(|s| s.review.as_ref())
                .filter(|r| !r.original.is_empty())
                .map_or(&t.segments, |r| &r.original);
            return Ok(ai::align(rows, &turns, id));
        }
        if cancel.load(Ordering::Relaxed) {
            return Err(VeloError::Player("Cancelled".into()));
        }
        let groups = cluster(&audio::read_samples(&wav)?, &t.segments, cancel)?;
        Ok(Draft {
            id,
            segments: t.segments.clone(),
            review: Review {
                ai: false,
                original: vec![],
                flags: vec!["fallback".into(); groups.len()],
            },
            groups,
        })
    });
    let _ = std::fs::remove_file(wav);
    result
}

const N: usize = 512;
const RATE: usize = 16000;
const BANDS: usize = 24;
type Voice = [f32; 13];

fn distance(a: &Voice, b: &Voice) -> f32 {
    a.iter()
        .zip(b)
        .map(|(x, y)| (x - y).powi(2))
        .sum::<f32>()
        .sqrt()
}

fn cluster(
    samples: &[f32],
    rows: &[TranscriptSegment],
    cancel: &AtomicBool,
) -> Result<Vec<Option<usize>>> {
    let fft = FftPlanner::<f32>::new().plan_fft_forward(N);
    let window: [f32; N] =
        std::array::from_fn(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos());
    let bands: [usize; BANDS + 1] = std::array::from_fn(|i| {
        (((1.0 + 7200.0_f32 / 700.).powf(i as f32 / BANDS as f32) - 1.) * 700. * N as f32
            / RATE as f32) as usize
    });
    let mut buf = [Complex32::default(); N];
    let mut scratch = vec![Complex32::default(); fft.get_inplace_scratch_len()];
    let mut centers: Vec<(Voice, f32)> = vec![];
    let mut groups = Vec::with_capacity(rows.len());
    for row in rows {
        if cancel.load(Ordering::Relaxed) {
            return Err(VeloError::Player("Cancelled".into()));
        }
        let start = (row.start * RATE as f64) as usize;
        let end = ((row.end * RATE as f64) as usize).min(samples.len());
        let clip = samples.get(start..end).unwrap_or_default();
        let mut features = vec![];
        let mut pitches = vec![];
        // Sample across the entire turn, bounding the cost of a long segment.
        for frame in clip.windows(N).step_by((clip.len() / 100).max(640)) {
            let energy = frame.iter().map(|x| x * x).sum::<f32>() / N as f32;
            if energy < 1e-6 {
                continue;
            }
            for (i, x) in buf.iter_mut().enumerate() {
                *x = Complex32::new(frame[i] * window[i], 0.);
            }
            fft.process_with_scratch(&mut buf, &mut scratch);
            let power: [f32; N / 2] = std::array::from_fn(|i| buf[i].norm_sqr());
            // Peak spacing via autocorrelation of the windowed power spectrum.
            for (i, x) in buf.iter_mut().enumerate() {
                *x = Complex32::new(power.get(i.min(N - i)).copied().unwrap_or(0.), 0.);
            }
            fft.process_with_scratch(&mut buf, &mut scratch);
            let lag = (45..210)
                .filter(|&i| buf[i].re > buf[i - 1].re && buf[i].re >= buf[i + 1].re)
                .max_by(|&i, &j| buf[i].re.total_cmp(&buf[j].re));
            if let Some(i) = lag.filter(|&i| buf[i].re > 0.30 * buf[0].re) {
                pitches.push((RATE as f32 / i as f32).ln());
            }
            let log: [f32; BANDS] = std::array::from_fn(|i| {
                (1e-8 + power[bands[i]..bands[i + 1]].iter().sum::<f32>()).ln()
            });
            features.push((energy, log));
        }
        let floor = features.iter().map(|v| v.0).fold(0., f32::max) * 0.025;
        features.retain(|v| v.0 >= floor);
        if features.len() < 8 || pitches.len() < 4 {
            groups.push(None);
            continue;
        }
        pitches.sort_by(f32::total_cmp);
        let mut voice = [0.; 13];
        voice[0] = pitches[pitches.len() / 2] * 6.;
        // Low-order cepstral coefficients ignore gain and smooth phoneme variation.
        for (k, c) in voice.iter_mut().enumerate().skip(1) {
            for i in 0..BANDS {
                let avg = features.iter().map(|v| v.1[i]).sum::<f32>() / features.len() as f32;
                *c += avg
                    * ((i as f32 + 0.5) * k as f32 * std::f32::consts::PI / BANDS as f32).cos()
                    / BANDS as f32;
            }
        }
        let nearest = centers
            .iter()
            .enumerate()
            .map(|(i, (v, _))| (i, distance(v, &voice)))
            .min_by(|a, b| a.1.total_cmp(&b.1));
        let group = if let Some((i, _)) = nearest.filter(|x| x.1 < 2.1) {
            let (center, n) = &mut centers[i];
            *n += 1.;
            for (x, y) in center.iter_mut().zip(voice) {
                *x += (y - *x) / *n;
            }
            Some(i)
        } else if centers.len() < LIMIT {
            centers.push((voice, 1.));
            Some(centers.len() - 1)
        } else {
            None
        };
        groups.push(group);
    }
    Ok(groups)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(path: &str) -> Transcript {
        let mut t: Transcript = serde_json::from_value(serde_json::json!({
            "path":path,"model":"old","language":"th","segments":[],"created_at":123
        }))
        .unwrap();
        t.segments = (0..4)
            .map(|i| TranscriptSegment {
                start: i as f64 * 6.,
                end: (i + 1) as f64 * 6.,
                text: "ขอตรวจสอบก่อน".into(),
            })
            .collect();
        t
    }

    #[test]
    fn provisional_clusters_ignore_silence_and_follow_repeated_turns() {
        let t = fixture("test");
        let samples: Vec<f32> = [130., 245., 130., 0.]
            .into_iter()
            .flat_map(|hz| {
                (0..RATE * 6)
                    .map(move |i| (i as f32 * std::f32::consts::TAU * hz / RATE as f32).sin() * 0.2)
            })
            .collect();
        assert_eq!(
            cluster(&samples, &t.segments, &false.into()).unwrap(),
            vec![Some(0), Some(1), Some(0), None]
        );
        assert!(cluster(&samples, &t.segments, &true.into()).is_err());
        assert_eq!(
            cluster(&samples[..1200], &t.segments, &false.into()).unwrap(),
            vec![None; 4]
        );
    }

    #[test]
    fn names_are_revisioned_and_only_annotate_model_copies() {
        let mut t = fixture("old");
        assert_eq!(t.revision(), 123);
        let groups = vec![Some(0), Some(1), Some(0), None];
        for names in [
            vec!["A"],
            vec!["A", " A "],
            vec!["A", "B\nC"],
            vec!["A", "[S000001]"],
        ] {
            assert!(t
                .set_speakers(
                    groups.clone(),
                    names.into_iter().map(String::from).collect()
                )
                .is_err());
        }
        assert!(t.set_speakers(vec![], vec![]).is_err());
        t.set_speakers(groups.clone(), vec!["กานต์".into(), "".into()])
            .unwrap();
        let revision = t.revision();
        t.set_speakers(groups, vec![" นิด ".into(), "".into()])
            .unwrap();
        assert!(t.revision() > revision);
        let mut from_disk: Transcript =
            serde_json::from_str(&serde_json::to_string(&t).unwrap()).unwrap();
        from_disk.attribute();
        assert_eq!(from_disk.segments[0].text, "นิด: ขอตรวจสอบก่อน");
        assert_eq!(from_disk.segments[2].text, from_disk.segments[0].text);
        for i in [1, 3] {
            assert_eq!(from_disk.segments[i].text, t.segments[i].text);
        }
        assert_eq!(t.segments[0].text, "ขอตรวจสอบก่อน");
    }

    #[test]
    #[ignore = "set VELO_SPEAKER_SAMPLE to a file with four six-second turns A B A B"]
    fn alternating_voice_sample() {
        let path = std::env::var("VELO_SPEAKER_SAMPLE").unwrap();
        let t = fixture(&path);
        let groups = analyse(
            &t,
            Path::new(&path).parent().unwrap(),
            Path::new(&path),
            &Arc::default(),
        )
        .unwrap()
        .groups;
        assert_eq!(groups, vec![Some(0), Some(1), Some(0), Some(1)]);
    }
}

#[test]
#[ignore = "Requires a local transcript and installed speaker runtime"]
fn evaluate_recording() {
    let path = std::path::PathBuf::from(std::env::var("VELO_DIAR_TRANSCRIPT").unwrap());
    let t: Transcript = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    let root = path.parent().unwrap().parent().unwrap().join("speaker-ai");
    let out = std::path::PathBuf::from(std::env::var("VELO_DIAR_RESULT").unwrap());
    let d = analyse(&t, out.parent().unwrap(), &root, &Arc::default()).unwrap();
    assert!(d.review.ai);
    assert_eq!(
        d.segments
            .iter()
            .map(|s| s.text.as_str())
            .collect::<String>(),
        t.segments
            .iter()
            .map(|s| s.text.as_str())
            .collect::<String>()
    );
    let report: Vec<_> = d
        .segments
        .iter()
        .enumerate()
        .map(|(i, s)| (s.start, s.end, d.groups[i], &d.review.flags[i]))
        .collect();
    std::fs::write(out, serde_json::to_vec(&report).unwrap()).unwrap();
}
