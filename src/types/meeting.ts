import type { TranscriptSegment } from './transcript';

export type MeetingPlatform = 'meet' | 'teams' | 'zoom';
export type MeetingRole = 'customer' | 'support' | 'unknown';
export interface Person { id: string; name: string; role: MeetingRole }
export interface SpeakerMark { time: number; person: string | null }
export interface MeetingLine extends TranscriptSegment {
  id: string;
  group: string | null;
  person: string | null;
  corrected?: boolean;
  speakerSource?: 'meet' | 'manual';
}
export interface MeetingNote {
  id: string;
  time: number;
  text: string;
  people: string[];
  done: boolean;
}
export interface Meeting {
  id: string;
  title: string;
  platform: MeetingPlatform;
  project: string | null;
  created: number;
  duration: number;
  people: Person[];
  marks: SpeakerMark[];
  lines: MeetingLine[];
  notes: MeetingNote[];
  imported?: boolean;
  previewEnd?: number;
}

export function speakerAt(time: number, marks: SpeakerMark[]): string | null {
  for (let index = marks.length - 1; index >= 0; index--) {
    if (marks[index].time <= time) return marks[index].person;
  }
  return null;
}

export function correctSpeaker(lines: MeetingLine[], id: string, person: string | null, all: boolean): MeetingLine[] {
  const group = lines.find(line => line.id === id)?.group;
  return lines.map(line =>
    line.id === id || (all && group && line.group === group && !line.corrected)
      ? { ...line, person, corrected: !(all && group), speakerSource: 'manual' }
      : line,
  );
}

function seconds(raw: string): number {
  return raw.replace(',', '.').split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

function decodeVttText(value: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', lrm: '\u200e', rlm: '\u200f' };
  return value.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, key: string) => entities[key]).trim();
}

export function parseMeetingVtt(input: string, offset: number): { people: Person[]; lines: MeetingLine[] } {
  const lines: MeetingLine[] = [];
  const people: Person[] = [];
  const names = new Map<string, string>();
  const blocks = input.trimStart().replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/);
  if (!/^WEBVTT(?:\s|$)/.test(blocks[0] ?? '') || !Number.isFinite(offset)) return { people, lines };

  for (const block of blocks.slice(1)) {
    if (/^(NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue;
    const rows = block.split('\n');
    const cue = rows.findIndex(row => row.includes('-->'));
    const timing = rows[cue]?.match(/^((?:\d{2,}:)?\d{2}:\d{2}[.,]\d{3})\s+-->\s+((?:\d{2,}:)?\d{2}:\d{2}[.,]\d{3})(?:\s|$)/);
    if (!timing) continue;
    const start = Math.max(0, seconds(timing[1]) + offset);
    const end = seconds(timing[2]) + offset;
    if (end <= start || !Number.isFinite(end)) continue;
    const content = rows.slice(cue + 1).join(' ').trim();
    const speaker = content.match(/^<v(?:\.[^\s>]*)?\s+([^>]+)>/i) ?? content.match(/^([^:<>]{1,80}):\s+/);
    const name = speaker ? decodeVttText(speaker[1]) : '';
    const text = decodeVttText(content.slice(speaker?.[0].length ?? 0));
    if (!text) continue;

    let person = names.get(name) ?? null;
    if (name && !person) {
      person = crypto.randomUUID();
      people.push({ id: person, name, role: 'unknown' });
      names.set(name, person);
    }
    lines.push({ id: crypto.randomUUID(), start, end, text, person, group: person });
  }
  return { people, lines: lines.sort((a, b) => a.start - b.start) };
}
