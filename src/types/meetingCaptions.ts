import type { TranscriptSegment } from './transcript';

export interface MeetCue {
  id: string;
  speaker: string;
  text: string;
  start: number;
  end: number;
}

function speechKey(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

function similarity(a: string, b: string): number {
  if (b.length < 9) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) {
    const coverage = Math.min(a.length, b.length) / Math.max(a.length, b.length);
    return coverage >= 0.36 ? 0.82 + 0.15 * coverage : 0;
  }
  const grams = (s: string) => new Set(Array.from({ length: s.length - 2 }, (_, i) => s.slice(i, i + 3)));
  const left = grams(a);
  const right = grams(b);
  const shared = [...left].filter(gram => right.has(gram)).length;
  return (2 * shared) / (left.size + right.size);
}

export function meetSpeaker(line: TranscriptSegment, cues: MeetCue[]): string | null {
  const spoken = speechKey(line.text);
  if (spoken.length < 9) return null;
  const candidates = new Map<string, number>();
  for (const cue of cues) {
    // The caption clock is when text became visible. Compare wording as
    // well as time so delayed or overlapping captions cannot claim speech.
    if (cue.start > line.end + 9 || cue.end < line.start - 2) continue;
    const match = similarity(spoken, speechKey(cue.text));
    if (match < 0.64) continue;
    const distance = Math.max(0, cue.start - line.end, line.start - cue.end);
    const score = match - 0.01 * distance;
    candidates.set(cue.speaker, Math.max(score, candidates.get(cue.speaker) ?? 0));
  }
  const [best, next] = [...candidates].sort((a, b) => b[1] - a[1]);
  return best && (!next || best[1] - next[1] >= 0.09) ? best[0] : null;
}
