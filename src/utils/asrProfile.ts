import type { AsrOptions } from './asr';
import type { TranscriptionDevice } from '@/types/settings';
import type { TranscriptEngineStatus } from '@/types/transcript';

export type Mode = 'auto' | 'speed' | 'detail' | 'manual';
type Model = 'whisper' | 'typhoon';
export interface Trial {
  model: Model;
  device: 'gpu' | 'cpu';
  threads: 2 | 4;
  ok: boolean;
  ms: number;
  peak: number;
}
export interface Profile {
  cpu: string;
  cores: number;
  logical: number;
  ram: number;
  available: number;
  gpu: [string, number] | null;
  shared: boolean;
  sample_ms: number;
  created: number;
  trials: Trial[];
}
export function modeFor(o?: AsrOptions): Mode {
  return o?.model === 'auto' && (!o.mode || o.mode === 'manual')
    ? 'auto'
    : (o?.mode ?? 'manual');
}
type Choice = {
  model: Model;
  device: TranscriptionDevice;
  threads: 2 | 4 | null;
};
export function choose(
  o: AsrOptions | undefined,
  language: string,
  device: TranscriptionDevice,
  installed: Pick<TranscriptEngineStatus, 'ready' | 'typhoon_ready'> | null,
  profile: Profile | null,
): Choice {
  const mode = modeFor(o);
  if (mode === 'manual') {
    const edge = o?.model === 'typhoon';
    return {
      model: edge ? 'typhoon' : 'whisper',
      device: edge ? 'cpu' : device,
      threads: o?.threads ?? null,
    };
  }
  const thai = language === 'th';
  const edgeReady = thai && !!installed?.typhoon_ready;
  const rows = (profile?.trials ?? [])
    .filter(
      (r) =>
        r.ok &&
        r.ms > 0 &&
        (r.model === 'typhoon'
          ? edgeReady && r.device === 'cpu'
          : installed?.ready) &&
        (r.device === 'cpu' || device !== 'cpu'),
    )
    .sort((a, b) => a.ms - b.ms);
  const edge = rows.find((r) => r.model === 'typhoon');
  const whisper = rows.find((r) => r.model === 'whisper');
  // Prefer detail only if GPU inference is comfortably faster than playback
  // and the worker has spare memory. Speed always compares measured times.
  const gpu = rows.find((r) => r.model === 'whisper' && r.device === 'gpu');
  const fastGpu =
    gpu &&
    profile &&
    gpu.ms <= profile.sample_ms * 0.25 &&
    gpu.ms <= (whisper?.ms ?? Infinity) &&
    profile.available > gpu.peak + 512 * 1024 ** 2;
  const row =
    mode === 'speed'
      ? rows[0]
      : mode === 'detail'
        ? (whisper ?? edge)
        : fastGpu
          ? gpu
          : (edge ?? whisper);
  if (row)
    return { model: row.model, device: row.device, threads: row.threads };
  if (edgeReady && (mode !== 'detail' || !installed?.ready))
    return { model: 'typhoon', device: 'cpu', threads: 2 };
  return {
    model: 'whisper',
    device: device === 'cpu' || profile ? 'cpu' : 'auto',
    threads: 4,
  };
}
