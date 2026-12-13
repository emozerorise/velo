import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = fileURLToPath(new URL('./support-keywords.txt', import.meta.url));
const words = readFileSync(path, 'utf8')
  .trim()
  .split(/\r?\n/)
  .map((line) => line.split('=')[0].trim())
  .join(',');

export function profile(engine, count = 'default', vocabulary = 'off') {
  if (
    count !== 'default' &&
    (!/^[1-9]\d*$/.test(count) || !Number.isSafeInteger(Number(count)))
  )
    throw new Error('Invalid thread count');
  const whisper = engine === 'whisper';
  if (
    !['off', 'words', 'aliases'].includes(vocabulary) ||
    (whisper && vocabulary === 'aliases')
  )
    throw new Error('Invalid vocabulary mode');
  const threads =
    count === 'default' ? (whisper ? undefined : 2) : Number(count);
  const prompt = whisper && vocabulary === 'words' ? words : '';
  const args =
    !whisper && vocabulary !== 'off'
      ? ['--keywords', vocabulary === 'words' ? words : '@' + path]
      : [];
  const env = {
    ...process.env,
    VELO_BENCH_LANGUAGE: 'th',
    VELO_BENCH_PROMPT: prompt,
  };
  delete env.VELO_BENCH_THREADS;
  if (whisper && threads) env.VELO_BENCH_THREADS = String(threads);
  return { threads, vocabulary, prompt, args, env };
}

export function verifyThreads(log, requested) {
  const actual = Number(/Whisper decoder threads = (\d+)/.exec(log)?.[1]);
  if (!actual || (requested && requested !== actual))
    throw new Error('Missing or mismatched Whisper thread count');
  return actual;
}
