use super::{mix::MeetingMix, wave, CaptureProgress, Devices};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use parking_lot::Mutex;
use std::{
    collections::VecDeque,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};
use tokio::sync::oneshot;

const BLOCK_MS: usize = 200;
const BLOCK: usize = wave::RATE * BLOCK_MS / 1000;
const SOUND_CHECK: Duration = Duration::from_secs(15);
const MAX_SAMPLES: usize = wave::RATE * 60 * 60 * 12;

pub fn devices() -> Result<Devices, String> {
    let host = cpal::default_host();
    Ok(Devices {
        inputs: host
            .input_devices()
            .map_err(|_| "device")?
            .filter_map(|device| device.name().ok())
            .collect(),
        system: cfg!(target_os = "windows") && host.default_output_device().is_some(),
        default_mic: host
            .default_input_device()
            .and_then(|device| device.name().ok()),
    })
}

struct Input {
    _stream: cpal::Stream,
    rate: usize,
    frames: Arc<Mutex<VecDeque<f32>>>,
    failed: Arc<AtomicBool>,
}

impl Input {
    fn open(device: cpal::Device, output: bool, paused: Arc<AtomicBool>) -> Result<Self, String> {
        let format = if output {
            device.default_output_config()
        } else {
            device.default_input_config()
        }
        .map_err(|_| "device")?;
        let rate = format.sample_rate().0 as usize;
        let frames = Arc::new(Mutex::new(VecDeque::with_capacity(rate * 2)));
        let failed = Arc::new(AtomicBool::new(false));
        let config = format.config();

        fn stream<T: cpal::SizedSample>(
            device: &cpal::Device,
            config: &cpal::StreamConfig,
            frames: Arc<Mutex<VecDeque<f32>>>,
            failed: Arc<AtomicBool>,
            paused: Arc<AtomicBool>,
        ) -> Result<cpal::Stream, String>
        where
            f32: cpal::FromSample<T>,
        {
            let channels = usize::from(config.channels);
            let limit = config.sample_rate.0 as usize * 2;
            device
                .build_input_stream(
                    config,
                    move |input: &[T], _| {
                        let mut frames = frames.lock();
                        if paused.load(Ordering::Acquire) {
                            return;
                        }
                        for frame in input.chunks_exact(channels) {
                            if frames.len() == limit {
                                frames.pop_front();
                            }
                            let mono = frame
                                .iter()
                                .map(|v| cpal::Sample::to_sample::<f32>(*v))
                                .map(crate::dictation::audio::finite_sample)
                                .sum::<f32>()
                                / channels as f32;
                            frames.push_back(mono);
                        }
                    },
                    move |_| failed.store(true, Ordering::Release),
                    None,
                )
                .map_err(|_| "device".into())
        }

        macro_rules! open {
            ($format:ty) => {
                stream::<$format>(&device, &config, frames.clone(), failed.clone(), paused)?
            };
        }
        let stream = match format.sample_format() {
            cpal::SampleFormat::F32 => open!(f32),
            cpal::SampleFormat::I16 => open!(i16),
            cpal::SampleFormat::I32 => open!(i32),
            cpal::SampleFormat::U16 => open!(u16),
            _ => return Err("format".into()),
        };
        stream.play().map_err(|_| "device")?;
        Ok(Self {
            _stream: stream,
            rate,
            frames,
            failed,
        })
    }

    fn read(&self, drain: bool) -> Vec<f32> {
        let count = self.rate * BLOCK_MS / 1000;
        let mut frames = self.frames.lock();
        let available = if drain {
            frames.len()
        } else {
            frames.len().min(count)
        };
        let block: Vec<f32> = frames.drain(..available).collect();
        drop(frames);
        // Linear interpolation keeps the source channels on the recording clock.
        (0..(block.len() * wave::RATE / self.rate))
            .map(|i| {
                let source = i * self.rate;
                let left = source / wave::RATE;
                let right = block.get(left + 1).copied().unwrap_or(block[left]);
                block[left]
                    + (right - block[left]) * (source % wave::RATE) as f32 / wave::RATE as f32
            })
            .collect()
    }
}

pub(super) struct Inputs {
    pub path: Option<PathBuf>,
    pub source: Option<String>,
    pub microphone: Option<String>,
}

pub(super) fn run(
    inputs: Inputs,
    paused: Arc<AtomicBool>,
    stopped: Arc<AtomicBool>,
    ready: &mut Option<oneshot::Sender<Result<(), String>>>,
    report: impl Fn(CaptureProgress),
) -> Result<(), String> {
    let host = cpal::default_host();
    // Open both streams before recording so a missing loopback cannot silently
    // produce a microphone-only meeting against the user's selection.
    let input_named = |name: &str| {
        host.input_devices()
            .map_err(|_| "device")?
            .find(|device| device.name().is_ok_and(|found| found == name))
            .ok_or("device")
    };
    let mic_device = match inputs.microphone.as_deref() {
        Some(name) => input_named(name)?,
        None => host.default_input_device().ok_or("device")?,
    };
    let mic_name = mic_device.name().ok();
    let mic = Input::open(mic_device, false, paused.clone())?;
    let system = match inputs.source.as_deref() {
        Some("default-output") if cfg!(target_os = "windows") => Some(Input::open(
            host.default_output_device().ok_or("device")?,
            true,
            paused.clone(),
        )?),
        Some(source) => {
            let name = source.strip_prefix("input:").ok_or("device")?;
            if mic_name.as_deref() == Some(name) {
                return Err("same_input".into());
            }
            let input = input_named(name)?;
            Some(Input::open(input, false, paused.clone())?)
        }
        None => None,
    };

    // A level check uses the exact same inputs but never opens a file.
    let mut output = inputs
        .path
        .as_deref()
        .map(wave::Recording::create)
        .transpose()
        .map_err(|_| "storage")?;
    if let Some(ready) = ready.take() {
        let _ = ready.send(Ok(()));
    }
    let mut mixer = MeetingMix::default();
    let started = Instant::now();
    let mut next = started + Duration::from_millis(300);
    loop {
        let elapsed = started.elapsed();
        let stopping =
            stopped.load(Ordering::Acquire) || (output.is_none() && elapsed >= SOUND_CHECK);
        let on_hold = paused.load(Ordering::Acquire);
        if mic.failed.load(Ordering::Acquire)
            || system
                .as_ref()
                .is_some_and(|input| input.failed.load(Ordering::Acquire))
        {
            return Err("device".into());
        }
        if stopping || Instant::now() >= next {
            let mic_frames = mic.read(stopping || on_hold);
            let system_frames = system
                .as_ref()
                .map(|input| input.read(stopping || on_hold))
                .unwrap_or_default();
            let level = |frames: &[f32]| frames.iter().fold(0.0_f32, |peak, s| peak.max(s.abs()));
            let count = if stopping || on_hold {
                mic_frames.len().max(system_frames.len())
            } else {
                BLOCK
            };
            let captured = if let Some(recording) = &mut output {
                let mix = mixer.mix(&mic_frames, &system_frames, count);
                if !mix.is_empty() {
                    recording.append(&mix).map_err(|_| "storage")?;
                }
                recording.samples as f64 / wave::RATE as f64
            } else {
                elapsed.min(SOUND_CHECK).as_secs_f64()
            };
            report(CaptureProgress {
                elapsed: captured,
                mic: level(&mic_frames),
                system: level(&system_frames),
            });
            if stopping
                || output
                    .as_ref()
                    .is_some_and(|recording| recording.samples >= MAX_SAMPLES)
            {
                return Ok(());
            }
            next += Duration::from_millis(BLOCK_MS as u64);
        }
        std::thread::sleep(Duration::from_millis(10));
    }
}
