import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, getActivePinia, setActivePinia } from "pinia";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import SummaryTab from "@/components/transcript/SummaryTab.vue";
import SummaryLine from "@/components/transcript/SummaryLine.vue";
import SummarySectionBody from "@/components/transcript/SummarySectionBody.vue";
import { prose } from "@/utils/meetingReader";
import {
  summaryForCopy,
  groupSummarySections,
  parseInline,
  parseSummary,
} from "@/utils/summaryMarkdown";
import { useTranscriptStore } from "@/stores/transcriptStore";
import { usePlayerStore } from "@/stores/playerStore";
import { useSummaryStore } from "@/stores/summaryStore";
import { setLocale } from "@/composables/useI18n";
import { useSettingsStore } from "@/stores/settingsStore";

describe("summary reading sections", () => {
  it("removes citation separators without stripping punctuation from the article", () => {
    const md = "ทดสอบ 2–4 รอบ [00:07]–[00:21], [07:56] แล้วแก้ไข [00:30] — [00:45]\nA, B – C [01:02:03.5] - [01:02:10]";
    expect(summaryForCopy(md, false)).toBe("ทดสอบ 2–4 รอบ แล้วแก้ไข\nA, B – C");
    expect(summaryForCopy(md, true)).toBe(md);
    expect(summaryForCopy("เวลา \\[00:07] และวันที่ 1–3 [00:10], ต่อไป", false))
      .toBe("เวลา \\[00:07] และวันที่ 1–3, ต่อไป");
  });
  it("keeps both range targets clickable but leaves only prose in the article and timeline", () => {
    const sources = [7.2, 21.5, 25].map(start => ({ start, end: start + 1, text: "test" }));
    const parts = parseInline("ร่าง [00:07]–[00:21.5], [00:25] และฉบับจริง", sources);
    expect(parts.filter(p => p.type === "stamp").map(p => p.seconds)).toEqual([7.2, 21.5, 25]);
    expect(prose(parts)).toBe("ร่าง และฉบับจริง");
    expect(parseInline("เวลา [00:07]–[00:18]", sources)).toContainEqual({ type: "text", text: "–" });
  });
  it("reads and copies doubled task bullets as ordinary list items", () => {
    const md = "## Work\n  - - [ ] Review [00:10]\n- - ordinary text";
    expect(parseSummary(md)[1]).toMatchObject({
      depth: 1, task: { line: 1, checked: false },
      parts: [{ type: "text", text: "Review " }, { type: "stamp", label: "00:10" }],
    });
    expect(summaryForCopy(md, true)).toBe(md.replace("- - [ ]", "-"));
  });
  it("hides an empty reference column while preserving table content", () => {
    const table = "| Item | อ้างอิง |\n| --- | --- |\n| A | [00:10] |";
    expect(parseSummary(summaryForCopy(table, false))[0]).toMatchObject({
      type: "table", headers: ["Item"], rows: [[[{ type: "text", text: "A" }]]],
    });
    expect(parseSummary(table)[0]).toMatchObject({ headers: ["Item", "อ้างอิง"] });
  });
  it("keeps task text under its topic when copying", () => {
    const markdown = "## Topics discussed\nDetails\n## เตรียมระบบ OTP\n- [ ] First [00:10]\n- [x] Second [00:20]";
    const [, actions] = groupSummarySections(markdown);
    expect(actions.kind).toBe("actions");
    expect(actions.nodes[0]).toMatchObject({ task: { line: 3, checked: false } });
    expect(summaryForCopy(markdown, false)).toContain("- First\n- Second");
  });
  it("renders cited table cells and read-only tasks without treating text as HTML", async () => {
    const [section] = groupSummarySections(
      "## Work\n| Area | Result |\n| :--- | ---: |\n| A \\| B | **Ready** [00:10] |\n- [x] <script> [00:20]",
    );
    const html = await renderToString(createSSRApp(SummarySectionBody, {
      nodes: section.nodes, showTimestamps: true,
    }));
    expect(html).toContain("<table");
    expect(html).toContain("A | B");
    expect(html).toContain("00:10");
    expect(html).not.toContain('type="checkbox"');
    expect(html).toContain("summary-bullet");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("00:20");
  });
  it("shows one seek target and a disclosure for remaining times", async () => {
    const html = await renderToString(createSSRApp(SummaryLine, {
      parts: parseInline("Task [00:10] [00:10] [00:20] [00:30]"),
      showTimestamps: true,
    }));
    expect(html).toContain("00:10");
    expect(html).not.toContain("00:20");
    expect(html).not.toContain("00:30");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("+2");
  });
  it("keeps model subheadings and their cited tasks inside the parent section", async () => {
    const sections = groupSummarySections(
      "## Action items\n### Agreed tasks\n- Task [00:30]\n### Suggestions\n- Proposal [00:37]\n## Overview\nIntro",
    );
    expect(sections.map((s) => s.title)).toEqual(["Action items", "Overview"]);
    const tasks = sections[0];
    expect(tasks.nodes).toHaveLength(4);
    const html = await renderToString(
      createSSRApp(SummarySectionBody, { nodes: tasks.nodes }),
    );
    expect(html).toContain("<h4");
    expect(html).toContain("Agreed tasks");
    expect(html).toContain("Task");
    expect(html.indexOf("Task")).toBeLessThan(html.indexOf("Suggestions"));
    expect(html).not.toContain("Not specified");
  });
  it("treats headings matching JavaScript property names as ordinary model text", () => {
    expect(groupSummarySections("## constructor\nText")[0].kind).toBe("other");
  });
  it.each([
    [
      "Overview",
      "Topics discussed",
      "Decisions",
      "Action items",
      "Open questions",
    ],
    [
      "ภาพรวม",
      "ประเด็นที่คุยกัน",
      "สิ่งที่ตัดสินใจ",
      "งานที่ต้องทำ",
      "เรื่องที่ยังค้าง",
    ],
  ])(
    "preserves legacy headings and their original order (%s)",
    (...titles) => {
      const markdown = titles
        .map((title, i) => `## ${title}\n- Point ${i} [00:10]\n  - Detail ${i}`)
        .join("\n");
      const sections = groupSummarySections(markdown);
      expect(sections.map((section) => section.kind)).toEqual([
        "overview",
        "topics",
        "decisions",
        "actions",
        "questions",
      ]);
      expect(sections.flatMap((section) => section.nodes)).toHaveLength(10);
      expect(sections[2].nodes).toEqual(
        parseSummary("- Point 2 [00:10]\n  - Detail 2"),
      );
    },
  );

  it("keeps preambles, custom headings, duplicate headings and empty sections", () => {
    const sections = groupSummarySections(
      "Preamble\n## Custom\nText\n## Custom\n- Other\n## Decisions\n-",
    );
    expect(sections.map(({ title }) => title)).toEqual([
      null,
      "Custom",
      "Custom",
      "Decisions",
    ]);
    expect(sections.flatMap(({ nodes }) => nodes)).toEqual([
      ...parseSummary("Preamble"),
      ...parseSummary("Text"),
      ...parseSummary("- Other"),
    ]);
    expect(sections[3].nodes).toEqual([]);
    expect(groupSummarySections("")).toEqual([]);
  });
});

describe("summary reading presentation", () => {
  it("offers both workflows and identifies the remote destination before starting", async () => {
    setLocale("th");
    const store = useSummaryStore();
    store.summary = null;
    store.status = { provider: "openai", base_url: "https://example.org/v1", model: "test", configured: true, remote: true, has_key: true };
    const html = await renderToString(createSSRApp(SummaryTab).use(getActivePinia()!));
    for (const label of ["เตรียมสรุปไฟล์", "เลือกวิธีประมวลผลไฟล์นี้", "ถอดเสียงและสรุป", "เริ่มถอดเสียงและสรุป", "ถอดเสียงอย่างเดียว", "โมเดล", "example.org"]) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain("example.org/v1");
  });

  it("offers summarising the existing transcript without a second transcription", async () => {
    setLocale("en");
    const store = useSummaryStore();
    store.summary = null;
    store.status = { provider: "ollama", base_url: "http://localhost:11434", model: "test", configured: true, remote: false, has_key: false };
    useTranscriptStore().transcript = { path: "/sample.mp3", language: "en", model: "test", prompt: "", created_at: 0, segments: [{start: 0, end: 1, text: "Hello"}] };
    const html = await renderToString(createSSRApp(SummaryTab).use(getActivePinia()!));
    expect(html).toContain("Summarise transcript");
    expect(html).not.toContain("Transcribe only");
    expect(html).toContain("Stays on this machine.");
  });

  it.each([false, true])(
    "uses saved detail for its badge and initially expanded discussion, not next-run settings (%s)",
    async (detailed) => {
      setLocale("en");
      const store = useSummaryStore();
      store.summary = {
        ...store.summary!,
        meeting_detail: detailed ? "detailed" : "standard",
      };
      useSettingsStore().settings.summary.meeting_detail = detailed
        ? "standard"
        : "detailed";
      const html = await renderToString(
        createSSRApp(SummaryTab).use(getActivePinia()!),
      );
      expect(/<details\b[^>]*\bopen(?:\s|>|=)/.test(html)).toBe(detailed);
      expect(html.includes('data-testid="saved-summary-detail"')).toBe(
        detailed,
      );
      expect(html.indexOf("Context")).toBeLessThan(html.indexOf("Ship it"));
    },
  );
  it("explains intermediate grouping while a long summary is running", async () => {
    setLocale("th");
    const store = useSummaryStore();
    store.stage = "reducing";
    store.mapped = 1;
    store.mapTotal = 4;
    const html = await renderToString(
      createSSRApp(SummaryTab).use(getActivePinia()!),
    );
    expect(html).toContain("กำลังย่อโน้ตกลุ่มที่ 2/4");
    expect(store.progress).toBe(0.25);
  });
  it("explains missing references without exposing the rejected draft", async () => {
    setLocale("th");
    const store = useSummaryStore();
    store.error = "a factual block has no source citation: Hazard Mapping draft";
    const html = await renderToString(createSSRApp(SummaryTab).use(getActivePinia()!));
    expect(html).toContain("อ้างอิงบทถอดเสียงไม่ครบ");
    expect(html).not.toContain("Hazard Mapping draft");
    expect(html).not.toContain("a factual block");
    expect(html).toContain("Ship it");
  });
  it.each(["en", "th"])(
    "labels a failed regeneration as the previous saved summary (%s)",
    async (locale) => {
      setLocale(locale);
      const store = useSummaryStore();
      const original = store.summary!.markdown;
      store.error = "summary_output_limit";
      const html = await renderToString(
        createSSRApp(SummaryTab).use(getActivePinia()!),
      );
      expect(html).toContain(
        locale === "th"
          ? "สรุปใหม่ไม่สำเร็จ กำลังแสดงฉบับเดิม"
          : "Could not regenerate. Showing the previous summary.",
      );
      expect(html).toContain(locale === "th" ? "ขีดจำกัด" : "output limit");
      expect(html).not.toContain("summary_output_limit");
      expect(html).toContain("Ship it");
      expect(store.summary!.markdown).toBe(original);
    },
  );
  it("does not claim a previous summary exists on a first-run failure", async () => {
    setLocale("th");
    const store = useSummaryStore();
    store.summary = null;
    store.error = "summary_output_limit";
    const html = await renderToString(
      createSSRApp(SummaryTab).use(getActivePinia()!),
    );
    expect(html).toContain("ขีดจำกัด");
    expect(html).not.toContain("กำลังแสดงฉบับเดิม");
    expect(html).not.toContain("summary_output_limit");
  });
  it("localises an interrupted stream without presenting it as a new result", async () => {
    setLocale("th");
    useSummaryStore().error = "The provider stream ended before completion";
    const html = await renderToString(
      createSSRApp(SummaryTab).use(getActivePinia()!),
    );
    expect(html).toContain("การเชื่อมต่อสิ้นสุดก่อน AI ตอบครบ");
    expect(html).toContain("กำลังแสดงฉบับเดิม");
    expect(html).not.toContain("ended before completion");
  });
  it.each(["en", "th"])(
    "keeps a topics-only extractive summary visible on first render (%s)",
    async (locale) => {
      setLocale(locale);
      const store = useSummaryStore();
      store.summary = {
        ...store.summary!,
        format: "meeting",
        markdown:
          locale === "th"
            ? "## ประเด็นที่คุยกัน\n- “เมื่อตรวจเสร็จ อาจไม่แสดงใช่ไหม” [00:10]"
            : "## Topics discussed\n- “Only after completion, could it disappear?” [00:10]",
      };
      const original = store.summary.markdown;
      const html = await renderToString(
        createSSRApp(SummaryTab).use(getActivePinia()!),
      );
      expect(html).not.toContain("<details");
      expect(html).toContain(
        locale === "th" ? "เมื่อตรวจเสร็จ" : "Only after completion",
      );
      expect(store.summary.markdown).toBe(original);
      expect(store.isRunning).toBe(false);
    },
  );
  it("shows a validation failure alongside the unchanged previous summary", async () => {
    useSummaryStore().error =
      "Summary validation failed; previous summary unchanged";
    const html = await renderToString(
      createSSRApp(SummaryTab).use(getActivePinia()!),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Summary validation failed");
    expect(html).toContain("Ship it");
  });
  it("uses the saved summary format, not the next-run preference, without collapsing custom content", async () => {
    setLocale("en");
    useSummaryStore().summary = {
      ...useSummaryStore().summary!,
      format: "custom",
      markdown:
        "## My focus\nStart here\n## Topics discussed\nKeep visible\n## Overview\nLast",
    };
    useSettingsStore().settings.summary.format = "meeting";
    const html = await renderToString(
      createSSRApp(SummaryTab).use(getActivePinia()!),
    );
    expect(html).not.toContain("<details");
    expect(html.indexOf("Start here")).toBeLessThan(
      html.indexOf("Keep visible"),
    );
    expect(html.indexOf("Keep visible")).toBeLessThan(html.indexOf("Last"));
  });
  beforeEach(() => {
    setActivePinia(createPinia());
    usePlayerStore().mediaInfo = {
      path: "/sample.mp3",
      file_name: "sample.mp3",
      duration: 60,
      video_codec: null,
      audio_codec: "mp3",
      width: 0,
      height: 0,
      fps: 0,
      hwdec_current: null,
    };
    useSummaryStore().summary = {
      path: "/sample.mp3",
      model: "test-model",
      language: "en",
      created_at: 0,
      source_segments: 0,
      markdown:
        "## Overview\nA short overview.\n## Topics discussed\n- Context [00:10]\n## Decisions\n- Ship it [00:20]\n## Action items\n- **Owner**: follow up [00:30]",
    };
  });

  it("hides citation controls without changing the cached summary", async () => {
    const settings = useSettingsStore();
    settings.settings.general = {
      ...settings.settings.general,
      show_summary_timestamps: false,
    };
    const original = useSummaryStore().summary?.markdown;
    const html = await renderToString(
      createSSRApp(SummaryTab).use(getActivePinia()!),
    );
    expect(html).not.toContain("Jump to 00:20");
    expect(html).not.toContain("ข้ามไปที่ 00:20");
    expect(html).toContain("Ship it");
    expect(useSummaryStore().summary?.markdown).toBe(original);
  });

  it.each(["en", "th"])(
    "offers timestamp and prompt controls (%s)",
    async (locale) => {
      setLocale(locale);
      const html = await renderToString(
        createSSRApp(SummaryTab).use(getActivePinia()!),
      );
      expect(html).toContain(locale === "th" ? "แสดงเวลา" : "Show timestamps");
      expect(html).toContain(locale === "th" ? "ตั้งค่าการสรุป" : "Summary settings");
    },
  );

  it.each(["en", "th"])(
    "renders labelled controls and collapsible detail, with no request (%s)",
    async (locale) => {
      setLocale(locale);
      const store = useSummaryStore();
      const original = store.summary?.markdown;
      const html = await renderToString(
        createSSRApp(SummaryTab).use(getActivePinia()!),
      );
      expect(html).toContain("<details");
      expect(html).not.toContain("<details open");
      expect(html.indexOf("Context")).toBeLessThan(html.indexOf("Ship it"));
      expect(html).toContain(
        locale === "th" ? "ขยายพื้นที่อ่าน" : "Expand reading area",
      );
      expect(html).toContain(locale === "th" ? "คัดลอกบทสรุป" : "Copy summary");
      expect(html).toContain("test-model");
      expect(store.summary?.markdown).toBe(original);
      expect(store.isRunning).toBe(false);
    },
  );

  it("separates all citation buttons from the prose and keeps bold text and safe escaping", async () => {
    setLocale("en");
    const html = await renderToString(
      createSSRApp(SummaryLine, {
        showTimestamps: true,
        parts: parseInline(
          "Before [00:10] **owner** after [01:02:03] <script>bad()</script>",
        ),
      }),
    );
    expect(html).toContain('aria-label="Jump to 00:10"');
    expect(html).toContain("+1");
    expect(html.indexOf("after")).toBeLessThan(html.indexOf("<button"));
    expect(html).toContain("<strong");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
});
