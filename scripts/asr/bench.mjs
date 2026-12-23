// Offline file fixtures only. Never feed this file benchmark a live meeting.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { profile, verifyThreads } from './profile.mjs';
import { score } from './score.mjs';

const argv = process.argv.slice(2);
const once = argv.at(-1) === '--once';
if (once) argv.pop();
const [manifest, directory, engine, executable, model, count, mode] = argv;
if (argv.length > 7 || !model || !['whisper', 'typhoon'].includes(engine))
  throw new Error(
    'Usage: node scripts/asr/bench.mjs MANIFEST AUDIO_DIR whisper|typhoon EXECUTABLE MODEL [default|N] [off|words|aliases] [--once]',
  );
const settings = profile(engine, count, mode);
const clips = JSON.parse(readFileSync(manifest, 'utf8'));
if (
  !Array.isArray(clips) ||
  !clips.length ||
  clips.some((c) => !c.id) ||
  new Set(clips.map((c) => c.id)).size !== clips.length
)
  throw new Error('Missing or duplicate clips');

function decode(clip) {
  const file = resolve(directory, clip.file);
  const options = {
    encoding: 'utf8',
    windowsHide: true,
    env: settings.env,
    stdio: 'pipe',
  };
  const dir = mkdtempSync(join(tmpdir(), 'velo-asr-'));
  try {
    const output = join(dir, 'result.json');
    const args =
      engine === 'whisper'
        ? [file, model, 'cpu', output]
        : [
            '--threads',
            String(settings.threads),
            'transcribe',
            '--model',
            model,
            ...settings.args,
            file,
          ];
    const started = performance.now();
    const { status, stdout, stderr, error } = spawnSync(
      executable,
      args,
      options,
    );
    if (error) throw error;
    const wallMs = performance.now() - started;
    if (status !== 0)
      throw new Error(
        'ASR process failed for clip ' + clip.id + ' (exit ' + status + ')',
      );
    if (engine === 'typhoon') {
      if (!/backend f32 \(Accelerate,/.test(stderr))
        throw new Error('Unverified Typhoon backend');
      const result = JSON.parse(stdout);
      if (
        settings.args.length &&
        (!/"keyword_boosting":\s*true/.test(stderr) ||
          !Array.isArray(result.keywords))
      )
        throw new Error('Typhoon model did not confirm keyword support');
      return {
        ...clip,
        threads: settings.threads,
        hypothesis: result.text,
        audioMs: result.audio_s * 1000,
        elapsedMs: wallMs,
        decodeMs: result.total_ms,
      };
    }
    const result = JSON.parse(readFileSync(output, 'utf8'));
    if (result.prompt !== settings.prompt)
      throw new Error('Unexpected Whisper prompt');
    if (
      result.execution?.device !== 'cpu' ||
      result.execution.fallback ||
      result.execution.gpu_name ||
      !/use gpu\s*=\s*0\s*$/m.test(stderr) ||
      /whisper_backend_init_gpu: using|use gpu\s*=\s*1/.test(stderr)
    )
      throw new Error('Unverified Whisper backend');
    return {
      ...clip,
      threads: verifyThreads(stderr, settings.threads),
      hypothesis: result.segments.map((s) => s.text).join(' '),
      audioMs: result.audio_seconds * 1000,
      elapsedMs: wallMs,
      decodeMs: result.transcription_seconds * 1000,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const runs = [];
for (let i = 0; i < (once ? 1 : 4); i++) {
  const decoded = clips.map(decode);
  // Extraction can pad the final PCM packet. Use the reference duration
  // for cross-engine RTF, but expose the processed duration separately.
  const rows = decoded.map((row) => ({
    ...row,
    audioMs: row.sourceMs ?? row.audioMs,
  }));
  const sum = (key) => rows.reduce((n, row) => n + row[key], 0);
  if (
    rows.some(
      (row) =>
        row.threads !== rows[0].threads ||
        (runs.length && runs[0].threads !== row.threads),
    )
  )
    throw new Error('Inconsistent thread counts');
  const run = {
    engine,
    threads: rows[0].threads,
    vocabulary: settings.vocabulary,
    mixedTermRecall: score(rows.filter((row) => row.group === 'mixed'))
      .termRecall,
    silenceWithText: rows.filter(
      (row) => row.group === 'silence' && row.hypothesis.trim(),
    ).length,
    round: i,
    audioMs: sum('audioMs'),
    processedMs: decoded.reduce((n, row) => n + row.audioMs, 0),
    elapsedMs: sum('elapsedMs'),
    decodeMs: sum('decodeMs'),
    ...score(rows),
    thaiCer: score(rows.filter((row) => row.group === 'thai')).cer,
  };
  console.log(JSON.stringify(run));
  runs.push(run);
}
if (!once) {
  const median = (key) =>
    runs
      .slice(1)
      .map((r) => r[key])
      .sort((a, b) => a - b)[1];
  console.log(
    JSON.stringify({ medianMs: median('elapsedMs'), medianRtf: median('rtf') }),
  );
}
