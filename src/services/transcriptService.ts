import type { TranscriptionDevice } from '@/types/settings';
import { invoke } from '@tauri-apps/api/core';
import type { Transcript, TranscriptEngineStatus } from '@/types/transcript';

export const transcriptService = {
  profile(force = false): Promise<import('@/utils/asrProfile').Profile> {
    return invoke('transcript_profile', { force });
  },
  stopProfile(): Promise<void> {
    return invoke('transcript_stop_profile');
  },
  async engineStatus(): Promise<TranscriptEngineStatus> {
    return invoke('transcript_engine_status');
  },

  async downloadModel(typhoon = false): Promise<void> {
    return invoke(
      'transcript_download_model',
      typhoon ? { typhoon } : undefined,
    );
  },

  async cancelDownload(): Promise<void> {
    return invoke('transcript_cancel_download');
  },

  /** Resolves with the number of bytes freed. */
  async removeModel(typhoon = false): Promise<number> {
    return invoke('transcript_remove_model', typhoon ? { typhoon } : undefined);
  },

  async get(path: string): Promise<Transcript | null> {
    return invoke('transcript_get', { path });
  },

  async generate(
    path: string,
    language: string,
    prompt: string,
    device: TranscriptionDevice = 'auto',
    options?: import('@/utils/asr').AsrOptions,
  ): Promise<void> {
    return invoke('transcript_generate', {
      path,
      language,
      prompt,
      device,
      ...(options ? { options } : {}),
    });
  },

  async cancel(): Promise<void> {
    return invoke('transcript_cancel');
  },

  async remove(path: string): Promise<void> {
    return invoke('transcript_delete', { path });
  },
};
