/// Bring quiet mic speech into the same range as the call output before mixing.
pub struct MeetingMix {
    mic_gain: f32,
}

impl Default for MeetingMix {
    fn default() -> Self {
        Self { mic_gain: 1.0 }
    }
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0, |peak, sample| peak.max(sample.abs()))
}

impl MeetingMix {
    pub fn mix(&mut self, microphone: &[f32], system: &[f32], count: usize) -> Vec<f32> {
        let microphone_peak = peak(microphone);
        let target = if microphone_peak < 0.0015 {
            // Idle input on the reference Mac sits well below 0.001.
            self.mic_gain = 1.0;
            1.0
        } else {
            (0.26 / microphone_peak).clamp(0.25, 64.0)
        };
        let mut mixed = Vec::with_capacity(count);
        for i in 0..count {
            // Fade toward the new gain over a few milliseconds. Reduce gain
            // faster on a louder syllable so it cannot swamp the second input.
            let speed = if target < self.mic_gain { 0.035 } else { 0.007 };
            self.mic_gain += (target - self.mic_gain) * speed;
            let local = microphone.get(i).copied().unwrap_or(0.0);
            let remote = system.get(i).copied().unwrap_or(0.0);
            let local = (local * self.mic_gain).clamp(-0.7, 0.7);
            mixed.push(local + remote);
        }
        let scale = (0.979 / peak(&mixed).max(0.979)).min(1.0);
        for sample in &mut mixed {
            *sample *= scale;
        }
        mixed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lifts_a_quiet_microphone_before_mixing_and_preserves_remote_speech() {
        let mut mix = MeetingMix::default();
        let quiet = [0.004; 3200];
        let system = [0.5; 3200];
        let mic_only = mix.mix(&quiet, &[], quiet.len());
        assert!(
            mic_only[2500] >= 0.12,
            "quiet speech should be audible: {}",
            mic_only[2500]
        );
        let both = mix.mix(&quiet, &system, quiet.len());
        assert!(both[2500] >= 0.6 && both[2500] <= 0.98);
        let remote_only = mix.mix(&[], &system, system.len());
        assert!((remote_only[2500] - 0.5).abs() < 0.01);
    }

    #[test]
    fn does_not_boost_floor_noise_or_clip_loud_overlap() {
        let mut mix = MeetingMix::default();
        let silence = [0.0004; 3200];
        let noise = mix.mix(&silence, &[], silence.len());
        assert!(noise.iter().all(|sample| sample.abs() <= 0.002));
        let loud = [0.96; 3200];
        assert!(mix
            .mix(&loud, &loud, loud.len())
            .into_iter()
            .all(|s| s.abs() <= 0.98));
    }
}
