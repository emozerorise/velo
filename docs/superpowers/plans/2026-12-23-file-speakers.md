# Local speaker review implementation plan

**Goal** — Attribute meeting contributions to names confirmed by the listener, keeping the original transcript and timestamps intact.

**Design** — For local recordings, offer optional on-device grouping by acoustic similarity over existing timed segments. Keep automatic assignments provisional until review. One segment can have one speaker or remain unknown. Let users preview, reassign, skip, rename and regenerate without repeating ASR. Existing Meet captions retain their labels. Never infer identity or ownership from voice.

**Stack** — Rust, rustfft, Tauri commands, Vue and Pinia. PLAN.md §31.8 keeps the chained run in the frontend.

1. Extract 16 kHz audio in a cancellable worker. Test silence, distinct voices, repeated turns and short segments.
2. Validate assignments, preserve raw text, persist per-file labels and track summary freshness. Check compatibility with old caches.
3. Pause opted-in summary chains for review. Show confirmed names in transcript, timeline, PDF, summary and chat context. Test skip, file switch and rename paths.
4. Verify both locales, typecheck, lint, frontend build, Rust format, Clippy and tests. No release changes.
