import { spawn } from 'node:child_process';

const rate = 16000;
const maxFrameBytes = 8192;
const maxSeconds = 8;
const silenceSeconds = 0.65;
const unknown = 'ไม่ทราบผู้พูด';

export function waveBuffer(frames) {
  const size = frames.reduce((sum, frame) => sum + frame.length, 0);
  const wav = Buffer.alloc(44 + size);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(size + 36, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(size, 40);
  let cursor = 44;
  for (const frame of frames) {
    frame.copy(wav, cursor);
    cursor += frame.length;
  }
  return wav;
}

export function whisperThai(model, cli = 'whisper-cli') {
  return (wav, signal) => new Promise((resolve, reject) => {
    const args = ['-m', model, '-l', 'th', '-f', '-', '-nt', '-np', '-sns', '-bo', '1', '-bs', '1', '-otxt', '-of', '-'];
    const process = spawn(cli, args, {
      stdio: ['pipe', 'pipe', 'ignore'],
      signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
    });
    let text = '';
    process.stdout.setEncoding('utf8').on('data', chunk => {
      text += chunk;
      if (text.length > 8000) process.kill();
    });
    process.on('error', () => reject(new Error('thai_transcription')));
    process.on('close', code => {
      if (code !== 0) return reject(new Error('thai_transcription'));
      resolve(text.trim().replace(/\s+/g, ' ').replace(/\[(?:BLANK_AUDIO|silence)\]/gi, '').trim());
    });
    process.stdin.on('error', () => {});
    process.stdin.end(wav);
  });
}

function voiced(pcm) {
  let energy = 0;
  for (let i = 0; i < pcm.length; i += 2) {
    const sample = pcm.readInt16LE(i) / 32768;
    energy += sample * sample;
  }
  return energy / (pcm.length / 2) >= 0.000025;
}

export function createAudioTurns(transcribe, onText) {
  const streams = new Map();
  const abort = new AbortController();
  let queue = Promise.resolve();
  let pending = 0;
  let sequence = 0;
  let failure;

  function flush(key, turn) {
    streams.delete(key);
    if (turn.voiced < 0.60 || abort.signal.aborted) return;
    if (pending >= 12) {
      failure ??= new Error('audio_overloaded');
      return;
    }
    const winner = [...turn.votes].find(([, seconds]) => seconds >= turn.voiced * 0.75);
    const speaker = winner?.[0] ?? unknown;
    const id = String(++sequence);
    pending++;
    queue = queue.then(async () => {
      if (abort.signal.aborted) return;
      const pcm = waveBuffer(turn.frames.slice(0, turn.lastVoice + 1));
      turn.frames.length = 0;
      const text = await transcribe(pcm, abort.signal);
      if (text && !abort.signal.aborted) {
        onText({ id, speaker, text, start: turn.start, end: turn.end });
      }
    }).catch(error => { failure ??= error; }).finally(() => { pending--; });
  }

  function ingest(frames) {
    if (failure) throw failure;
    if (abort.signal.aborted) return 0;
    let audible = 0;
    for (const { stream, speaker, t, pcm: encoded } of frames) {
      if (typeof stream !== 'string' || typeof encoded !== 'string' || encoded.length > 11000 ||
          !Number.isFinite(t) || t < 0) continue;
      const pcm = Buffer.from(encoded, 'base64');
      if (pcm.length < 2 || pcm.length > maxFrameBytes || pcm.length % 2) continue;
      const speaking = voiced(pcm);
      if (speaking) audible++;
      const duration = pcm.length / (rate * 2);
      let turn = streams.get(stream);
      // A virtual sink mixes every participant into the same stream.
      const changed = stream === 'virtual' && speaking && speaker && turn?.speaker && turn.speaker !== speaker;
      if (turn && (changed || t - turn.end >= silenceSeconds || t - turn.start >= maxSeconds)) {
        flush(stream, turn);
        turn = undefined;
      }
      if (!turn) {
        if (!speaking || streams.size >= 16) continue;
        turn = { speaker, start: t, end: t, voiced: 0, votes: new Map(), frames: [], lastVoice: 0 };
        streams.set(stream, turn);
      }
      turn.frames.push(pcm);
      if (!speaking) continue;
      turn.end = t + duration;
      turn.lastVoice = turn.frames.length - 1;
      turn.voiced += duration;
      if (typeof speaker === 'string' && speaker && speaker.length <= 80) {
        turn.votes.set(speaker, (turn.votes.get(speaker) ?? 0) + duration);
      }
    }
    return audible;
  }

  async function finish(cancel = false) {
    if (cancel) {
      abort.abort();
      streams.clear();
    } else {
      for (const [stream, turn] of streams) flush(stream, turn);
    }
    await queue;
    if (failure && !cancel) throw failure;
  }

  return { ingest, finish };
}
