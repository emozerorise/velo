/** Turns the model's Markdown into nodes the panel renders as real elements.
 *
 *  Only the small subset the prompt asks for is understood -- headings,
 *  tables, tasks, bullets, bold, and timestamp citations. Rendering nodes instead of HTML
 *  keeps model output out of `v-html`, and the citations become the buttons
 *  that make a summary a way to navigate the recording. */

import type { TranscriptSegment } from '@/types/transcript';

export type InlinePart =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'stamp'; label: string; seconds: number };

export type SummaryNode =
  | { type: 'heading'; text: string; level: number }
  | { type: 'bullet'; parts: InlinePart[]; depth: number; task?: { line: number; checked: boolean } }
  | { type: 'table'; headers: string[]; rows: InlinePart[][][] }
  | { type: 'paragraph'; parts: InlinePart[] };

export type SummarySection = {
  title: string | null;
  kind: 'overview' | 'decisions' | 'actions' | 'topics' | 'questions' | 'other';
  nodes: ((
    | Exclude<SummaryNode, { type: 'heading' }>
    | { type: 'subheading'; text: string; depth: number }
  ) & { speaker?: string })[];
};

export function summaryForCopy(
  markdown: string,
  showTimestamps: boolean,
): string {
  // Read old checklist summaries as prose without rewriting saved files.
  markdown = markdown.split('\n').map(line => line.replace(taskMarker, '$1')).join('\n');
  if (showTimestamps) return markdown;
  let result = '';
  let last = 0;
  for (const match of markdown.matchAll(STAMP)) {
    const at = match.index;
    if (escapedAt(markdown, at)) continue;
    const between = markdown.slice(last, at);
    if (!last || !STAMP_SEPARATOR.test(between)) result += between.replace(/[ \t]+$/, '');
    last = at + match[0].length;
  }
  return result + markdown.slice(last);
}

function escapedAt(text: string, at: number): boolean {
  let slashes = 0;
  for (let i = at - 1; i >= 0 && text[i] === '\\'; i--) slashes++;
  return slashes % 2 === 1;
}

function literalText(text: string): string {
  return text.replace(/\\([\\[\]*_#\-+`>.])/g, '$1');
}

export function groupSummarySections(
  markdown: string,
  sources?: TranscriptSegment[],
): SummarySection[] {
  const kinds: Record<string, SummarySection['kind']> = {
    overview: 'overview',
    ภาพรวม: 'overview',
    decisions: 'decisions',
    สิ่งที่ตัดสินใจ: 'decisions',
    มติที่ประชุม: 'decisions',
    มติการประชุม: 'decisions',
    'key decisions': 'decisions',
    งานที่ต้องดำเนินการ: 'actions',
    'next steps': 'actions',
    'executive summary': 'overview',
    'action items': 'actions',
    งานที่ต้องทำ: 'actions',
    'topics discussed': 'topics',
    ประเด็นที่คุยกัน: 'topics',
    'open questions': 'questions',
    เรื่องที่ยังค้าง: 'questions',
  };
  const sections: SummarySection[] = [];
  let sectionLevel = 0;
  for (const node of parseSummary(markdown, sources)) {
    if (node.type === 'heading') {
      // Keep nested labels and tasks with the topic that introduces them.
      if (sectionLevel > 0 && node.level > sectionLevel) {
        sections[sections.length - 1].nodes.push({
          type: 'subheading',
          text: node.text,
          depth: node.level - sectionLevel,
        });
        continue;
      }
      sectionLevel = node.level;
      const heading = node.text.toLowerCase();
      sections.push({
        title: node.text,
        kind: Object.prototype.hasOwnProperty.call(kinds, heading)
          ? kinds[heading]
          : 'other',
        nodes: [],
      });
    } else {
      if (!sections.length)
        sections.push({ title: null, kind: 'other', nodes: [] });
      sections[sections.length - 1].nodes.push(node);
    }
  }
  // Preserve the author's order and legacy icons. New topic titles can
  // contain actionable work without a separate action-items heading.
  for (const section of sections) {
    if (section.nodes.some((node) => node.type === 'bullet' && node.task)) {
      section.kind = 'actions';
    }
  }
  return sections;
}

/** The renderer adds a fractional suffix when several rows share a second. */
const STAMP = /\[(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(\.\d+)?\]/g;
// Only a separator between two references belongs to the citation.
const STAMP_SEPARATOR = /^[ \t]*(?:[-–—,，][ \t]*)?$/u;
const BOLD = /\*\*(.+?)\*\*/g;

export function stampToSeconds(
  hours: string | undefined,
  minutes: string,
  seconds: string,
): number {
  return Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds);
}

function parseBold(text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  let last = 0;

  for (const match of text.matchAll(BOLD)) {
    const at = match.index ?? 0;
    if (escapedAt(text, at) || escapedAt(text, at + match[0].length - 2)) continue;
    if (at > last) parts.push({ type: 'text', text: literalText(text.slice(last, at)) });
    parts.push({ type: 'bold', text: literalText(match[1]) });
    last = at + match[0].length;
  }

  if (last < text.length) parts.push({ type: 'text', text: literalText(text.slice(last)) });
  return parts;
}

export function parseInline(
  line: string,
  sources?: TranscriptSegment[],
): InlinePart[] {
  const parts: InlinePart[] = [];
  let last = 0;

  for (const match of line.matchAll(STAMP)) {
    const at = match.index ?? 0;
    if (escapedAt(line, at)) continue;
    const between = line.slice(last, at);
    const seconds = stampToSeconds(match[1], match[2], match[3]);
    const fraction = match[4] ?? '';
    // Parse once to preserve the exact decimal emitted by Rust.
    const target = Number(`${seconds}${fraction}`);
    const canonical =
      seconds >= 3600
        ? `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
        : `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    const matches = sources?.filter(
      (segment) =>
        Number.isFinite(segment.start) &&
        Number.isFinite(segment.end) &&
        segment.start >= 0 &&
        segment.end >= segment.start &&
        (fraction ? segment.start === target : Math.floor(segment.start) === seconds),
    );
    const source = matches?.every(row => row.start === matches[0].start) ? matches[0] : undefined;
    // Never snap a legacy/invented label to the nearest segment or interval.
    // Undefined sources retain the standalone parser API; the reader always supplies a list.
    const valid = sources === undefined || (match[0] === `[${canonical}${fraction}]` && !!source);
    if (between && !(valid && parts.at(-1)?.type === 'stamp' && STAMP_SEPARATOR.test(between))) {
      parts.push(...parseBold(between));
    }
    if (valid) {
      parts.push({
        type: 'stamp',
        label: match[0].slice(1, -1),
        seconds: source?.start ?? target,
      });
    } else {
      parts.push({ type: 'text', text: match[0] });
    }
    last = at + match[0].length;
  }

  if (last < line.length) parts.push(...parseBold(line.slice(last)));
  return parts;
}

export function tableCells(line: string): string[] {
  return line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) =>
    cell.trim().replace(/\\\|/g, '|'),
  );
}

const taskMarker = /^(\s*(?:[-*+]|\d+\.)\s+)(?:[-*+]\s+)?\[([ xX])\]\s+/;

export function parseSummary(
  markdown: string,
  sources?: TranscriptSegment[],
): SummaryNode[] {
  const nodes: SummaryNode[] = [];

  const lines = markdown.split('\n');
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trimEnd();
    if (line.trim() === '') continue;

    if (line.includes('|') && lines[index + 1]?.includes('|')) {
      const headers = tableCells(line);
      const rules = tableCells(lines[index + 1]);
      if (headers.length > 1 && headers.length === rules.length && rules.every((rule) => /^:?-+:?$/.test(rule))) {
        const rows: InlinePart[][][] = [];
        index++;
        while (lines[index + 1]?.includes('|')) {
          const cells = tableCells(lines[index + 1]);
          if (cells.length !== headers.length) break;
          rows.push(cells.map((cell) => parseInline(cell, sources)));
          index++;
        }
        // Hiding timestamps can leave a dedicated source column completely empty.
        const last = headers.length - 1;
        if (/^(อ้างอิง|เวลาอ้างอิง|sources?|references?|timestamps?)$/i.test(headers[last])
          && rows.every((row) => row[last].length === 0)) {
          headers.pop();
          for (const row of rows) row.pop();
        }
        nodes.push({ type: 'table', headers, rows });
        continue;
      }
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line.trim());
    if (heading) {
      nodes.push({
        type: 'heading',
        text: heading[2].replace(/\*\*/g, '').trim(),
        level: heading[1].length,
      });
      continue;
    }

    // A lone "-" is how the prompt asks for an empty section.
    if (line.trim() === '-') continue;

    // Nested bullets keep their indentation, so sub-points stay sub-points.
    const bullet = /^(\s*)(?:[-*+]|\d+\.)\s+(.*)$/.exec(line);
    if (bullet) {
      const task = taskMarker.exec(line);
      const body = (task ? line.slice(task[0].length) : bullet[2]).trim();
      if (body === '') continue;
      nodes.push({
        type: 'bullet',
        ...(task && { task: { line: index, checked: task[2] !== ' ' } }),
        parts: parseInline(body, sources),
        depth: Math.min(Math.floor(bullet[1].length / 2), 2),
      });
      continue;
    }

    nodes.push({ type: 'paragraph', parts: parseInline(line.trim(), sources) });
  }

  return nodes;
}
