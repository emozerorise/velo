import { prose, taskCells } from './meetingReader';
import { speakerMatcher } from './speakerHighlights';
import type { InlinePart, SummarySection } from './summaryMarkdown';

type Node = SummarySection['nodes'][number];
type Table = Extract<Node, { type: 'table' }>;
type Labels = { title: string; headers: string[]; unknown: string };

// A run of citations belongs to the preceding statement, even when times are hidden.
function statements(parts: InlinePart[]) {
  const groups: InlinePart[][] = [];
  let current: InlinePart[] = [];
  for (const part of parts) {
    if (part.type !== 'stamp' && current.at(-1)?.type === 'stamp' && prose(current)) {
      groups.push(current);
      current = [];
    }
    current.push(current.length === 0 && part.type !== 'stamp' ? { ...part, text: part.text.trimStart() } : part);
  }
  // Preserve uncited qualifications such as "not yet decided" with the preceding point.
  if (groups.length && !current.some(p => p.type === 'stamp')) groups.at(-1)!.push({ type: 'text', text: ' ' }, ...current);
  else if (current.length) groups.push(current);
  return groups;
}

// Lift a leading attribution only when it agrees with the cited audio.
function pointBody(parts: InlinePart[], speaker: string) {
  const first = parts[0];
  if (!first || first.type === 'stamp') return parts;
  const prefix = first.text.startsWith('คุณ' + speaker) ? 'คุณ' + speaker : speaker;
  if (!first.text.startsWith(prefix)) return parts;
  const rest = first.text.slice(prefix.length);
  if (!/^(?:[\s:：]|ตั้งข้อสังเกต|ระบุ|ยืนยัน|ยอมรับ|ทดสอบ|จะ|เสนอ|แจ้ง|บอก|อธิบาย|กล่าว|ถาม|ตอบ)/u.test(rest)) return parts;
  const text = rest.replace(/^[\s:：]+/u, '');
  return [{ ...first, text }, ...parts.slice(1)];
}

const actionTitle = /^(ขั้นตอนถัดไป|งานติดตาม|งานที่ต้องทำ|งานที่ต้องดำเนินการ|ใครทำอะไรต่อ|next steps?|action items?|follow[- ]?ups?)$/i;

export function readingSections(source: SummarySection[], names: string[], selected: string | null, labels: Labels, showTimes = false, byTime?: Map<number, string>, layout: 'reader' | 'pdf' = 'reader') {
  // Palette colours can repeat. Match identities independently of their colours.
  const match = speakerMatcher(names.map((name, tone) => ({ name, tone })));
  const mentions = (text: string) => !selected || match(text).some(p => p.tone !== undefined && names[p.tone] === selected);
  const body: SummarySection[] = [];
  const tasks: Node[] = [];
  const unknown: InlinePart[] = [{ type: 'text', text: labels.unknown }];
  let generated: Table | undefined;

  for (const section of source) {
    const nodes: Node[] = [];
    const explicit = actionTitle.test(section.title ?? '');
    const checklist = section.nodes.some(n => n.type === 'bullet' && n.task);
    const actions = explicit || (section.kind === 'actions' && !checklist);
    let pending: Extract<Node, { type: 'subheading' }>[] = [];
    let inSpeakerHeading = false;
    function add(node: Node, followUp: boolean) {
      (followUp ? tasks : nodes).push(...pending, node);
      pending = [];
      if (followUp) generated = undefined;
    }
    for (const node of section.nodes) {
      if (node.type === 'subheading') {
        pending = pending.filter(h => h.depth < node.depth);
        pending.push(node);
        inSpeakerHeading = mentions(node.text);
        continue;
      }
      const context = !!selected && (mentions(section.title ?? '') || inSpeakerHeading);
      if (node.type === 'table') {
        const rows = node.rows.filter(row => context || row.some(cell => mentions(prose(cell))));
        const headers = node.headers.map(h => h.replaceAll('**', '').trim());
        const assignments = headers.some(h => /^(task|งาน|รายการงาน|action item)$/i.test(h))
          && headers.some(h => /^(owner|assignee|ผู้รับผิดชอบ)$/i.test(h));
        if (!rows.length) continue;
        const hideSource = !showTimes && /^(อ้างอิง|เวลาอ้างอิง|sources?|references?|timestamps?)$/i.test(headers.at(-1) ?? '')
          && rows.every(row => !prose(row.at(-1) ?? []));
        add(hideSource
          ? { type: 'table', headers: node.headers.slice(0, -1), rows: rows.map(row => row.slice(0, -1)) }
          : { ...node, rows }, actions || assignments);
        continue;
      }
      const task = actions || (node.type === 'bullet' && !!node.task);
      const fields = task ? taskCells(node) : null;
      const split = (node.type === 'paragraph' && (task || layout === 'reader')) || (byTime && !task);
      const partsList = split ? statements(node.parts) : [node.parts];
      for (const parts of partsList) {
        const sources = parts.filter(p => p.type === 'stamp').map(p => byTime?.get(p.seconds));
        const speaker = sources.every(name => name === sources[0]) ? sources[0] : undefined;
        if (!context && !sources.includes(selected ?? '') && !mentions(prose(parts))) continue;
        if (!task) {
          const label = speaker && prose(parts).startsWith('คุณ' + speaker) ? 'คุณ' + speaker : speaker;
          add({ ...node, speaker: label, parts: speaker ? pointBody(parts, speaker) : parts }, false);
          continue;
        }
        if (!generated || pending.length) {
          const table: Table = { type: 'table', headers: labels.headers, rows: [] };
          add(table, true);
          generated = table;
        }
        // A mentioned speaker is not necessarily responsible for the work.
        generated.rows.push(fields ? [fields[1], fields[0], fields[2]] : [parts, unknown, unknown]);
      }
    }
    if (nodes.length || (!selected && !section.nodes.length)) body.push({ ...section, nodes });
  }
  if (tasks.length) body.push({ kind: 'actions', title: labels.title, nodes: tasks });
  return body;
}

// Split follow-ups while the citations still mark statement boundaries.
export function pdfSections(source: SummarySection[], labels: Labels, showTimes: boolean) {
  const sections = readingSections(source, [], null, labels, showTimes, undefined, 'pdf');
  if (showTimes) return sections;
  const withoutTimes = (parts: InlinePart[]) => parts.filter(p => p.type !== 'stamp');
  for (const section of sections) {
    for (const node of section.nodes) {
      if (node.type === 'table') node.rows = node.rows.map(row => row.map(withoutTimes));
      else if (node.type !== 'subheading') node.parts = withoutTimes(node.parts);
    }
  }
  return sections;
}

export function taskColumn(headers: string[]) {
  return headers.length === 3 ? headers.findIndex(h => /^(task|งาน)$/i.test(h.replaceAll('**', '').trim())) : -1;
}
