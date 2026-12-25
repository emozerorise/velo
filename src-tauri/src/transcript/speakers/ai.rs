use super::*;
use std::{process::Command, time::Duration};

type Turn = (f64, f64, usize);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Review {
    pub ai: bool,
    pub flags: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub original: Vec<TranscriptSegment>,
}

#[derive(Clone, Serialize)]
pub struct Draft {
    pub id: String,
    pub segments: Vec<TranscriptSegment>,
    pub groups: Vec<Option<usize>>,
    pub review: Review,
}

pub fn detect(root: &Path, wav: &Path, cancel: &AtomicBool) -> Option<Vec<Turn>> {
    let python = root.join(if cfg!(windows) {
        "venv/Scripts/python.exe"
    } else {
        "venv/bin/python"
    });
    if !python.is_file()
        || !root.join("segmentation.onnx").is_file()
        || !root.join("embedding.onnx").is_file()
    {
        return None;
    }
    let out = wav.with_extension("json");
    let mut cmd = Command::new(python);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .arg("-I")
        .arg("-c")
        .arg(include_str!("diarize.py"))
        .arg(root)
        .arg(wav)
        .arg(&out)
        .spawn()
        .ok()?;
    let ok = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if !cancel.load(Ordering::Relaxed) => {
                std::thread::sleep(Duration::from_millis(80))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break false;
            }
        }
    };
    let data = std::fs::read(&out);
    let _ = std::fs::remove_file(out);
    if !ok {
        return None;
    }
    let turns: Vec<Turn> = serde_json::from_slice(&data.ok()?).ok()?;
    (!turns.is_empty()
        && turns
            .iter()
            .all(|&(s, e, id)| s >= 0. && e > s && id < LIMIT))
    .then_some(turns)
}

// The ASR cache has no word times. Keep every byte, cut only at word
// boundaries and explicitly queue both sides of every estimate for review.
pub fn align(rows: &[TranscriptSegment], turns: &[Turn], id: String) -> Draft {
    let words = icu_segmenter::WordSegmenter::new_dictionary(Default::default());
    let mut draft = Draft {
        id,
        segments: vec![],
        groups: vec![],
        review: Review {
            ai: true,
            flags: vec![],
            original: vec![],
        },
    };
    let mut first = 0;
    for row in rows {
        while first < turns.len() && turns[first].1 <= row.start {
            first += 1
        }
        let mut spans: Vec<Turn> = vec![];
        let mut duration = [0.; LIMIT];
        let mut overlap = false;
        for &(s, e, g) in turns[first..].iter().take_while(|t| t.0 < row.end) {
            let (s, e) = (s.max(row.start), e.min(row.end));
            if e <= s {
                continue;
            }
            duration[g] += e - s;
            if let Some(last) = spans.last_mut() {
                if last.2 == g {
                    last.1 = last.1.max(e);
                    continue;
                }
                if last.1 - s > 0.12 {
                    overlap = true
                }
            }
            spans.push((s, e, g));
        }
        let dominant = duration
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .filter(|(_, v)| **v >= 0.2)
            .map(|(i, _)| i);
        let mixed = duration.iter().filter(|&&v| v > 0.1).count() > 1;
        let mut cuts = vec![];
        let mut sustained: Vec<Turn> = vec![];
        for &(s, e, g) in &spans {
            // Brief backchannels often have no matching ASR text.
            if e - s < 1.0 {
                continue;
            }
            if let Some(prev) = sustained.last_mut() {
                if prev.2 == g {
                    prev.1 = e;
                    continue;
                }
            }
            sustained.push((s, e, g));
        }
        if sustained.len() > 1 && !overlap {
            let bounds: Vec<_> = words
                .segment_str(&row.text)
                .filter(|&b| b > 0 && b < row.text.len())
                .collect();
            let mut offset = 0;
            let thai = row.text.chars().any(|c| ('ก'..='๛').contains(&c));
            for pair in sustained.windows(2) {
                let time = (pair[0].1 + pair[1].0) / 2.;
                let target =
                    (time - row.start) / (row.end - row.start) * row.text.chars().count() as f64;
                let Some(&b) = bounds
                    .iter()
                    .filter(|&&b| {
                        b > offset
                            && (!thai
                                || ["ครับ", "ค่ะ", "คะ", "นะ", "จ้ะ", "?", "!", "…", "."]
                                    .iter()
                                    .any(|suffix| row.text[..b].trim_end().ends_with(suffix)))
                            && (row.text[..b].chars().count() as f64 - target).abs()
                                <= (row.text.chars().count() as f64 * 0.18).max(3.)
                            && !row.text[offset..b].trim().is_empty()
                            && !row.text[b..].trim().is_empty()
                    })
                    .min_by_key(|&&b| {
                        row.text[..b]
                            .chars()
                            .count()
                            .abs_diff(target.round() as usize)
                    })
                else {
                    cuts.clear();
                    break;
                };
                cuts.push((time, b, Some(pair[0].2)));
                offset = b;
            }
        }
        // A short acknowledgement should not put a clear primary speaker in
        // the queue. Keep substantial second turns even in long ASR rows.
        // These cutoffs prioritize review, not the probability of identity.
        let total = duration.iter().sum::<f64>();
        let clear_lead = dominant.is_some_and(|g| {
            let lead = duration[g];
            lead >= 1.0
                && lead >= 0.5 * (row.end - row.start)
                && lead >= 0.75 * total
                && total - lead < 1.5
        });
        let flag = if !cuts.is_empty() {
            "split"
        } else if dominant.is_none() {
            "unknown"
        } else if overlap || mixed {
            if clear_lead {
                "dominant"
            } else {
                "mixed"
            }
        } else if duration.iter().sum::<f64>() < 1.
            || duration.iter().sum::<f64>() < (row.end - row.start) * 0.5
        {
            "short"
        } else {
            "high"
        };
        let last = if cuts.is_empty() {
            dominant
        } else {
            sustained.last().map(|v| v.2)
        };
        cuts.push((row.end, row.text.len(), last));
        let (mut start, mut offset) = (row.start, 0);
        for (end, b, g) in cuts {
            draft.segments.push(TranscriptSegment {
                start,
                end,
                text: row.text[offset..b].into(),
            });
            draft.groups.push(g);
            draft.review.flags.push(flag.into());
            (start, offset) = (end, b);
        }
    }
    if draft.segments.len() != rows.len() {
        draft.review.original = rows.to_vec()
    }
    draft
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn competing_speech_and_sparse_evidence_stay_in_review() {
        for (end, lead, other, flag) in [
            (4., 3., 1., "dominant"),
            (4., 2.9, 1.1, "mixed"),
            (10., 9., 1.5, "mixed"),
            (10., 3., 0.4, "mixed"),
            (1., 0.8, 0.2, "mixed"),
        ] {
            let row = TranscriptSegment {
                start: 0.,
                end,
                text: "คำ".into(),
            };
            let d = align(
                &[row],
                &[(0., lead, 1), (lead - other, lead, 0)],
                String::new(),
            );
            assert_eq!(d.groups, [Some(1)]);
            assert_eq!(d.review.flags, [flag]);
        }
    }

    #[test]
    fn splits_and_marks_estimates_without_losing_thai_text() {
        let row = TranscriptSegment {
            start: 0.,
            end: 5.,
            text: "สวัสดีครับ ขอบคุณค่ะ".into(),
        };
        let rows = std::slice::from_ref(&row);
        let d = align(rows, &[(0., 2., 0), (2., 5., 1)], String::new());
        assert_eq!(d.groups, [Some(0), Some(1)]);
        assert_eq!(d.segments[0].end, d.segments[1].start);
        assert_eq!(d.segments[0].text.clone() + &d.segments[1].text, row.text);
        assert_eq!(d.review.flags, ["split", "split"]);
        assert_eq!(d.review.original.len(), 1);
        let brief = align(
            rows,
            &[(0., 2., 0), (2., 2.5, 1), (2.5, 5., 0)],
            String::new(),
        );
        assert_eq!(brief.review.flags, ["dominant"]);
        assert_eq!(brief.groups, [Some(0)]);
        assert_eq!(brief.segments[0].text, row.text);
        for (turns, flag) in [
            (vec![(0., 3., 0), (2., 5., 1)], "mixed"),
            (vec![(0., 0.6, 1)], "short"),
            (vec![], "unknown"),
            (vec![(0., 5., 0)], "high"),
        ] {
            assert_eq!(align(rows, &turns, String::new()).review.flags, [flag]);
        }
    }
}
