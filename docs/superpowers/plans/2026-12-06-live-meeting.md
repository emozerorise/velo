# Live Meeting Implementation Plan

The approved three-column Velo mockup defines the separate meeting workspace. The welcome screen and player provide an entry point. Returning to the existing reader preserves its state until the user opens a different recording.

1. Test speaker selection against recording time, individual overrides, and bulk correction. Implement meeting metadata and VTT import in `src/types/meeting.ts`.
2. Stream microphone and optional loopback audio to a seekable PCM WAV in app data. Use WASAPI loopback on Windows and allow a selected loopback input on macOS. Stamp marks against recorded audio time and keep capture responsive during transcription.
3. Use offline Whisper on bounded recording intervals. Save meeting notes, participant assignments, and transcript previews as separate meeting records. Open the full audio in the existing library and reader for the normal summary workflow.
4. Build the meeting workspace with playback, levels, keyboard tagging, inline correction, notes, and archive. Verify import, pause and resume, recovery, and the existing frontend and Rust suites.

## Follow-up from the guest Meet test

- Normalize the microphone independently before combining it with the system stream. Test quiet speech, floor noise, loud loopback, and clipping with the measured level range from the first call.
- For recordings owned by the live meeting archive, retry an invalid summary once with a compact exact-source instruction. Keep the ordinary file path and its reference validator intact. For a built-in format, provide timestamped verbatim excerpts when the model cannot produce valid references, with a visible notice that these are transcript excerpts.
- Verify with native capture and distinct spoken phrases over the new guest Meet link, then open that same WAV and generate a result through the original summary screen.

## Support pilot

1. Fix new meetings to Google Meet, preserve old archive labels, and guide the host through a specific microphone and a matching Meet speaker and Velo loopback input.
2. Before recording, run a 15-second meter-only check using the same native input streams. Keep peak observations separate and create no recording or transcript during the check. Keep recording available after the user chooses an audio source, including an explicit microphone-only choice.
3. Reuse the existing Whisper model installer and reader. Build an Apple Silicon pilot with its own bundle identifier, no stable update endpoint, bundled native libraries, and a short Thai setup guide.
4. Test no-file checks, missing audio devices, actual pilot UI, independent input meters, and the existing summary path.

## Google Meet captions prototype

1. Capture named rows from the visible captions region of the explicitly selected Meet tab. Link the extension to the currently recording Velo session with an ephemeral loopback port and a random pairing code. Disable forwarding when the tab navigates, disconnects, or Velo stops.
2. Compare caption text and recording time with Whisper segments. Leave uncertain matches blank and preserve manual corrections. Persist the resulting speaker assignments without replacing the transcript or sending data to the summary pipeline.
3. Verify parsing, stale and ambiguous matches, token rejection, no remote access, and the existing summary tests. Load the unpacked prototype into Chrome and join a consented customer test room as a guest to verify real named captions.
