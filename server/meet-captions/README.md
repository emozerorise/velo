# Google Meet caption bot pilot

Use a dedicated graphical Chrome session on a bot host. For captions or the WebRTC adapter, start Chrome with an empty profile, a loopback-only debugging port, and muted output:

```sh
chromium --user-data-dir=/path/to/dedicated-profile --remote-debugging-port=47820 --mute-audio about:blank
node server/meet-captions/server.mjs
```

Run the server from the Velo checkout with Node 22 or later. It listens on `127.0.0.1:47819`; Chrome's debugger must also stay on loopback. On a standalone host provide a TLS reverse proxy to the job API, set `VELO_MEET_BOT_TOKEN` on the server and Velo, and launch Velo with `VELO_MEET_BOT_URL` set to that HTTPS address. The UI uses Velo's selected summary model. The job API allows one meeting at a time.

1. In Velo, open **Live meeting** and paste the link under **Google Meet caption bot**. Confirm that participants agree to use captions for the summary and select **Send caption bot**.
2. On the bot host, continue without microphone and camera, enter **Velo Caption Bot**, and submit Google's request to join. The customer host must admit the bot. Turn on live captions and select the meeting language on the bot host.
3. Leave the call using Meet for automatic completion, or select **Finish and summarise** in Velo. Velo opens the caption transcript in its existing summary reader and starts the configured model. A completed job can also be reopened from the pilot card in the same Velo session.

The operator handles Google guest entry and caption setup. The bot reads only visible caption text and speaker labels. It creates no audio or video file and needs no extension. The server holds the completed caption rows in memory for up to an hour, and Velo saves the transcript and summary locally. Captions and the summary may contain customer information.

## Thai live audio pilot

Set `VELO_MEET_WHISPER_MODEL` to a multilingual whisper.cpp model on the bot host. Install `whisper-cli` on the host or set `VELO_MEET_WHISPER_CLI` to its absolute path. In Velo, choose **Live audio · Thai** and confirm the participants have agreed to live transcription. The operator still submits the guest request in Chrome. Keep live captions off.

The bot uses browser-received WebRTC audio and passes short, bounded buffers to Whisper through stdin. There are no audio files. The only meeting data the job API returns is text, timing, and diagnostic counts. A participant name is added only if a single visible speaker signal or a single unmuted participant is consistent over most of a voiced turn. If the signal is missing, hidden, or ambiguous, the line remains unnamed.

For signal checks, compare `audioFrames` with `voicedFrames`. Chrome can count incoming RTP packets while Web Audio gets zeroed samples when the remote track lacks a media element. The bot attaches a muted audio element to each received track to keep the decoder active. A controlled Chrome WebRTC loopback verified nonzero PCM with this attachment. Meeting-level acceptance still needs an audible sample from each participant with Live Captions off.


## Virtual speaker pilot

The optional Docker adapter reads only the dedicated PulseAudio sink `velo_meet.monitor` after admission. Use one disposable browser per meeting, with no unrelated tabs. Chromium must have playback enabled. Its default input is a separate silent monitor. The server needs local Docker access, Node 22+, whisper-cli and a multilingual Whisper model.

On a host that supports sandboxed Chromium in Docker, run from the checkout:

```sh
docker build -t velo-meet-device:qa server/meet-captions/device
docker run --rm -d --name velo-meet-device --shm-size=512m --tmpfs /tmp:rw,nosuid,nodev,mode=1777 -p 127.0.0.1:47820:47820 -p 127.0.0.1:46080:6080 velo-meet-device:qa
docker exec velo-meet-device pactl list short sources
export VELO_MEET_AUDIO_CONTAINER=velo-meet-device
export VELO_MEET_WHISPER_MODEL=/absolute/path/to/multilingual-model.bin
node server/meet-captions/server.mjs
```

Keep both unauthenticated control ports private on a trusted isolated host. Check the browser is running before starting a job. If Chromium reports a namespace error, use a host with working browser sandbox support before connecting to Meet. Select live Thai audio in Velo. Use the desktop at http://127.0.0.1:46080/vnc.html to request admission with camera and microphone off. Leave captions off. Stop the container after the job with `docker stop velo-meet-device`.

The monitor supplies one mixed channel. Names come from visible speaking indicators sampled during playout. Overlapping voices cannot be separated reliably. The adapter pipes PCM to Whisper in memory. Only text and timestamps reach the existing summary reader. The offline test used synthetic Thai speech and simulated participant indicators. Live Meet attribution remains unverified.

## Local Typhoon worker

Use the **Live audio · Thai** option and leave captions off. This path uses the
existing virtual speaker or WebRTC audio adapter. Run the bot on the Velo
machine. Install Typhoon in Velo settings and choose it explicitly or select
Automatic with Typhoon installed. For the standard macOS application from the
repository root, after setting up the virtual speaker above, run

```sh
export VELO_MEET_VELO_BIN="$PWD/src-tauri/target/aarch64-apple-darwin/release/bundle/macos/Velo.app/Contents/MacOS/velo"
export VELO_TYPHOON_MODEL="$HOME/Library/Application Support/com.velo.player/typhoon-edge-33m"
export VELO_MEET_AUDIO_CONTAINER=velo-meet-device
node server/meet-captions/server.mjs
```

Use the actual container name and application data directory for your build.
The app and server must use the same model. The optional VELO_TYPHOON_MODEL
override in the desktop process refers to an already converted directory.
Set neither path from an HTTP request. The server chooses the executable and
model locally and forwards only the enabled dictionary and ASR options to one
child process per meeting. The child receives length-prefixed PCM turns via
stdin. Finish drains the queue and closes the child. Cancel discards pending
turns. No audio file is created. The local server and Chrome debugger should
stay bound to loopback. Use a local, downloaded Ollama model for summaries.

The file installer checks SHA-256 of the pinned
[Typhoon ASR Edge Streaming checkpoint](https://huggingface.co/typhoon-ai/typhoon-asr-edge-streaming/tree/2794936b8ce171e670d44be0556e6377dfe2e1c3)
before copying tensor ranges. When changing that checkpoint regenerate the
index with scripts/asr/edge_index.py using a matching reference export,
review the vocabulary offsets and config, and run the ignored
offline_install_and_decode test with VELO_EDGE_NEMO and VELO_EDGE_WAV (the
synthetic mixed.wav). The app never executes checkpoint code.
