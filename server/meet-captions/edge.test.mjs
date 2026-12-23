import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { edgeSession } from './edge.mjs';
import { waveBuffer } from './audio.mjs';

it('fails closed on worker startup failure', async () => {
  const session = edgeSession('missing-velo-test-binary', 'missing', {});
  await expect(
    session.transcribe(
      waveBuffer([Buffer.alloc(32000)]),
      new AbortController().signal,
    ),
  ).rejects.toThrow('thai_transcription');
  session.close();
});
const {
  VELO_MEET_VELO_BIN: binary,
  VELO_TYPHOON_MODEL: model,
  VELO_EDGE_WAV: wav,
} = process.env;
it.skipIf(!binary || !model || !wav)(
  'decodes two PCM turns on one local worker',
  async () => {
    const session = edgeSession(binary, model, {
      enabled: true,
      dictionary: [{ text: 'Workflow', spoken: ['เวิร์คโฟลว์'] }],
    });
    try {
      const turn = waveBuffer([readFileSync(wav).subarray(44, 44 + 8 * 32000)]);
      const signal = new AbortController().signal;
      for (let i = 0; i < 2; i++)
        expect(await session.transcribe(turn, signal)).toContain('Workflow');
    } finally {
      session.close();
    }
  },
  45000,
);
