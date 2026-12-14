import { describe, expect, it } from 'vitest';
import {
  choose,
  modeFor,
  type Mode,
  type Profile,
  type Trial,
} from '@/utils/asrProfile';
import { defaults } from '@/utils/asr';

const both = { ready: true, typhoon_ready: true };
const base: Profile = {
  cpu: 'test',
  cores: 6,
  logical: 12,
  ram: 16 * 2 ** 30,
  available: 6 * 2 ** 30,
  gpu: ['gpu', 4 * 2 ** 30],
  shared: false,
  created: 0,
  sample_ms: 20000,
  trials: [],
};
const trial = (
  model: Trial['model'],
  device: Trial['device'],
  ms: number,
  threads: 2 | 4 = 4,
): Trial => ({ model, device, ms, threads, peak: 2 ** 30, ok: true });
const edge = trial('typhoon', 'cpu', 140, 2);
const cpu = trial('whisper', 'cpu', 7200);
const gpu = trial('whisper', 'gpu', 1800);
const profile = {
  ...base,
  trials: [edge, trial('typhoon', 'cpu', 180), cpu, gpu],
};
const pick = (mode: Mode, language = 'th', p: Profile = profile) =>
  choose({ ...defaults(), mode }, language, 'auto', both, p);
describe('ASR device policy', () => {
  it('keeps legacy manual choices and explicit CPU', () => {
    expect(modeFor(defaults())).toBe('manual');
    expect(modeFor({ ...defaults(), model: 'auto' })).toBe('auto');
    expect(
      choose({ ...defaults(), mode: 'auto' }, 'th', 'cpu', both, profile).model,
    ).toBe('typhoon');
    expect(
      choose({ ...defaults(), threads: 2 }, 'th', 'cpu', both, profile),
    ).toEqual({ model: 'whisper', device: 'cpu', threads: 2 });
  });
  it('selects a verified fast GPU, but speed prioritises the quickest run', () => {
    expect(pick('auto').device).toBe('gpu');
    expect(pick('speed')).toEqual({
      model: 'typhoon',
      device: 'cpu',
      threads: 2,
    });
    expect(pick('auto', 'th', { ...profile, available: 2 ** 29 }).model).toBe(
      'typhoon',
    );
  });
  it('avoids missing, slow and failed GPUs', () => {
    for (const p of [
      { ...base, gpu: null, trials: [cpu, edge] },
      { ...base, trials: [cpu, edge, { ...gpu, ok: false }] },
      { ...base, trials: [cpu, edge, { ...gpu, ms: 6000 }] },
    ]) {
      expect(pick('auto', 'th', p).model).toBe('typhoon');
    }
    expect(pick('detail', 'th', { ...base, trials: [edge, cpu] }).model).toBe(
      'whisper',
    );
  });
  it('keeps automatic language detection, mixed and English on Whisper', () => {
    for (const lang of ['auto', 'th-en', 'en'])
      expect(pick('speed', lang).model).toBe('whisper');
  });
  it('handles a single installed model, without using stale results', () => {
    expect(
      choose(
        { ...defaults(), mode: 'auto' },
        'th',
        'auto',
        { ready: false, typhoon_ready: true },
        profile,
      ).model,
    ).toBe('typhoon');
    expect(
      choose(
        { ...defaults(), mode: 'speed' },
        'th',
        'auto',
        { ready: true, typhoon_ready: false },
        profile,
      ).model,
    ).toBe('whisper');
    expect(
      choose(
        { ...defaults(), mode: 'speed' },
        'auto',
        'auto',
        { ready: false, typhoon_ready: true },
        profile,
      ).model,
    ).toBe('whisper');
  });
});
