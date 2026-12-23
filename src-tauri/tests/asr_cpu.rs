#[test]
fn reject_unverified_cpu() {
    assert!(!verified_cpu(""));
    assert!(!verified_cpu("use gpu    = 1"));
    assert!(verified_cpu(
        "whisper_init_with_params_no_state: use gpu    = 0"
    ));
    assert!(!verified_cpu(
        "use gpu = 0\nwhisper_backend_init_gpu: using Metal backend"
    ));
}

use std::path::Path;
use std::sync::{atomic::AtomicBool, Arc, Mutex};
use std::time::Instant;
use velo_lib::transcript::{audio, engine, TranscriptSegment};

fn verified_cpu(log: &str) -> bool {
    let mut found = false;
    for line in log.lines() {
        if line.contains("whisper_backend_init_gpu: using") {
            return false;
        }
        if let Some((_, value)) = line.split_once("use gpu") {
            if value.trim() != "= 0" {
                return false;
            }
            found = true;
        }
    }
    found
}

struct Run {
    segments: Vec<TranscriptSegment>,
    elapsed_ms: f64,
}

fn benchmark_cpu(model: &Path, samples: &[f32], prompt: &str) -> Result<Run, String> {
    // The requested device alone cannot prove what the native backend used.
    #[derive(Clone, Default)]
    struct Log(Arc<Mutex<Vec<u8>>>);
    impl std::io::Write for Log {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            self.0.lock().unwrap().write(bytes)
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let log = Log::default();
    let output = log.clone();
    let subscriber = tracing_subscriber::fmt()
        .with_ansi(false)
        .without_time()
        .with_writer(move || output.clone())
        .finish();
    let start = Instant::now();
    let (_, segments) = tracing::subscriber::with_default(subscriber, || {
        engine::transcribe_with_device(
            model,
            samples,
            "th",
            prompt,
            &Arc::new(AtomicBool::new(false)),
            Arc::new(|_| {}),
            engine::TranscriptionDevice::Cpu,
        )
    })
    .map_err(|e| e.to_string())?;
    let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;
    if !verified_cpu(&String::from_utf8_lossy(&log.0.lock().unwrap())) {
        return Err("Unverified CPU backend".into());
    }
    Ok(Run {
        segments,
        elapsed_ms,
    })
}

#[test]
#[ignore = "requires a local model and 16 kHz mono PCM WAV"]
fn cpu_fixture() {
    let media = std::env::var("VELO_TEST_MEDIA").expect("set VELO_TEST_MEDIA");
    let model = std::env::var("VELO_WHISPER_MODEL").expect("set VELO_WHISPER_MODEL");
    let samples = audio::read_samples(Path::new(&media)).unwrap();
    let run = benchmark_cpu(Path::new(&model), &samples, "").unwrap();
    let audio_ms = samples.len() as f64 / 16.0;
    println!(
        "{}",
        serde_json::json!({"device":"cpu","audioMs":audio_ms,
        "elapsedMs":run.elapsed_ms,"segments":run.segments.len(),"rtf":run.elapsed_ms/audio_ms})
    );
}
