import type { Transcript } from "@/types/transcript";

export interface VoiceReview {
  ai: boolean;
  flags: (
    "high" | "dominant" | "mixed" | "short" | "unknown" | "split" | "fallback"
  )[];
}
export function needsSpeakerReview(
  flag: VoiceReview["flags"][number] | undefined,
) {
  return flag !== "high" && flag !== "dominant";
}

export interface SpeakerDraft {
  id: string;
  segments: Transcript["segments"];
  groups: Speakers["groups"];
  review: VoiceReview;
}
export interface Speakers {
  review?: VoiceReview;
  groups: (number | null)[];
  names: string[];
  revision: number;
}

export function speakerNames(data?: Speakers) {
  if (!data) return [];
  const used = new Set(data.groups);
  return data.names.filter((name, i) => name && used.has(i));
}

export function attributedRows(
  source: Transcript | null,
  anonymous: (index: number) => string,
) {
  if (!source?.speakers) return source?.segments ?? [];
  const { groups, names } = source.speakers;
  return source.segments.map((row, i) => {
    const id = groups[i];
    if (id == null || id >= names.length) return row;
    return { ...row, text: (names[id] || anonymous(id + 1)) + ": " + row.text };
  });
}

export function sampleIndex(
  source: Transcript,
  groups: Speakers["groups"],
  id: number,
  flags?: VoiceReview["flags"],
) {
  let best = -1;
  let duration = 0;
  let clear = false;
  source.segments.forEach(({ start, end }, i) => {
    const high = flags?.[i] === "high";
    if (
      groups[i] === id &&
      end > start &&
      (high === clear ? end - start > duration : high)
    ) {
      clear = high;
      best = i;
      duration = end - start;
    }
  });
  return best;
}
