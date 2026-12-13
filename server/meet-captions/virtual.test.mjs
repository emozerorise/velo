import { expect, it } from 'vitest';
import { createAudioTurns } from './audio.mjs';
import { monitorFrames } from './virtual.mjs';

it('reassembles fragmented PCM and separates consecutive named turns on a mixed sink', async () => {
  const rows = [];
  const turns = createAudioTurns(async () => 'ทดสอบ', row => rows.push(row));
  const monitor = monitorFrames();
  const pcm = Buffer.alloc(32000, 16);
  for (const speaker of ['กานต์', 'แอน', 'กานต์']) {
    monitor.push(pcm.subarray(0, 101), speaker);
    monitor.push(pcm.subarray(101), speaker);
    expect(turns.ingest(monitor.drain())).toBe(10);
  }
  await turns.finish();
  expect(rows.map(row => [row.start, row.speaker])).toEqual([[0, 'กานต์'], [1, 'แอน'], [2, 'กานต์']]);
});

it('keeps a partial last frame and rejects stalled consumers', () => {
  const monitor = monitorFrames();
  monitor.push(Buffer.alloc(1600), null);
  expect(monitor.drain()).toEqual([]);
  expect(monitor.drain(true)).toHaveLength(1);
  expect(() => monitor.push(Buffer.alloc(320000), null)).toThrow('audio_overloaded');
});
