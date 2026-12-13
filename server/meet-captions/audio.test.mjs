import { expect, it, vi } from 'vitest';
import { createAudioTurns, waveBuffer } from './audio.mjs';

const frame = (speaker, t, sample = 2000) => ({
  stream: 'one', speaker, t, pcm: Buffer.from(Int16Array.from({ length: 4096 }, () => sample).buffer).toString('base64'),
});

it('writes a 16 kHz mono WAV header in memory', () => {
  const payload = Buffer.alloc(8192);
  const wav = waveBuffer([payload]);
  expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
  expect(wav.readUInt32LE(24)).toBe(16000);
  expect(wav.readUInt16LE(22)).toBe(1);
  expect(wav.subarray(44)).toEqual(payload);
});

it('uses a consistent visible name and leaves ambiguous speech unnamed', async () => {
  const transcribe = vi.fn(async () => 'ข้อความทดสอบ');
  const result = [];
  const audio = createAudioTurns(transcribe, row => result.push(row));
  audio.ingest([frame('กานต์', 0), frame('กานต์', 0.25), frame('กานต์', 0.5), frame(null, 0.75, 0), frame(null, 1, 0), frame(null, 1.25, 0)]);
  audio.ingest([frame('กานต์', 2), frame('แอน', 2.25), frame('แอน', 2.5), frame(null, 2.75, 0)]);
  await audio.finish();
  expect(result.map(({ speaker }) => speaker)).toEqual(['กานต์', 'ไม่ทราบผู้พูด']);
  expect(transcribe).toHaveBeenCalledTimes(2);
  expect(result.every(row => !('pcm' in row))).toBe(true);
});

it('drops silence and queued unfinished turns when cancelled', async () => {
  const transcribe = vi.fn(async () => 'ข้อความทดสอบ');
  const audio = createAudioTurns(transcribe, () => {});
  audio.ingest([frame(null, 0, 0), frame(null, 0.25, 0), frame('Ann', 3), frame('Ann', 3.25), frame('Ann', 3.5)]);
  await audio.finish(true);
  expect(transcribe).not.toHaveBeenCalled();
});
