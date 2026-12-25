import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, getActivePinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen, type Event as TauriEvent } from "@tauri-apps/api/event";
import { chatService } from "@/services/chatService";
import { useChatStore } from "@/stores/chatStore";
import { usePlayerStore } from "@/stores/playerStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useTranscriptStore } from "@/stores/transcriptStore";
import { useSummaryStore } from "@/stores/summaryStore";
import { setLocale } from "@/composables/useI18n";
import { renderMeetingPdf, saveMeetingPdf } from "@/services/meetingPdf";
vi.mock("@/services/meetingPdf", () => ({
  renderMeetingPdf: vi.fn().mockResolvedValue(new Uint8Array([42])),
  saveMeetingPdf: vi.fn().mockResolvedValue("saved"),
}));
vi.mock("@/services/pdfPreview", () => ({
  openPdfPreview: async () => ({
    destroy: vi.fn(),
    promise: Promise.resolve({
      numPages: 2,
      getPage: async () => ({
        getViewport: () => ({ width: 100, height: 140 }),
        render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
      }),
    }),
  }),
}));
import InlineChat from "@/components/chat/InlineChat.vue";
import ChatComposer from "@/components/chat/ChatComposer.vue";
import ChatMessage from "@/components/chat/ChatMessage.vue";
import SummaryPromptEditor from "@/components/transcript/SummaryPromptEditor.vue";
import TranscriptPanel from "@/components/transcript/TranscriptPanel.vue";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { mountView, TestNode } from "./helpers/mountView";
import { mountComposable } from "./helpers/mountComposable";
import { useKeyboardShortcuts } from "@/composables/useKeyboardShortcuts";
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock("@/services/chatService", () => ({
  chatService: {
    status: vi.fn(),
    send: vi.fn(),
    cancel: vi.fn().mockResolvedValue(undefined),
  },
  newRequestId: () => "synthetic-request",
}));
let chatEvents: Map<string, (event: TauriEvent<unknown>) => void>;
describe("inline chat handlers", () => {
  it("keeps the reader navigation on the welcome page without article actions", async () => {
    usePlayerStore().mediaInfo = null;
    Object.assign(window, { innerWidth: 1080, innerHeight: 720 });
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    await nextTick();
    expect(view.find("reader-import")).toBeDefined();
    expect(view.find("workspace-welcome")).toBeDefined();
    expect(view.find("tool-summary").props["aria-pressed"]).toBe(true);
    view.find("tool-transcript").trigger("click");
    await nextTick();
    expect(view.find("tool-transcript").props["aria-pressed"]).toBe(true);
    view.find("tool-summary").trigger("click");
    await nextTick();
    expect(useWorkspaceStore().view).toBe("summary");
    expect(view.nodes().some(n => n.props["aria-haspopup"] === "dialog")).toBe(false);
    view.unmount();
  });

  it.each(["home-logo", "home-button"])("returns to file selection with %s", async control => {
    useSummaryStore().summary = {
      path: "/clip.wav", model: "test", language: "th", markdown: "## ภาพรวม\nสรุป",
      created_at: 1, source_segments: 1,
    };
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    await nextTick();
    const workspace = useWorkspaceStore();
    workspace.view = "transcript";
    workspace.playerOpen = true;
    await nextTick();
    view.find(control).trigger("click");
    await nextTick();
    expect(usePlayerStore().mediaInfo).toBeNull();
    expect(workspace.view).toBe("summary");
    expect(workspace.playerOpen).toBe(false);
    expect(view.find("welcome-open-file")).toBeDefined();
    view.unmount();
  });

  it("keeps the current summary and filename while collapsing the desktop library", async () => {
    Object.assign(window, { innerWidth: 1280, innerHeight: 840 });
    setLocale("th");
    useSummaryStore().summary = {
      path: "/clip.wav", model: "test", language: "th", markdown: "## ภาพรวม\nสรุป",
      created_at: 1, source_segments: 1,
    };
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    await nextTick();
    const button = (name: string) => view.nodes().find(
      n => n.tagName === "BUTTON" && n.props["aria-label"] === name);
    expect(button("ย่อคลังไฟล์")).toBeDefined();
    button("ย่อคลังไฟล์")!.trigger("click");
    await nextTick();
    expect(view.find("reader-library").style.display).toBe("none");
    button("เปิดคลังไฟล์")!.trigger("click");
    await nextTick();
    expect(view.find("reader-library").style.display).not.toBe("none");
    expect(view.find("reader-file").text).toBe("clip.wav");
    expect(useWorkspaceStore().view).toBe("summary");
    view.unmount();
  });

  it("keeps the summary toolbar compact and moves video access into More", async () => {
    setLocale("th");
    Object.assign(usePlayerStore().mediaInfo!, {video_codec: "h264", width: 1280, height: 720});
    useSummaryStore().summary = {
      path: "/clip.wav", model: "test", language: "th", markdown: "## ภาพรวม\nเนื้อหา",
      created_at: 1, source_segments: 1,
    };
    const workspace = useWorkspaceStore();
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    await nextTick();
    const listen = view.find("tool-player");
    expect(listen.props["aria-label"]).toBe("ตัวเล่น");
    expect(workspace.playerOpen).toBe(false);
    expect(workspace.playerBelow).toBe(true);
    const controls = listen.parent!.children;
    const actions = controls.slice(controls.indexOf(listen)).filter(n => n.tagName === "BUTTON");
    expect(actions.map(n => n.props["aria-label"])).toEqual([
      "ตัวเล่น", "ส่งออก PDF", "คัดลอกบทสรุป", "เพิ่มเติม",
    ]);
    listen.trigger("click");
    await nextTick();
    expect(listen.props["aria-label"]).toBe("ตัวเล่น");
    expect(listen.props.title).toBe("ซ่อนตัวเล่น");
    expect(workspace.playerOpen).toBe(true);
    const reader = view.find("summary-reader");
    reader.scrollTop = 250;
    actions.at(-1)!.trigger("click");
    await nextTick();
    await nextTick();
    expect(reader.scrollTop).toBe(250);
    expect(actions.at(-1)!.props["aria-expanded"]).toBe(true);
    view.find("reader-video").trigger("keydown", Object.assign(new Event("keydown"), { key: "Escape" }));
    await nextTick();
    expect(actions.at(-1)!.props["aria-expanded"]).toBe(false);
    expect(actions.at(-1)!.focusCount).toBe(1);
    actions.at(-1)!.trigger("click");
    await nextTick();
    view.find("reader-video").trigger("click");
    expect(workspace.mode).toBe("video");
    view.unmount();
  });

  it("reads cached key points as prose and surfaces explicit next steps without inventing decisions", async () => {
    const markdown = [
      "## ภาพรวม", "ทีมทบทวนคู่มือและรายงาน",
      "## ประเด็นสำคัญ", "- **คู่มือ:** ปรับข้อความให้ชัด", "- **รายงาน**: รองรับการพิมพ์",
      "- **สิ่งที่ต้องรอ:** รอผลตรวจ", "- **ขั้นตอนถัดไป**: ส่งคู่มือให้ทีม",
    ].join("\n");
    useSummaryStore().summary = {
      format: "key_points", path: "/clip.wav", model: "test", language: "th",
      markdown, created_at: 1, source_segments: 1,
    };
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    await nextTick();
    const kinds = view.nodes().map(n => n.props["data-kind"]).filter(Boolean);
    expect(kinds).toEqual(["overview", "topics", "questions", "actions"]);
    expect(view.nodes().find(n => n.props["data-kind"] === "topics")?.tagName).toBe("SECTION");
    const content = (n: TestNode): string => n.text + n.children.map(content).join("");
    expect(view.nodes().filter(n => n.tagName === "H4").map(content)).toEqual(["คู่มือ", "รายงาน"]);
    const paragraphs = view.nodes().filter(n => n.tagName === "P").map(content);
    expect(paragraphs).toEqual(expect.arrayContaining(["ปรับข้อความให้ชัด", "รองรับการพิมพ์"]));
    expect(view.nodes().filter(n => n.tagName === "TD").map(content)).toEqual(["ส่งคู่มือให้ทีม", "Unknown", "Unknown"]);
    expect(useSummaryStore().summary?.markdown).toBe(markdown);
    view.unmount();
  });

  it.each([true, false])("keeps screen, PDF and clipboard speaker settings independent (hide screen %s)", async hide => {
    Object.assign(window, { setTimeout: vi.fn() });
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    Object.assign(TestNode.prototype, { showModal() {}, scrollTo() {} });
    const general = useSettingsStore().settings.general;
    general.show_summary_timestamps = true;
    general.hide_summary_speakers = hide;
    general.hide_pdf_speakers = !hide;
    general.hide_copy_speakers = hide;
    useTranscriptStore().transcript = {
      path: "/clip.wav", model: "cached", language: "th", prompt: "", created_at: 2,
      speakers: { names: ["นุ่น", "พี่โน"], groups: [0, 1], revision: 3 },
      segments: [{ start: 48.92, end: 54, text: "คุณนุ่นเสนอ" }, { start: 55, end: 58, text: "พี่โนตอบ" }],
    };
    const markdown = "## สรุป\nคุณนุ่นเสนอ [00:48]\n## ขั้นตอนถัดไป\nพี่โนตอบ [00:55]";
    useSummaryStore().summary = {
      path: "/clip.wav", model: "test", language: "th", format: "custom",
      markdown, created_at: 5, source_segments: 2, source_created_at: 3,
    };
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    await nextTick();
    const click = (label: string) => view.nodes().find(n => n.props["aria-label"] === label)!.trigger("click");
    expect(view.nodes().some(n => n.props["data-testid"] === "speaker-names")).toBe(!hide);
    expect(view.nodes().some(n => n.props["aria-label"] === "Jump to 00:48")).toBe(true);
    expect(view.nodes().some(n => n.tagName === "TABLE")).toBe(true);
    expect(view.nodes().some(n => n.props["data-speaker-tone"] !== undefined)).toBe(!hide);
    click("Copy summary");
    expect(/นุ่น|พี่โน/.test(writeText.mock.calls[0][0])).toBe(!hide);
    general.hide_copy_speakers = !hide;
    await nextTick();
    click("Copy summary");
    expect(/นุ่น|พี่โน/.test(writeText.mock.calls[1][0])).toBe(hide);
    click("Export PDF");
    await nextTick();
    const dialog = view.nodes().find(n => n.tagName === "DIALOG")!;
    const descendants = (node: TestNode): TestNode[] => [node, ...node.children.flatMap(descendants)];
    const document = () => vi.mocked(renderMeetingPdf).mock.calls.at(-1)![0];
    const table = document().sections.flatMap(section => section.nodes).find(node => node.type === "table");
    expect(table?.headers).toHaveLength(3);
    expect(JSON.stringify(document().sections)).not.toContain('"type":"stamp"');
    expect(document().moments).toHaveLength(2);
    expect(/นุ่น|พี่โน/.test(JSON.stringify(document()))).toBe(hide);
    const switches = () => descendants(dialog).filter(n => n.props.role === "switch");
    expect(switches().map(n => n.props["aria-checked"])).toEqual([hide, false, true]);
    for (const button of switches()) {
      button.trigger("click");
      await vi.waitFor(() => expect(useSettingsStore().summaryOptionsSaving).toBe(false));
      await nextTick();
    }
    expect(switches().map(n => n.props["aria-checked"])).toEqual([!hide, true, false]);
    expect(JSON.stringify(document().sections)).toContain("00:55");
    expect(document().moments).toHaveLength(0);
    expect(/นุ่น|พี่โน/.test(JSON.stringify(document()))).toBe(!hide);
    const saveButton = () => descendants(dialog).find(n => n.tagName === "BUTTON" && n.props.class === "save");
    await vi.waitFor(() => expect(saveButton()?.props.disabled).toBe(false));
    click("Next page");
    await nextTick();
    expect(descendants(dialog).find(n => n.tagName === "CANVAS")?.props["aria-label"]).toBe("Page 2 of 2");
    await vi.waitFor(() => expect(saveButton()?.props.disabled).toBe(false));
    saveButton()!.trigger("click");
    expect(vi.mocked(saveMeetingPdf).mock.calls.at(-1)?.[1]).toBe(await vi.mocked(renderMeetingPdf).mock.results.at(-1)?.value);
    expect(general.show_summary_timestamps).toBe(true);
    expect(general.hide_summary_speakers).toBe(hide);
    expect(general.hide_copy_speakers).toBe(!hide);
    expect(useSummaryStore().summary?.markdown).toBe(markdown);
    view.unmount();
    Reflect.deleteProperty(TestNode.prototype, "scrollTo");
    Reflect.deleteProperty(TestNode.prototype, "showModal");
  });

  it("plays the exact validated start from a speaker heading without repeating the name", async () => {
    useSettingsStore().settings.general.show_summary_timestamps = true;
    useTranscriptStore().transcript = {
      path: "/clip.wav", model: "cached", language: "th", prompt: "", created_at: 2,
      speakers: { names: ["นุ่น"], groups: [0], revision: 3 },
      segments: [{ start: 48.92, end: 54, text: "เสนอให้แยก" }],
    };
    useSummaryStore().summary = {
      path: "/clip.wav", model: "test", language: "th", format: "custom",
      markdown: "## ประเด็น\nคุณนุ่นเสนอให้แยก [00:48] [00:50]", created_at: 5,
      source_segments: 1, source_created_at: 3,
    };
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    await nextTick();
    const header = view.nodes().find(n => n.props.class === "point-header");
    expect(header).toBeDefined();
    const button = view.nodes().find(n => n.props["aria-label"] === "Jump to 00:48" && n.parent?.parent === header);
    expect(button).toBeDefined();
    button!.trigger("click");
    expect(invoke).toHaveBeenCalledWith("player_seek_absolute", { seconds: 48.92 });
    expect(view.nodes().some(n => n.props["aria-label"] === "Jump to 00:50")).toBe(false);
    view.unmount();
  });

  it("keeps the speaker roster without repeating speaker credits when times are hidden", async () => {
    useSettingsStore().settings.general.show_summary_timestamps = false;
    useTranscriptStore().transcript = {
      path: "/clip.wav", model: "cached", language: "th", prompt: "", created_at: 2,
      speakers: {names: ["กานต์", "นิด"], groups: [0, 1], revision: 2001},
      segments: [{ start: 10, end: 14, text: "ตรวจสอบ" }, { start: 15, end: 19, text: "ตกลง" }],
    };
    useSummaryStore().summary = {
      path: "/clip.wav", model: "test", language: "th",
      markdown: "## ภาพรวม\nคุยเรื่องการตรวจสอบ [00:10]", created_at: 5,
      source_segments: 2, source_created_at: 2001,
    };
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    await nextTick();
    const names = () => view.nodes().map(n => n.text).filter(text => text.startsWith("Speakers in source"));
    expect(names()).toEqual([]);
    expect(view.find("speaker-name-0").text).toBe("กานต์");
    expect(view.find("speaker-name-1").text).toBe("นิด");
    expect(view.find("speaker-name-0").parent?.props["data-speaker-tone"]).toBe(0);
    expect(view.find("speaker-name-1").parent?.props["data-speaker-tone"]).toBe(1);
    useSummaryStore().summary!.source_created_at = 2;
    await nextTick();
    expect(names()).toEqual([]);
    view.unmount();
  });

  it("plays cited moments and attaches only the selected excerpt without sending the draft", async () => {
    Object.assign(window, {innerHeight:720});
    const player = usePlayerStore();
    player.duration = 60;
    player.currentTime = 10.4;
    const ask = "What was decided?";
    const chat = useChatStore();
    chat.setDraft(ask);
    useTranscriptStore().transcript = {
      path: "/clip.wav", model: "cached", language: "en", prompt: "", created_at: 0,
      segments: [{ start: 10.4, end: 16, text: "Ship on Friday" }],
    };
    useSummaryStore().summary = {
      path: "/clip.wav", model: "test", language: "en",
      markdown: "## Decisions\n- Confirm launch [00:10]", created_at: 1, source_segments: 1,
    };
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    await nextTick();
    const click = (label: string) => {
      const button = view.nodes().find(n => n.tagName === "BUTTON" && (n.props["aria-label"] === label || n.text === label));
      expect(button, label).toBeDefined();
      button!.trigger("click");
    };
    view.find("reader-forward").trigger("click");
    view.find("reader-back").trigger("click");
    expect(invoke).toHaveBeenCalledWith("player_seek", {seconds:10, exact:true});
    expect(invoke).toHaveBeenCalledWith("player_seek", {seconds:-10, exact:true});
    view.find("reader-speed").trigger("change", {target:{value:"1.5"}});
    expect(invoke).toHaveBeenCalledWith("player_set_speed", {speed:1.5});
    view.find("reader-menu").trigger("click");
    await nextTick();
    view.find("reader-move").trigger("click");
    expect(useWorkspaceStore().playerBelow).toBe(false);
    click("Jump to 00:10");
    expect(invoke).toHaveBeenCalledWith("player_seek_absolute", {seconds: 10.4});
    click("Ask about this");
    await nextTick();
    expect(chat.excerpt).toContain("Ship on Friday");
    expect(chat.draft).toBe(ask);
    expect(chatService.send).not.toHaveBeenCalled();
    view.find("tool-transcript").trigger("click");
    await nextTick();
    expect(chat.excerpt).toContain("00:10");
    view.find("chat-send").trigger("click");
    await nextTick();
    expect(useWorkspaceStore().view).toBe("summary");
    expect(useWorkspaceStore().chatInline).toBe(false);
    expect(chatService.send).toHaveBeenCalledWith("/clip.wav", expect.any(String),
      expect.stringContaining("Ship on Friday"), []);
    view.unmount();
  });

  it("opens cached summaries in place and respects closing chat after a failed regeneration", async () => {
    const summaries = useSummaryStore();
    const workspace = useWorkspaceStore();
    useTranscriptStore().isPanelOpen = true;
    useTranscriptStore().transcript = {
      path: "/clip.wav", model: "cached", language: "en", prompt: "", created_at: 0,
      segments: [{start: 0, end: 60, text: "Source"}],
    };
    summaries.summary = {
      path: "/clip.wav", model: "test", language: "en", markdown: "- [x] Review",
      created_at: 1, source_segments: 1,
    };
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    await nextTick();
    expect(workspace.chatVisible).toBe(true);
    expect(workspace.chatInline).toBe(true);
    workspace.closeTool("chat");
    summaries.stage = "checking_references";
    await nextTick();
    summaries.stage = null;
    await nextTick();
    expect(workspace.chatVisible).toBe(false);
    view.unmount();
  });

  it("shows chat after success without jumping past the summary or sending a draft", async () => {
    const scroll = vi.spyOn(TestNode.prototype, "scrollIntoView");
    const workspace = useWorkspaceStore();
    const summaries = useSummaryStore();
    useTranscriptStore().isPanelOpen = true;
    useTranscriptStore().transcript = {path: "/clip.wav", model: "cached", language: "en", prompt: "", created_at: 0, segments: [{start: 0, end: 60, text: "Source"}]};
    useChatStore().setDraft("Keep this");
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    summaries.stage = "checking_references";
    await nextTick();
    scroll.mockClear();
    summaries.summary = {path: "/clip.wav", model: "test", language: "en", markdown: "- [ ] Review", created_at: 1, source_segments: 1};
    summaries.stage = null;
    await nextTick();
    await nextTick();
    expect(workspace.chatVisible).toBe(true);
    expect(view.nodes().find(n => n.props.id === "workspace-chat")!.style.display).not.toBe("none");
    expect(scroll).not.toHaveBeenCalled();
    expect(useChatStore().draft).toBe("Keep this");
    expect(chatService.send).not.toHaveBeenCalled();
    workspace.toggleChat();
    await nextTick();
    await nextTick();
    expect(scroll).toHaveBeenCalled();
    workspace.closeTool("chat");
    expect(workspace.chatVisible).toBe(false);
    scroll.mockRestore();
    view.unmount();
  });

  it("folds old chat during regeneration and keeps its draft until explicitly reopened", async () => {
    useTranscriptStore().isPanelOpen = true;
    useTranscriptStore().transcript = {path: "/clip.wav", model: "cached", language: "en", prompt: "", created_at: 0, segments: [{start: 0, end: 60, text: "Source"}]};
    const workspace = useWorkspaceStore();
    workspace.chatOpen = true;
    const chat = useChatStore();
    chat.setDraft("Keep this unsent question");
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    const summaries = useSummaryStore();
    summaries.stage = "extracting_evidence";
    await nextTick();
    await nextTick();
    const chatSection = view.nodes().find(node => node.props.id === "workspace-chat")!;
    expect(chatSection.getClientRects()).toHaveLength(0);
    expect(view.find("summary-chat-toggle").props["aria-expanded"]).toBe(false);
    expect(chat.draft).toBe("Keep this unsent question");
    summaries.stage = null;
    await nextTick();
    expect(chatSection.getClientRects()).toHaveLength(0);
    view.find("summary-chat-toggle").trigger("click");
    await nextTick();
    expect(chatSection.style.display).not.toBe("none");
    expect(chat.draft).toBe("Keep this unsent question");
    expect(chatService.send).not.toHaveBeenCalled();
    view.unmount();
  });

  it("lets the chat rail reopen folded history during a summary run", async () => {
    useTranscriptStore().isPanelOpen = true;
    useTranscriptStore().transcript = {path: "/clip.wav", model: "cached", language: "en", prompt: "", created_at: 0, segments: [{start: 0, end: 60, text: "Source"}]};
    const workspace = useWorkspaceStore();
    workspace.chatOpen = true;
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    useSummaryStore().stage = "checking_evidence";
    await nextTick();
    expect(view.find("summary-chat-toggle").props["aria-expanded"]).toBe(false);
    workspace.chatOpen = false;
    await nextTick();
    workspace.chatOpen = true;
    await nextTick();
    expect(view.find("summary-chat-toggle").props["aria-expanded"]).toBe(true);
    expect(useChatStore().canSend).toBe(false);
    view.unmount();
  });

  it("Stop exposes Retry and retries the original turn without losing newer draft edits", async () => {
    const chat = useChatStore();
    await chat.prepare("/clip.wav");
    const view = mountView(InlineChat, { visible: true }, getActivePinia()!);
    chat.setDraft("Original question");
    await nextTick();
    view.find("chat-send").trigger("click");
    await nextTick();
    await nextTick();
    view.find("chat-stop").trigger("click");
    await nextTick();
    chat.setDraft("New unsent edits");
    await nextTick();
    view.find("chat-retry").trigger("click");
    await nextTick();
    await nextTick();
    expect(
      chat.messages.filter((message) => message.role === "user"),
    ).toHaveLength(1);
    expect(chatService.send).toHaveBeenLastCalledWith(
      "/clip.wav",
      expect.any(String),
      "Original question",
      [],
    );
    expect(chat.draft).toBe("New unsent edits");
    view.unmount();
  });
  beforeEach(async () => {
    setActivePinia(createPinia());
    setLocale("en");
    vi.clearAllMocks();
    vi.stubGlobal(
      "window",
      Object.assign(new EventTarget(), {
        innerWidth: 640,
        innerHeight: 400,
        devicePixelRatio: 2,
        matchMedia: () => new EventTarget(),
      }),
    );
    vi.stubGlobal("document", { activeElement: null });
    vi.stubGlobal("HTMLElement", TestNode);
    vi.stubGlobal("HTMLInputElement", class extends TestNode {});
    vi.stubGlobal("HTMLTextAreaElement", class extends TestNode {});
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    chatEvents = new Map();
    vi.mocked(listen).mockImplementation(async (name, handler) => {
      chatEvents.set(name, handler);
      return () => chatEvents.delete(name);
    });
    vi.mocked(chatService.status).mockResolvedValue({
      path: "/clip.wav",
      provider: "ollama",
      model: "synthetic",
      base_url: "http://localhost:11434",
      has_transcript: true,
      remote: false,
      configured: true,
      has_key: false,
    });
    vi.mocked(chatService.send).mockResolvedValue({
      path: "/clip.wav",
      request_id: "synthetic-request",
      sources: [],
      coverage: { transcript: "full", summary: "absent", omitted_pairs: 0 },
    });
    usePlayerStore().mediaInfo = {
      path: "/clip.wav",
      file_name: "clip.wav",
      duration: 60,
      audio_codec: "pcm",
      video_codec: null,
      width: 0,
      height: 0,
      fps: 0,
      hwdec_current: null,
    };
    await useChatStore().initListeners();
    await useChatStore().prepare("/clip.wav");
  });
  afterEach(() => {
    useChatStore().cleanupListeners();
    vi.unstubAllGlobals();
  });
  it.each(["en", "th"])(
    "starter_cannot_silently_replace_draft (%s)",
    async (locale) => {
      setLocale(locale);
      const chat = useChatStore();
      chat.setDraft("My current draft");
      const view = mountView(InlineChat, { visible: true }, getActivePinia()!);
      view.find("starter-actions").trigger("click");
      await nextTick();
      expect(chat.draft).toBe("My current draft");
      expect(chatService.send).not.toHaveBeenCalled();
      view.find("keep-draft").trigger("click");
      await nextTick();
      expect(chat.draft).toBe("My current draft");
      view.find("starter-prompt").trigger("click");
      await nextTick();
      view.find("replace-draft").trigger("click");
      await nextTick();
      expect(chat.draft).not.toBe("My current draft");
      expect(chatService.send).not.toHaveBeenCalled();
      view.unmount();
    },
  );
  it("IME and Shift+Enter never Send; ordinary Enter sends once", async () => {
    const chat = useChatStore();
    const view = mountView(InlineChat, { visible: true }, getActivePinia()!);
    const field = view.find("chat-draft");
    field.value = "ถามเกี่ยวกับเพลง";
    field.trigger("input", { target: field });
    await nextTick();
    expect(chat.draft).toBe("ถามเกี่ยวกับเพลง");
    field.trigger("compositionstart");
    field.trigger(
      "keydown",
      Object.assign(new Event("keydown", { cancelable: true }), {
        key: "Enter",
        shiftKey: false,
        isComposing: true,
      }),
    );
    field.trigger("compositionend");
    field.trigger(
      "keydown",
      Object.assign(new Event("keydown", { cancelable: true }), {
        key: "Enter",
        shiftKey: true,
      }),
    );
    expect(chatService.send).not.toHaveBeenCalled();
    field.trigger(
      "keydown",
      Object.assign(new Event("keydown", { cancelable: true }), {
        key: "Enter",
        shiftKey: false,
        isComposing: false,
      }),
    );
    await nextTick();
    expect(chatService.send).toHaveBeenCalledOnce();
    view.unmount();
  });
  it("disabled composer cannot Send by click or keyboard", () => {
    const send = vi.fn();
    const view = mountView(
      ChatComposer,
      {
        modelValue: "Question",
        disabled: true,
        sending: false,
        remoteHost: null,
        onSend: send,
      },
      getActivePinia()!,
    );
    view.find("chat-send").trigger("click");
    view.find("chat-draft").trigger(
      "keydown",
      Object.assign(new Event("keydown", { cancelable: true }), {
        key: "Enter",
      }),
    );
    expect(send).not.toHaveBeenCalled();
    view.unmount();
  });
  it("save_prompt_does_not_generate and initial draft does not change saved instructions before submit", async () => {
    const settings = useSettingsStore();
    settings.settings.summary.instructions = "Saved old prompt";
    const view = mountView(
      SummaryPromptEditor,
      { open: true, initialDraft: "Suggested draft" },
      getActivePinia()!,
    );
    const field = view.nodes().find((n) => n.tagName === "TEXTAREA")!;
    expect(field.value).toBe("Suggested draft");
    expect(settings.settings.summary.instructions).toBe("Saved old prompt");
    const form = view.nodes().find((n) => n.tagName === "FORM")!;
    form.trigger("submit");
    await nextTick();
    await Promise.resolve();
    await vi.waitFor(() =>
      expect(settings.settings.summary.instructions).toBe("Suggested draft"),
    );
    expect(vi.mocked(invoke).mock.calls.map(([name]) => name)).toEqual([
      "settings_save",
    ]);
    view.unmount();
  });
  it("late_prompt_draft_does_not_overwrite_an_open_editor", async () => {
    const view = mountView(
      SummaryPromptEditor,
      { open: true, initialDraft: "First suggestion" },
      getActivePinia()!,
    );
    const field = view.nodes().find((node) => node.tagName === "TEXTAREA")!;
    field.value = "User edits";
    field.trigger("input");
    await nextTick();
    view.updateProps({ initialDraft: "Late suggestion" });
    await nextTick();
    expect(field.value).toBe("User edits");
    view.unmount();
  });
  it("prompt action proposes a draft without saving or generating", () => {
    const review = vi.fn();
    const view = mountView(
      ChatMessage,
      {
        message: {
          id: "prompt",
          role: "assistant",
          status: "complete",
          text: "```prompt\nOnly agreed actions\n```",
        },
        onPrompt: review,
      },
      getActivePinia()!,
    );
    view.find("use-chat-prompt").trigger("click");
    expect(review).toHaveBeenCalledWith("Only agreed actions");
    expect(invoke).not.toHaveBeenCalled();
    view.unmount();
  });
  it("a chat citation seeks to the absolute source time instead of adding an offset", () => {
    useSettingsStore().settings.general.show_summary_timestamps = true;
    usePlayerStore().currentTime = 134;
    const view = mountView(
      ChatMessage,
      {
        message: {
          id: "citation",
          role: "assistant",
          status: "complete",
          text: "Check the source [00:37]",
          sources: [{ start: 37, end: 63 }],
        },
      },
      getActivePinia()!,
    );
    const citation = view
      .nodes()
      .find((node) => node.props["aria-label"] === "Jump to 00:37")!;
    citation.trigger("click");
    expect(invoke).toHaveBeenCalledWith("player_seek_absolute", {
      seconds: 37,
    });
    expect(invoke).not.toHaveBeenCalledWith("player_seek", expect.anything());
    view.unmount();
  });
  it("formatted headings and bold list citations keep seeking and the shared timestamp toggle", async () => {
    useSettingsStore().settings.general.show_summary_timestamps = true;
    const view = mountView(
      ChatMessage,
      {
        message: {
          id: "formatted-citations",
          role: "assistant",
          status: "complete",
          text: "## **ตรวจต้นฉบับ [00:37]**\n\n- **งาน [00:37]** และ [10:00]",
          sources: [{ start: 37.42, end: 63 }],
        },
      },
      getActivePinia()!,
    );
    const citations = view
      .nodes()
      .filter((node) => node.props["aria-label"] === "Jump to 00:37");
    expect(citations).toHaveLength(2);
    expect(
      view.nodes().filter((node) => node.tagName === "STRONG"),
    ).toHaveLength(2);
    expect(view.nodes().filter((node) => node.tagName === "H3")).toHaveLength(
      1,
    );
    citations[0].trigger("click");
    citations[1].trigger("click");
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenLastCalledWith("player_seek_absolute", {
      seconds: 37.42,
    });
    useSettingsStore().settings.general.show_summary_timestamps = false;
    await nextTick();
    expect(
      view.nodes().some((node) => node.props["aria-label"] === "Jump to 00:37"),
    ).toBe(false);
    expect(
      view.nodes().filter((node) => node.tagName === "STRONG"),
    ).toHaveLength(2);
    view.unmount();
  });
  it("stream updates do not move a reader away from older content", async () => {
    const scroll = Object.assign(new TestNode("DIV"), {
      scrollHeight: 1200,
      clientHeight: 300,
      scrollTop: 0,
    });
    const view = mountView(
      InlineChat,
      { visible: true, scrollElement: scroll },
      getActivePinia()!,
    );
    await nextTick();
    scroll.scrollTop = 100;
    scroll.dispatchEvent(new Event("scroll"));
    const field = view.find("chat-draft");
    field.value = "Question";
    field.trigger("input", { target: field });
    await nextTick();
    view.find("chat-send").trigger("click");
    await nextTick();
    await nextTick();
    expect(scroll.scrollTop).toBe(100);
    expect(view.find("chat-latest")).toBeDefined();
    view.find("chat-latest").trigger("click");
    expect(scroll.scrollTop).toBe(1200);
    view.unmount();
  });
  it("cached transcript without summary or speech model supports a non-meeting question", async () => {
    useSummaryStore().summary = null;
    useTranscriptStore().engine = {
      ready: false,
      model_path: null,
      model_name: "missing",
      model_bytes: 0,
      downloading: false,
      model_managed: false,
    };
    const view = mountView(InlineChat, { visible: true }, getActivePinia()!);
    const field = view.find("chat-draft");
    field.value = "เพลงนี้พูดถึงประเด็นอะไรบ้าง";
    field.trigger("input", { target: field });
    await nextTick();
    expect(view.find("chat-send").props.disabled).toBe(false);
    view.find("chat-send").trigger("click");
    await nextTick();
    expect(chatService.send).toHaveBeenCalledWith(
      "/clip.wav",
      "synthetic-request",
      "เพลงนี้พูดถึงประเด็นอะไรบ้าง",
      [],
    );
    expect(invoke).not.toHaveBeenCalled();
    view.unmount();
  });
  it.each(["en", "th"])(
    "critical privacy and input copy use readable contrast tokens (%s)",
    (locale) => {
      setLocale(locale);
      const view = mountView(InlineChat, { visible: true }, getActivePinia()!);
      const paragraphs = view.nodes().filter((node) => node.tagName === "P");
      const privacy = paragraphs.find((node) =>
        node.text.includes(
          locale === "th" ? "คำขอข้อความอยู่ในเครื่อง" : "Text requests stay",
        ),
      )!;
      const retention = paragraphs.find((node) =>
        node.text.includes(
          locale === "th"
            ? "บทสนทนาเก็บในหน่วยความจำ"
            : "This conversation is kept",
        ),
      )!;
      expect(privacy.props.class).toContain("text-fg/65");
      expect(retention.props.class).toContain("text-fg/60");
      expect(view.find("chat-draft").props.class).toContain(
        "placeholder:text-fg/60",
      );
      view.unmount();
    },
  );
  it("640x400 IME editing and compact tools retain a hidden streaming conversation", async () => {
    useTranscriptStore().transcript = {
      path: "/clip.wav",
      model: "cached",
      language: "th",
      prompt: "",
      created_at: 0,
      segments: [{ start: 0, end: 60, text: "เนื้อหาสมมติจากเพลง" }],
    };
    const chat = useChatStore();
    const workspace = useWorkspaceStore();
    const view = mountView(TranscriptPanel, {}, getActivePinia()!);
    view.find("tool-chat").trigger("click");
    await nextTick();
    const field = view.find("chat-draft");
    field.value = "เพลงนี้มีประเด็นอะไร";
    field.trigger("input", { target: field });
    await nextTick();
    field.trigger("compositionstart");
    field.trigger(
      "keydown",
      Object.assign(new Event("keydown", { cancelable: true }), {
        key: "Enter",
        isComposing: true,
      }),
    );
    expect(chatService.send).not.toHaveBeenCalled();
    field.trigger("compositionend");
    view.find("chat-send").trigger("click");
    await nextTick();
    field.value = "ร่างคำถามถัดไป";
    field.trigger("input", { target: field });
    await nextTick();
    view.find("tool-player").trigger("click");
    await nextTick();
    expect(workspace.compact).toBe(true);
    expect(workspace.chatVisible).toBe(false);
    const section = view
      .nodes()
      .find((node) => node.props.id === "workspace-chat")!;
    expect(section.style.display).toBe("none");
    chatEvents.get("velo://chat-delta")!({
      event: "velo://chat-delta",
      id: 0,
      payload: {
        path: "/clip.wav",
        request_id: "synthetic-request",
        sequence: 1,
        text: "คำตอบยังสตรีมอยู่",
      },
    });
    view.find("tool-chat").trigger("click");
    await nextTick();
    expect(section.style.display).not.toBe("none");
    expect(view.find("chat-draft")).toBe(field);
    expect(chat.draft).toBe("ร่างคำถามถัดไป");
    expect(chat.messages.at(-1)?.text).toBe("คำตอบยังสตรีมอยู่");
    expect(chat.isRunning).toBe(true);
    expect(chatService.cancel).not.toHaveBeenCalled();
    view.unmount();
  });
  it("composer exposes a visible focus ring and a solid contrast Send control", () => {
    const view = mountView(
      ChatComposer,
      {
        modelValue: "Question",
        disabled: false,
        sending: false,
        remoteHost: null,
      },
      getActivePinia()!,
    );
    expect(view.find("chat-draft").parent?.props.class).toContain(
      "focus-within:ring-2",
    );
    expect(view.find("chat-send").props.class).toContain("bg-fg");
    expect(view.find("chat-send").props.class).toContain("text-surface");
    view.unmount();
  });
  it("prompt dialog is named and owns header-button Space and Tab focus", async () => {
    const dispose = mountComposable(() =>
      useKeyboardShortcuts({ register: true }),
    );
    const view = mountView(
      SummaryPromptEditor,
      { open: true, initialDraft: "Review me" },
      getActivePinia()!,
    );
    const dialog = view.nodes().find((node) => node.props.role === "dialog");
    expect(dialog?.props["aria-modal"]).toBe("true");
    expect(dialog?.props["aria-label"]).toBe("Summary settings");
    const close = view
      .nodes()
      .find(
        (node) =>
          node.tagName === "BUTTON" && node.props["aria-label"] === "Close",
      )!;
    const event = Object.assign(new Event("keydown", { cancelable: true }), {
      key: " ",
      code: "Space",
    });
    close.trigger("keydown", event);
    if (!event.cancelBubble) window.dispatchEvent(event);
    expect(invoke).not.toHaveBeenCalled();
    const save = view
      .nodes()
      .find(
        (node) => node.tagName === "BUTTON" && node.props.type === "submit",
      )!;
    save.focus();
    const tab = Object.assign(new Event("keydown", { cancelable: true }), {
      key: "Tab",
      shiftKey: false,
    });
    save.trigger("keydown", tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(close.focusCount).toBeGreaterThan(0);
    view.unmount();
    dispose();
    await nextTick();
  });
});
