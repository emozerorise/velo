import { tableCells } from "./summaryMarkdown";
import type { ChatSource } from "@/types/chat";

type ChatLeaf =
  | { type: "text"; text: string }
  | { type: "citation"; label: string; seconds: number };
export type ChatPart = ChatLeaf | { type: "strong"; parts: ChatLeaf[] };
export type ChatNode =
  | { type: "divider" }
  | { type: "table"; headers: string[]; rows: ChatPart[][][] }
  | { type: "paragraph"; parts: ChatPart[] }
  | { type: "heading"; level: number; parts: ChatPart[] }
  | { type: "list"; start?: number; items: ChatPart[][] }
  | { type: "code"; language: string; text: string };
export const utf8Length = (text: string): number =>
  new TextEncoder().encode(text).length;

function citations(
  text: string,
  sources: ChatSource[],
  showTimestamps: boolean,
): ChatLeaf[] {
  const parts: ChatLeaf[] = [];
  let previous = 0;
  const stamp =
    /\[((?:\d{1,4}:)?\d{1,2}:\d{2})(?:[ \t]*[-–—][ \t]*((?:\d{1,4}:)?\d{1,2}:\d{2}))?\]/g;
  if (!text.includes("[")) return text ? [{ type: "text", text }] : [];
  const validSources = sources.filter(
    ({ start, end }) =>
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      start >= 0 &&
      end >= start,
  );
  function parseTime(label: string) {
    const fields = label.split(":").map(Number);
    if (fields.slice(1).some((value) => value >= 60)) return NaN;
    return fields.reduce((sum, value) => sum * 60 + value, 0);
  }
  for (const match of text.matchAll(stamp)) {
    const seconds = parseTime(match[1]);
    // Seek the exact source start even if the displayed time is rounded down.
    const labelledStart = validSources.find(
      (source) => Math.floor(source.start) === seconds,
    );
    const contains = (time: number) =>
      validSources.some(
        (source) => time >= Math.floor(source.start) && time <= source.end,
      );
    if (!contains(seconds)) continue;
    if (match[2]) {
      const end = parseTime(match[2]);
      if (end < seconds || !contains(end)) continue;
    }
    const index = match.index!;
    if (index > previous)
      parts.push({ type: "text", text: text.slice(previous, index) });
    if (showTimestamps)
      parts.push({
        type: "citation",
        label: match[0].slice(1, -1),
        seconds: labelledStart?.start ?? seconds,
      });
    previous = index + match[0].length;
  }
  if (previous < text.length)
    parts.push({ type: "text", text: text.slice(previous) });
  return parts;
}

function inline(
  text: string,
  sources: ChatSource[],
  showTimestamps: boolean,
): ChatPart[] {
  const parts: ChatPart[] = [];
  let previous = 0;
  // Parse only supported structure, never model-generated HTML. Unclosed
  // markers stay visible while streaming; prompt/code fences bypass this.
  for (const match of text.matchAll(/\*\*(?=\S)([\s\S]*?\S)\*\*/g)) {
    const index = match.index!;
    if (index > previous)
      parts.push(
        ...citations(text.slice(previous, index), sources, showTimestamps),
      );
    parts.push({
      type: "strong",
      parts: citations(match[1], sources, showTimestamps),
    });
    previous = index + match[0].length;
  }
  if (previous < text.length)
    parts.push(...citations(text.slice(previous), sources, showTimestamps));
  return parts;
}

export function parseChatText(
  text: string,
  sources: ChatSource[],
  showTimestamps: boolean,
): ChatNode[] {
  const nodes: ChatNode[] = [];
  let code: { language: string; lines: string[] } | null = null;
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) {
      nodes.push({
        type: "paragraph",
        parts: inline(paragraph.join("\n"), sources, showTimestamps),
      });
      paragraph = [];
    }
  };
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (code) {
      if (/^\s*```\s*$/.test(line)) {
        nodes.push({
          type: "code",
          language: code.language,
          text: code.lines.join("\n"),
        });
        code = null;
      } else code.lines.push(line);
      continue;
    }
    const fence = /^\s*```([\w-]*)\s*$/.exec(line);
    if (fence) {
      flush();
      code = { language: fence[1], lines: [] };
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flush();
      nodes.push({ type: "divider" });
      continue;
    }
    if (line.includes("|") && lines[i + 1]?.includes("|")) {
      const headers = tableCells(line);
      const rules = tableCells(lines[i + 1]);
      if (
        headers.length > 1 &&
        rules.length === headers.length &&
        rules.every((rule) => /^:?-+:?$/.test(rule))
      ) {
        flush();
        i++;
        const rows: ChatPart[][][] = [];
        while (lines[i + 1]?.includes("|")) {
          const cells = tableCells(lines[i + 1]);
          if (cells.length !== headers.length) break;
          rows.push(cells.map((cell) => inline(cell, sources, showTimestamps)));
          i++;
        }
        const last = headers.length - 1;
        if (
          rows.length &&
          /^(หลักฐานอ้างอิง|อ้างอิง|เวลาอ้างอิง|sources?|references?|timestamps?)$/i.test(
            headers[last],
          ) &&
          rows.every((row) => row[last].length === 0)
        ) {
          headers.pop();
          for (const row of rows) row.pop();
        }
        nodes.push({ type: "table", headers, rows });
        continue;
      }
    }
    const heading = /^ {0,3}(#{1,6})[\t ]+(.+?)(?:[\t ]+#+)?[\t ]*$/.exec(line);
    if (heading) {
      flush();
      nodes.push({
        type: "heading",
        level: heading[1].length,
        parts: inline(heading[2], sources, showTimestamps),
      });
      continue;
    }
    const title = /^\s*\*\*(\d+(?:\.\d+)*\.?\s+.+?)\*\*\s*$/.exec(line);
    if (title) {
      flush();
      nodes.push({
        type: "heading",
        level: /^\d+\.\d/.test(title[1]) ? 3 : 2,
        parts: inline(title[1], sources, showTimestamps),
      });
      continue;
    }
    const bullet = /^\s*(?:[-*+]|(\d{1,9})\.)[ \t]+(.+)$/.exec(line);
    if (bullet) {
      flush();
      const last = nodes[nodes.length - 1];
      const item = inline(bullet[2], sources, showTimestamps);
      const start = bullet[1] === undefined ? undefined : Number(bullet[1]);
      if (
        last?.type === "list" &&
        (last.start === undefined
          ? start === undefined
          : start === last.start + last.items.length)
      ) {
        last.items.push(item);
      } else if (start !== undefined) {
        nodes.push({ type: "list", start, items: [item] });
      } else nodes.push({ type: "list", items: [item] });
    } else paragraph.push(line);
  }
  flush();
  if (code)
    nodes.push({
      type: "code",
      language: code.language,
      text: code.lines.join("\n"),
    });
  return nodes;
}

export function promptDraft(text: string): string | null {
  let open: { language: string; lines: string[] } | null = null;
  const drafts: string[] = [];
  for (const line of text.split("\n")) {
    if (open) {
      if (/^\s*```\s*$/.test(line)) {
        if (open.language === "prompt")
          drafts.push(open.lines.join("\n").trim());
        open = null;
      } else open.lines.push(line);
    } else {
      const fence = /^\s*```([\w-]*)\s*$/.exec(line);
      if (fence) open = { language: fence[1].toLowerCase(), lines: [] };
    }
  }
  return !open &&
    drafts.length === 1 &&
    drafts[0].length > 0 &&
    utf8Length(drafts[0]) <= 8192
    ? drafts[0]
    : null;
}
