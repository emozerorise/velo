import { spawn } from 'node:child_process';

const bytesPerSecond = 32000;
const frameSize = bytesPerSecond / 10;

export function monitorFrames() {
  let remainder = Buffer.alloc(0);
  let pending = [];
  let offset = 0;
  let lastSpeaker;

  function append(bytes) {
    pending.push({
      stream: 'virtual', t: offset / bytesPerSecond,
      speaker: lastSpeaker, pcm: bytes.toString('base64'),
    });
    offset += bytes.length;
  }

  return {
    push(chunk, speaker) {
      if (pending.length * frameSize + remainder.length + chunk.length > bytesPerSecond * 4) {
        throw new Error('audio_overloaded');
      }
      lastSpeaker = speaker;
      remainder = Buffer.concat([remainder, chunk]);
      while (remainder.length >= frameSize) {
        append(remainder.subarray(0, frameSize));
        remainder = remainder.subarray(frameSize);
      }
    },
    drain(final = false) {
      if (final && remainder.length >= 2) {
        append(remainder.subarray(0, remainder.length & ~1));
        remainder = Buffer.alloc(0);
      }
      const frames = pending;
      pending = [];
      return frames;
    },
  };
}

export function startMonitor(container, firstSpeaker) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(container)) throw new Error('virtual_device');
  const frames = monitorFrames();
  let current = firstSpeaker;
  let failure;
  let lastData = Date.now();
  const capture = spawn('docker', ['exec', '-i', container, 'sh', '-c',
    'parec --device=velo_meet.monitor --raw --format=s16le --channels=1 --rate=16000 --latency-msec=50 & pid=$!; read stop; kill "$pid"; wait "$pid"'],
  { stdio: ['pipe', 'pipe', 'ignore'] });
  capture.stdin.on('error', () => {});
  capture.on('error', () => { failure = new Error('virtual_device'); });
  capture.on('exit', () => { failure ??= new Error('virtual_device'); });
  capture.stdout.on('data', chunk => {
    if (failure) return;
    lastData = Date.now();
    try {
      frames.push(chunk, current);
    } catch (error) {
      failure = error;
    }
  });
  return {
    read(speaker, final = false) {
      if (failure) throw failure;
      if (Date.now() - lastData > 5000) throw new Error('virtual_device');
      current = speaker;
      return frames.drain(final);
    },
    close() { capture.stdin.end(); },
  };
}
