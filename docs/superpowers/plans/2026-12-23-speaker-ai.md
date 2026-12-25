# Offline diarization and turn review

Use local sherpa-onnx segmentation and speaker embeddings with automatic speaker count. Preserve the existing acoustic fallback and identify it explicitly. Keep audio offline. Use the app data directory for the optional isolated runtime. Keep the user-confirmed names workflow.

1. Install pinned runtime and verified models. Run on the original 16 kHz audio, support cancellation and remove temporary data. Test the fallback.
2. Map speech intervals to ASR segments. Split on sustained changes at approximate ICU word boundaries, preserving all source text and original rows. Flag overlap, short, ambiguous, and estimated boundaries. Test timing, preservation and review flags.
3. Preview the proposal without writing it. Save only the current revision on confirmation. Surface confidence and filter review rows by original index. Verify persistence and existing summary flows.
4. Compare the same 23 clear clips and seven mixed clips separately, without tuning to their labels. Run frontend, Rust, and app bundle checks. Leave meeting data unchanged during evaluation.

## Running the optional engine

With uv and Python available, run `python3 scripts/setup-speakers.py` once per user. It provisions an isolated Python 3.12 environment under the Velo app data directory. The download script checks the model digests before installing pyannote segmentation 3.0 and CAM++ from the sherpa-onnx releases. The desktop bundle does not include this environment. If the runtime is missing or inference fails, Velo labels the basic fallback. No inference request sends audio to a server.

For a local regression test, set VELO_DIAR_TRANSCRIPT to an absolute cached transcript path under the app's transcripts directory and VELO_DIAR_RESULT to a fresh output path in a private temporary directory. In src-tauri run `cargo test --locked --lib evaluate_recording -- --ignored`. The report contains start and end in seconds, zero-based group or null, and review reason. Original text and labels are not exported. Check the same time points before and after. Exclude mixed-voice windows from single-speaker accuracy and report those separately. Confidence labels reflect temporal support, not calibrated probabilities.
