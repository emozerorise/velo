export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export interface Transcript {
  speakers?: import('@/utils/speakers').Speakers;
  run?: {
    elapsed_ms: number;
    execution: TranscriptExecution | null;
    mode: 'auto' | 'speed' | 'detail' | 'manual';
    requested_language: string;
    model_fallback: boolean;
  };
  path: string;
  language: string;
  model: string;
  /** The vocabulary prompt this run used. */
  prompt: string;
  created_at: number;
  segments: TranscriptSegment[];
}

export interface TranscriptExecution {
  device: 'gpu' | 'cpu';
  gpu_name?: string | null;
  fallback: 'no_gpu' | 'gpu_failed' | null;
}

export interface TranscriptDeviceEvent extends TranscriptExecution {
  path: string;
}

export type TranscriptStage = 'extracting' | 'transcribing' | 'naming';

export interface CloudSource {
  provider: string | null;
  partial: boolean;
}

export interface TranscriptProgress {
  cloud?: CloudSource | null;
  path: string;
  stage: TranscriptStage;
  /** 0..1, or -1 while the stage cannot report a fraction. */
  progress: number;
}

export interface TranscriptError {
  path: string;
  message: string;
}

export interface TranscriptEngineStatus {
  typhoon_ready?: boolean;
  typhoon_managed?: boolean;
  /** whisper is compiled in; only the model can be missing. */
  ready: boolean;
  model_path: string | null;
  model_name: string;
  model_bytes: number;
  downloading: boolean;
  /** True when the model is the app's own copy, and so is the app's to delete. */
  model_managed: boolean;
}

export interface ModelProgress {
  received: number;
  total: number;
}
