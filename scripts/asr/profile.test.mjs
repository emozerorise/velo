import test from 'node:test';
import assert from 'node:assert/strict';
import { profile, verifyThreads } from './profile.mjs';

test('baseline excludes vocabulary and clears inherited overrides', () => {
  const base = profile('whisper');
  assert.equal(base.prompt, '');
  assert.equal(base.env.VELO_BENCH_PROMPT, '');
  assert.equal(base.env.VELO_BENCH_THREADS, undefined);
  assert.equal(profile('whisper', '4').env.VELO_BENCH_THREADS, '4');
  assert.equal(base.threads, undefined);
  assert.deepEqual(profile('typhoon').args, []);
});
test('keyword modes use the same target spellings', () => {
  const plain = profile('typhoon', '2', 'words');
  assert.deepEqual(plain.args, [
    '--keywords',
    profile('whisper', '4', 'words').prompt,
  ]);
  assert.match(plain.args[1], /IGENCO/);
  assert.ok(!plain.args[1].includes('='));
  assert.match(profile('typhoon', '2', 'aliases').args[1], /^@/);
  assert.throws(() => profile('whisper', '2', 'aliases'));
  assert.throws(() => profile('whisper', '0'));
});
test('require the effective native thread count', () => {
  assert.equal(verifyThreads('Whisper decoder threads = 11'), 11);
  assert.throws(() => verifyThreads('missing', 2));
  assert.throws(() => verifyThreads('Whisper decoder threads = 2', 4));
});
