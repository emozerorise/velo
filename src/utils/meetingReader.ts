import type { TranscriptSegment } from "@/types/transcript";
import type { InlinePart, SummarySection } from "./summaryMarkdown";

export type Moment = {
  start: number;
  title: string;
  text: string;
  heading?: string;
};
export function meetingTitle(filename: string) {
  const name = filename.replace(
    /\.(m4a|wav|mp[34]|mov|mkv|webm|ogg|aac|flac)$/i,
    "",
  );
  return (
    name
      .replace(/^(?:การบันทึกการประชุม\s+)?Meeting Title\s+/i, "")
      .replace(/-\d{8}_\d{6}(?:-Meeting Recording)?$/i, "")
      .replace(/\s+_\s+/g, " · ")
      .trim() || filename
  );
}

// Adjacent references to the same theme share a heading. Keep each excerpt
// and seek target independent, including a later return to the same topic.
export function timelineChapters(moments: Moment[]) {
  const chapters: { title: string; sources: Moment[] }[] = [];
  for (const moment of moments) {
    const last = chapters.at(-1);
    const first = last?.sources[0];
    if (
      first &&
      (moment.heading
        ? first.heading === moment.heading
        : !first.heading && first.title === moment.title)
    ) {
      last.sources.push(moment);
    } else {
      const title =
        moment.heading ??
        /^([^:：]{1,50})[:：]\s+/u.exec(moment.title)?.[1] ??
        moment.title;
      chapters.push({ title, sources: [moment] });
    }
  }
  return chapters;
}

function emphasizeTopic(parts: InlinePart[], sections: SummarySection[]) {
  if (parts.some((part) => part.type === "bold")) return parts;
  const labels = sections
    .flatMap((s) => s.nodes)
    .flatMap((n) => {
      if (n.type === "table" || n.type === "subheading") return [];
      const label = /^([^:：]{4,50})[:：]/u.exec(prose(n.parts))?.[1];
      return label ? [label] : [];
    });
  for (const [i, part] of parts.entries()) {
    if (part.type !== "text") continue;
    const label = labels.find((text) => part.text.includes(text));
    if (!label) continue;
    const at = part.text.indexOf(label);
    const highlighted: InlinePart[] = [
      { type: "text", text: part.text.slice(0, at) },
      { type: "bold", text: label },
      { type: "text", text: part.text.slice(at + label.length) },
    ];
    return [...parts.slice(0, i), ...highlighted, ...parts.slice(i + 1)];
  }
  return parts;
}

export function prose(parts: InlinePart[]) {
  return parts
    .map((p) => (p.type === "stamp" ? "" : p.text))
    .join("")
    .replace(/ +/g, " ")
    .trim();
}

type Row = SummarySection["nodes"][number];

// Only columnize explicitly labelled fields. Free-form names and deadlines
// stay in the author's wording, even when another row has an owner.
export function taskCells(node: Row): InlinePart[][] | null {
  if (node.type !== "bullet" || node.depth) return null;
  const fields = prose(node.parts).split(/\s*(?:\||;|·|—)\s*/u);
  if (fields.length !== 3) return null;
  const values: string[] = [];
  for (const field of fields) {
    const match =
      /^(งาน|task|ผู้รับผิดชอบ|owner|กำหนดส่ง|due(?: date)?)\s*[:：]\s*(.+)$/iu.exec(
        field,
      );
    if (!match) return null;
    const key = match[1].toLowerCase();
    const i = ["owner", "ผู้รับผิดชอบ"].includes(key)
      ? 0
      : ["task", "งาน"].includes(key)
        ? 1
        : 2;
    if (values[i]) return null;
    values[i] = match[2];
  }
  const cells: InlinePart[][] = values.map((text) => [{ type: "text", text }]);
  cells[1].push(...node.parts.filter((p) => p.type === "stamp"));
  return cells;
}

// A label and its colon can straddle bold spans. Keep the original inline
// markup and seek targets in the body, including citations before the label.
function labelledPoint(parts: InlinePart[]) {
  const line = parts.map((p) => (p.type === "stamp" ? "" : p.text)).join("");
  const match = /^([^:：]{1,60})[:：](?!\/\/)\s*(\S.*)$/u.exec(line);
  if (!match || /^[^:：]*\d[:：]\d/.test(line)) return null;
  const label = match[1].trim();
  if (!label) return null;

  let remaining = line.length - match[2].length;
  const body: InlinePart[] = [];
  for (const part of parts) {
    if (part.type === "stamp") body.push(part);
    else {
      const text = part.text.slice(remaining);
      remaining = Math.max(0, remaining - part.text.length);
      if (text) body.push({ ...part, text });
    }
  }
  return { label, body };
}

function outcomeKind(label: string) {
  if (
    /^(มติ|มติที่ประชุม|สิ่งที่ตัดสินใจ|decisions?|key decisions)$/i.test(label)
  )
    return "decisions";
  if (
    /^(สิ่งที่ต้องรอ|เรื่องที่ยังค้าง|open questions?|pending items?)$/i.test(
      label,
    )
  )
    return "questions";
  if (
    /^(ขั้นตอนถัดไป|งานที่ต้องทำ|งานที่ต้องดำเนินการ|next steps?|action items?)$/i.test(
      label,
    )
  )
    return "actions";
}

// Only promote outcomes from flat key-point lists. Never detach a parent
// from its nested evidence, or infer a decision from an ordinary topic.
function splitKeyPoints(section: SummarySection): SummarySection[] {
  const keyPoints = /^(ประเด็นสำคัญ|key points)$/i.test(section.title ?? "");
  if (!keyPoints && section.kind !== "topics") {
    const kind =
      section.kind === "other" ? outcomeKind(section.title ?? "") : undefined;
    return [kind ? { ...section, kind } : section];
  }
  const topics: SummarySection = { ...section, kind: "topics", nodes: [] };
  const promoted = new Map<string, SummarySection>();
  const flat =
    keyPoints &&
    section.nodes.every(
      (n) =>
        n.type === "paragraph" || (n.type === "bullet" && !n.depth && !n.task),
    );
  let withinTheme = false;
  for (const node of section.nodes) {
    if (node.type === "subheading") withinTheme = true;
    if (
      withinTheme ||
      (node.type !== "paragraph" &&
        !(node.type === "bullet" && !node.depth && !node.task))
    ) {
      topics.nodes.push(node);
      continue;
    }
    const point = labelledPoint(node.parts);
    if (!point) {
      topics.nodes.push(node);
      continue;
    }
    const { label, body: parts } = point;
    const kind = flat && outcomeKind(label);
    if (!kind) {
      topics.nodes.push(
        { type: "subheading", text: label, depth: 1 },
        { type: "paragraph", parts },
      );
      continue;
    }
    const block = promoted.get(label) ?? {
      kind,
      title: label,
      nodes: [] as Row[],
    };
    block.nodes.push({ ...node, parts });
    promoted.set(label, block);
  }
  return topics.nodes.length || !promoted.size
    ? [topics, ...promoted.values()]
    : [...promoted.values()];
}

export function articleSections(
  sections: SummarySection[],
  headers: string[],
): SummarySection[] {
  const blocks = sections.flatMap(splitKeyPoints);
  if (blocks.some((s) => s.kind === "topics")) {
    const order = {
      overview: 0,
      topics: 1,
      other: 2,
      decisions: 3,
      questions: 4,
      actions: 5,
    };
    const rank = (s: SummarySection) => (s.title === null ? -1 : order[s.kind]);
    blocks.sort((a, b) => rank(a) - rank(b));
  }
  return blocks.map((section) => {
    const nodes: Row[] = [];
    let tasks: Extract<Row, { type: "table" }> | undefined;
    let run = 0;
    for (const node of section.nodes) {
      const cells = section.kind === "actions" ? taskCells(node) : null;
      if (cells) {
        if (!tasks) {
          tasks = { type: "table", headers, rows: [] };
          nodes.push(tasks);
        }
        tasks.rows.push(cells);
        continue;
      }
      tasks = undefined;
      if (
        node.type === "table" ||
        node.type === "subheading" ||
        (node.type === "bullet" &&
          (node.depth || node.task || section.kind === "actions"))
      ) {
        nodes.push(node);
        run = 0;
        continue;
      }
      const previous = nodes.at(-1);
      const text = prose(node.parts);
      const prior = previous?.type === "paragraph" ? prose(previous.parts) : "";
      if (
        previous?.type === "paragraph" &&
        !(section.kind === "topics" && node.type === "paragraph") &&
        section.kind !== "actions" &&
        run < 3 &&
        prior.length + text.length < 360 &&
        /[.!?。ก-๛]$/u.test(prior)
      ) {
        previous.parts = [
          ...previous.parts,
          { type: "text", text: " " },
          ...node.parts,
        ];
        run++;
      } else {
        nodes.push({ type: "paragraph", parts: node.parts });
        run = 1;
      }
    }
    const lead = nodes[0];
    if (section.kind === "overview" && lead?.type === "paragraph")
      lead.parts = emphasizeTopic(lead.parts, sections);
    return { ...section, nodes };
  });
}

// Keep the parser's exact fractional seek targets. A guessed timestamp must
// never turn into a link or an attributed quote in a follow-up question.
export function meetingMoments(
  sections: SummarySection[],
  segments: TranscriptSegment[],
): Moment[] {
  const source = new Map(segments.map((s) => [s.start, s.text]));
  const moments = new Map<number, Moment>();
  function collect(parts: InlinePart[], title: string, heading?: string) {
    for (const part of parts) {
      if (part.type !== "stamp" || moments.has(part.seconds)) continue;
      const text = source.get(part.seconds);
      if (text)
        moments.set(part.seconds, {
          start: part.seconds,
          title: title || text,
          text,
          ...(heading && { heading }),
        });
    }
  }
  for (const section of sections) {
    let theme: string | undefined;
    for (const node of section.nodes) {
      if (node.type === "subheading") {
        theme = node.text;
      } else if (node.type === "table") {
        for (const row of node.rows)
          collect(row.flat(), row.map(prose).filter(Boolean).join(" · "));
      } else {
        const task = section.kind === "actions" ? taskCells(node) : null;
        let heading = theme;
        if (task) heading = task.slice(0, 2).map(prose).join(" · ");
        else if (section.kind === "overview" && section.nodes.length === 1)
          heading = section.title ?? undefined;
        collect(node.parts, prose(node.parts), heading);
      }
    }
  }
  return [...moments.values()].sort((a, b) => a.start - b.start);
}

// Activity is the fraction of each time bin covered by transcribed speech.
// This avoids decoding a second copy of a potentially hours-long recording.
export function activityBins(
  segments: TranscriptSegment[],
  duration: number,
  count: number,
  mode: "coverage" | "density" = "coverage",
): number[] {
  if (!Number.isFinite(duration) || duration <= 0 || count < 1) return [];
  const width = duration / count;
  const bins = Array<number>(count).fill(0);
  const characters = Array<number>(count).fill(0);
  let last = 0;
  for (const segment of [...segments].sort((a, b) => a.start - b.start)) {
    const start = Math.max(last, segment.start),
      end = segment.end;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
      continue;
    last = end;
    const rate = segment.text.trim().length / (end - segment.start);
    for (
      let i = Math.max(0, Math.floor(start / width));
      i < Math.min(count, Math.ceil(end / width));
      i++
    ) {
      const overlap = Math.max(
        0,
        Math.min(end, (i + 1) * width) - Math.max(start, i * width),
      );
      bins[i] = Math.min(1, bins[i] + overlap / width);
      characters[i] += overlap * rate;
    }
  }
  if (mode === "coverage") return bins;
  // Continuous speech can fill every bin. Scale by relative text density
  // within this recording so long pauses and changes of pace stay visible.
  const peak = Math.max(...characters);
  if (!peak) return bins;
  return bins.map(
    (coverage, i) => coverage * 0.2 + (characters[i] / peak) * 0.8,
  );
}

export function pdfName(title: string): string {
  const stem = title
    .replace(/\.(m4a|wav|mp[34]|mov|mkv|webm|ogg|aac|flac|pdf)$/i, "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .trim();
  return (
    "Velo-" + (Array.from(stem).slice(0, 72).join("") || "summary") + ".pdf"
  );
}
