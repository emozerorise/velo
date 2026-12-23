import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

// The turns queue serializes requests, so only one PCM buffer can be in flight.
// Executable and checkpoint paths come from the server operator, never HTTP.
export function edgeSession(binary, model, options) {
  let pending;
  let closed = false;
  const child = spawn(binary, ['--velo-typhoon-live'], {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
    env: { ...process.env, VELO_TYPHOON_MODEL: model },
  });
  const close = () => {
    if (closed) return;
    closed = true;
    pending?.reject(new Error('thai_transcription'));
    child.stdin.destroy();
    child.kill();
  };
  child.once('error', close);
  child.once('close', close);
  child.stdin.on('error', close);
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    try {
      const value = JSON.parse(line);
      if (typeof value !== 'string' || !pending) return close();
      pending.resolve(value);
    } catch {
      close();
    }
  });
  child.stdin.write(JSON.stringify(options) + '\n');
  async function transcribe(wav, signal) {
    if (closed || pending || signal.aborted)
      throw new Error('thai_transcription');
    const timer = setTimeout(close, 45000);
    signal.addEventListener('abort', close, { once: true });
    try {
      return await new Promise((resolve, reject) => {
        pending = { resolve, reject };
        const size = Buffer.alloc(4);
        size.writeUInt32LE(wav.length - 44);
        child.stdin.write(size);
        child.stdin.write(wav.subarray(44));
      });
    } finally {
      signal.removeEventListener('abort', close);
      clearTimeout(timer);
      pending = undefined;
    }
  }
  return { transcribe, close };
}
