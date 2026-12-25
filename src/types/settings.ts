import type { FontFamily } from '@/utils/fonts';

export interface GeneralSettings {
  font_family: FontFamily;
  theme: 'dark' | 'light' | 'system';
  language: string;
  remember_playback_position: boolean;
  auto_play_next: boolean;
  show_summary_timestamps: boolean;
  hide_summary_speakers?: boolean;
  hide_pdf_speakers?: boolean;
  show_pdf_timestamps?: boolean;
  hide_pdf_timeline?: boolean;
  hide_copy_speakers?: boolean;
}

export interface VideoSettings {
  hardware_acceleration: boolean;
  default_aspect_ratio: string;
}

export interface AudioSettings {
  default_volume: number;
  preferred_language: string;
  volume_step: number;
  audio_delay_step: number;
}

export interface SubtitleSettings {
  preferred_language: string;
  auto_load_external: boolean;
  font_size: number;
  subtitle_delay_step: number;
}

export type TranscriptionDevice = 'auto' | 'gpu' | 'cpu';

export interface TranscriptSettings {
  asr?: import('@/utils/asr').AsrOptions;
  device: TranscriptionDevice;
  language: string;
  /** Domain vocabulary fed to whisper as its initial prompt. */
  prompt: string;
}

export type SummaryFormat = 'meeting' | 'key_points' | 'custom';
export type MeetingDetail = 'standard' | 'detailed';

export interface SummarySettings {
  format: SummaryFormat;
  meeting_detail: MeetingDetail;
  /** 'ollama' | 'openai' | 'deepseek' | 'custom' | 'igenco' — explicit transport, never inferred from the URL. */
  provider: string;
  base_url: string;
  model: string;
  /** 'th' | 'en' | 'auto' — the summary's language, not the app's. */
  language: string;
  instructions: string;
  /** Drives chunk sizing, and is sent as num_ctx on the Ollama transport. */
  context_tokens: number;
}

export interface AppSettings {
  version: number;
  general: GeneralSettings;
  video: VideoSettings;
  audio: AudioSettings;
  subtitle: SubtitleSettings;
  transcript: TranscriptSettings;
  summary: SummarySettings;
  updates: UpdateSettings;
}

export interface UpdateSettings {
  auto_check: boolean;
  /** Milliseconds since the Unix epoch; shared across app launches. */
  last_checked_at: number;
  skipped_version: string;
}
