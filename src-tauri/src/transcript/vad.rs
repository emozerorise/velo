// Energy gating is conservative: keep 300 ms around speech and bridge short
// pauses. Indices stay in the original 16 kHz timeline, including long gaps.
use std::ops::Range;
const FRAME: usize = 320;
const PAD: usize = 4800;
pub fn ranges(samples: &[f32], limit: usize, enabled: bool) -> Vec<Range<usize>> {
    let mut spans = Vec::<Range<usize>>::new();
    if enabled {
        for (i, frame) in samples.chunks(FRAME).enumerate() {
            if frame.iter().map(|x| x * x).sum::<f32>() < 0.002_f32.powi(2) * frame.len() as f32 {
                continue;
            }
            let start = (i * FRAME).saturating_sub(PAD);
            let end = ((i + 1) * FRAME + PAD).min(samples.len());
            if let Some(last) = spans.last_mut().filter(|r| start <= r.end + 9600) {
                last.end = end;
            } else {
                spans.push(start..end);
            }
        }
    } else {
        spans.push(0..samples.len());
    }
    let mut out = Vec::new();
    for span in spans {
        for start in (span.start..span.end).step_by(limit) {
            out.push(start..(start + limit).min(span.end));
        }
    }
    out
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn silence_and_offsets() {
        let mut s = vec![0.; 80000];
        assert!(ranges(&s, 80000, true).is_empty());
        assert_eq!(ranges(&s, 40000, false), vec![0..40000, 40000..80000]);
        s[16000..16320].fill(0.003);
        s[64000..64320].fill(0.6);
        assert_eq!(ranges(&s, 80000, true), vec![11200..21120, 59200..69120]);
    }
}
