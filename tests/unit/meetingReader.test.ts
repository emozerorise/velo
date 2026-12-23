import { describe, expect, it } from "vitest";
import { groupSummarySections } from "@/utils/summaryMarkdown";
import {
  timelineChapters,
  meetingTitle,
  activityBins,
  articleSections,
  meetingMoments,
  pdfName,
} from "@/utils/meetingReader";

const segments = [
  { start: 2.4, end: 3, text: "First" },
  { start: 7, end: 8, text: "Second" },
];
describe("meeting reader", () => {
  it("names action chapters after the assignee and task, keeping the original source", () => {
    const sections = groupSummarySections(
      "## งานที่ต้องทำ\n- ผู้รับผิดชอบ: ภัทร | งาน: ส่งรายงาน | กำหนดส่ง: 21 ธ.ค. [00:07]",
      segments,
    );
    expect(
      timelineChapters(meetingMoments(sections, segments))[0],
    ).toMatchObject({
      title: "ภัทร · ส่งรายงาน",
      sources: [{ start: 7, text: "Second" }],
    });
  });
  it("keeps only ordered, exact references across prose and tables", () => {
    const sections = groupSummarySections(
      "## Overview\nLater [00:07] [00:09]\n| Task | Source |\n|---|---|\n| Send | [00:02] [00:07] |",
      segments,
    );
    expect(meetingMoments(sections, segments)).toEqual([
      { start: 2.4, title: "Send", text: "First" },
      { start: 7, title: "Later [00:09]", text: "Second" },
    ]);
    expect(meetingMoments(sections, [])).toEqual([]);
    const ambiguous = [
      ...segments,
      { start: 2.1, end: 2.2, text: "Also first" },
    ];
    expect(
      meetingMoments(
        groupSummarySections("Review [00:02]", ambiguous),
        ambiguous,
      ),
    ).toEqual([]);
  });
  it("represents speech density with silent gaps and bounded overlap", () => {
    const bins = activityBins([...segments, ...segments], 10, 5);
    expect(bins[1]).toBeCloseTo(0.3);
    expect(bins.slice(2)).toEqual([0, 0.5, 0]);
    expect(activityBins([], 0, 20)).toEqual([]);
  });
  it("shows changes in speech density without filling silent intervals", () => {
    const speech = [
      { start: 0, end: 1, text: "Hi" },
      { start: 1, end: 2, text: "Longer reply" },
    ];
    const levels = activityBins(speech, 3, 3, "density");
    expect(levels[0]).toBeGreaterThan(0);
    expect(levels[0]).toBeLessThan(levels[1]);
    expect(levels.slice(1)).toEqual([1, 0]);
  });
  it("groups overview prose and preserves explicit assignments without guessing missing owners", () => {
    const original = groupSummarySections(
      "## Overview\n- First.\n- Second.\n## Action items\n- Task: Deploy | Due: Monday | Owner: Pim [00:07]\n- Call Pim",
      segments,
    );
    const [overview, actions] = articleSections(original, [
      "Owner",
      "Task",
      "Due",
    ]);
    expect(overview.nodes).toHaveLength(1);
    expect(original[0].nodes).toHaveLength(2);
    expect(actions.nodes[0]).toMatchObject({
      type: "table",
      rows: [
        [
          [{ text: "Pim" }],
          [{ text: "Deploy" }, { type: "stamp", seconds: 7 }],
          [{ text: "Monday" }],
        ],
      ],
    });
    expect(actions.nodes[1]).toMatchObject({
      type: "bullet",
      parts: [{ text: "Call Pim" }],
    });
  });
  it("restricts suggested filenames to a portable PDF basename", () => {
    expect(pdfName("Team: Plan?/Q1.mp3")).toBe("Velo-Team- Plan--Q1.pdf");
    expect(pdfName("")).toBe("Velo-summary.pdf");
  });
});

describe("article layout", () => {
  it("separates labelled key points into readable sections without losing references", () => {
    const sections = groupSummarySections(
      [
        "## Key points",
        "- **Budget:** No approval yet. [00:02]",
        "- **Timing**: Discuss on Tuesday. [00:07]",
        "- Decision pending: No change.",
        "- **Decision**: Keep the plan.",
        "- Next steps: Ask again.",
      ].join("\n"),
      segments,
    );
    const article = articleSections(sections, ["Owner", "Task", "Due"]);
    const details = article.find((s) => s.kind === "topics");
    expect(details?.nodes).toMatchObject([
      { type: "subheading", text: "Budget", depth: 1 },
      {
        type: "paragraph",
        parts: [{ text: "No approval yet. " }, { seconds: 2.4 }],
      },
      { type: "subheading", text: "Timing", depth: 1 },
      {
        type: "paragraph",
        parts: [{ text: "Discuss on Tuesday. " }, { seconds: 7 }],
      },
      { type: "subheading", text: "Decision pending", depth: 1 },
      { type: "paragraph", parts: [{ text: "No change." }] },
    ]);
    expect(meetingMoments(article, segments).map((m) => m.start)).toEqual([
      2.4, 7,
    ]);
    expect(article.find((s) => s.kind === "decisions")?.nodes).toEqual([
      { type: "paragraph", parts: [{ type: "text", text: "Keep the plan." }] },
    ]);
    expect(JSON.stringify(article.find((s) => s.kind === "actions"))).toContain(
      "Ask again.",
    );
  });
  it("places existing discussion after the overview and keeps explicit headings, bold and times", () => {
    const source = groupSummarySections(
      [
        "## ภาพรวม",
        "สรุปการประชุม",
        "## งานที่ต้องทำ",
        "- ส่งรายงาน",
        "## เรื่องที่ยังค้าง",
        "รออนุมัติ",
        "## มติที่ประชุม",
        "ทดสอบก่อน",
        "## ประเด็นที่คุยกัน",
        "- **การพิมพ์**：ให้ปรับ **ขนาดกระดาษ** [00:07]",
        "### นัดหมาย",
        "เริ่ม 10:30 น.",
        "ดู https://example.org",
      ].join("\n"),
      segments,
    );
    const article = articleSections(source, []);
    expect(article.map((s) => s.kind)).toEqual([
      "overview",
      "topics",
      "decisions",
      "questions",
      "actions",
    ]);
    expect(article[1].nodes).toMatchObject([
      { type: "subheading", text: "การพิมพ์" },
      {
        type: "paragraph",
        parts: [
          { text: "ให้ปรับ " },
          { type: "bold", text: "ขนาดกระดาษ" },
          { text: " " },
          { seconds: 7 },
        ],
      },
      { type: "subheading", text: "นัดหมาย" },
      { type: "paragraph" },
      { type: "paragraph" },
    ]);
    expect(JSON.stringify(article[1])).toContain("10:30");
    expect(JSON.stringify(article[1])).toContain("https://example.org");
    expect(source[1].kind).toBe("actions");
  });
  it("keeps authored themes and their cited paragraphs intact instead of expanding every label", () => {
    const source = groupSummarySections(
      [
        "## ประเด็นสำคัญ",
        "### การเปิดใช้งาน",
        "ทีมเสนอให้เริ่มกับกลุ่มเล็กก่อน [00:02]",
        "ข้อจำกัด: ทีมยังรอข้อมูลจริง [00:07]",
        "### การติดตามผล",
        "ทีมจะประชุมอีกครั้ง",
      ].join("\n"),
      segments,
    );
    const [article] = articleSections(source, []);
    expect(article.nodes).toEqual(source[0].nodes);
    const moments = meetingMoments(source, segments);
    expect(timelineChapters(moments)).toEqual([
      { title: "การเปิดใช้งาน", sources: moments },
    ]);
    expect(
      meetingMoments(source, segments).map((m) => [m.heading, m.start]),
    ).toEqual([
      ["การเปิดใช้งาน", 2.4],
      ["การเปิดใช้งาน", 7],
    ]);
  });
  it("keeps nested points attached to their parent and leaves structured tables intact", () => {
    const input = groupSummarySections(
      "## ประเด็นสำคัญ\n- **มติ:** รอผล\n  - ยกเว้นวันหยุด\n| A | B |\n|---|---|\n| a | b |",
    );
    expect(articleSections(input, [])[0].nodes.map((n) => n.type)).toEqual([
      "subheading",
      "paragraph",
      "bullet",
      "table",
    ]);
  });
});

it("groups neighboring citations of a single point but keeps every excerpt and later revisits", () => {
  const a = { start: 6, title: "คู่มือ: รอการตรวจสอบ", text: "first" };
  const b = { ...a, start: 12, text: "second" };
  const c = { start: 24, title: "Review at 10:30", text: "next" };
  const d = { ...a, start: 35 };
  expect(timelineChapters([a, b, c, d])).toEqual([
    { title: "คู่มือ", sources: [a, b] },
    { title: "Review at 10:30", sources: [c] },
    { title: "คู่มือ", sources: [d] },
  ]);
});

it("keeps word boundaries and original emphasis when promoting a label", () => {
  const input = groupSummarySections(
    "## Key points\n- **Next steps:** Review **the draft** with Sam.",
  );
  const [action] = articleSections(input, []);
  expect(action.nodes[0]).toMatchObject({
    parts: [
      { type: "text", text: "Review " },
      { type: "bold", text: "the draft" },
      { type: "text", text: " with Sam." },
    ],
  });
});

it("shows the useful title of a meeting recording without renaming arbitrary media", () => {
  expect(
    meetingTitle(
      "การบันทึกการประชุม Meeting Title RA Work Phase 2 _ Review-20261216_140106.mp4",
    ),
  ).toBe("RA Work Phase 2 · Review");
  expect(meetingTitle("Weekly-20261216_140106-Meeting Recording.mp4")).toBe(
    "Weekly",
  );
  expect(meetingTitle("Design v1.2")).toBe("Design v1.2");
});

it("emphasizes a topic verbatim in the opening paragraph without changing the saved text", () => {
  const original = groupSummarySections(
    "## ภาพรวม\nทีมปรับปรุงคู่มือการใช้งานในรอบนี้\n## ประเด็นสำคัญ\n- **คู่มือการใช้งาน:** ทบทวนอีกครั้ง",
  );
  expect(articleSections(original, [])[0].nodes[0]).toMatchObject({
    parts: [
      { text: "ทีมปรับปรุง" },
      { type: "bold", text: "คู่มือการใช้งาน" },
      { text: "ในรอบนี้" },
    ],
  });
  expect(original[0].nodes[0]).toMatchObject({
    parts: [{ text: "ทีมปรับปรุงคู่มือการใช้งานในรอบนี้" }],
  });
});
