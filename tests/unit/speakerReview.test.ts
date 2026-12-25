import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { createPinia, getActivePinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { mountView, TestNode } from "./helpers/mountView";
import SpeakerReview from "@/components/transcript/SpeakerReview.vue";
import { useTranscriptStore } from "@/stores/transcriptStore";
import { usePlayerStore } from "@/stores/playerStore";
import { useSummaryStore } from "@/stores/summaryStore";
import { sampleIndex } from "@/utils/speakers";
import type { Transcript } from "@/types/transcript";
import type { MediaInfo } from "@/types/player";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
const path = "/meeting.wav";
const source: Transcript = {
  path,
  created_at: 10,
  language: "th",
  model: "whisper",
  prompt: "",
  segments: [
    { start: 0, end: 1, text: "หนึ่ง" },
    { start: 1, end: 4, text: "สอง" },
    { start: 4, end: 9, text: "สาม" },
  ],
};
const groups = [0, 1, 0];
beforeEach(() => {
  setActivePinia(createPinia());
  vi.stubGlobal("document", { activeElement: null });
  vi.stubGlobal("Document", class {});
  vi.stubGlobal("ShadowRoot", class {});
  vi.stubGlobal("HTMLElement", TestNode);
  vi.stubGlobal("HTMLInputElement", class extends TestNode {});
  vi.stubGlobal("window", new EventTarget());
  usePlayerStore().mediaInfo = { path } as MediaInfo;
  useTranscriptStore().transcript = source;
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "speaker_groups")
      return {
        id: "test",
        groups,
        segments: source.segments,
        review: { ai: true, flags: ["dominant", "mixed", "high"] },
      };
    if (command === "speaker_save")
      return {
        ...source,
        speakers: { groups, names: ["นิด", ""], revision: 10001 },
      };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
async function open() {
  const t = useTranscriptStore();
  t.reviewSpeakers(true);
  const view = mountView(
    SpeakerReview,
    { source: t.transcript, resume: true },
    getActivePinia()!,
  );
  await nextTick();
  await nextTick();
  return view;
}
it("saves one name for every matching segment before resuming the summary", async () => {
  const view = await open();
  expect(sampleIndex(source, groups, 0)).toBe(2);
  const input = view.find("voice-name-0");
  input.value = "นิด";
  input.trigger("input");
  view.find("speaker-save").trigger("click");
  await nextTick();
  await nextTick();
  expect(invoke).toHaveBeenCalledWith("speaker_save", {
    path,
    revision: 10,
    draftId: "test",
    groups,
    names: ["นิด", ""],
  });
  expect(invoke).toHaveBeenCalledWith("summary_generate", { path });
  const t = useTranscriptStore();
  expect(t.speakerRows[2].text).toBe("นิด: สาม");
  expect(t.transcript?.segments[2].text).toBe("สาม");
  expect(t.namedSpeakers).toEqual(["นิด"]);
  expect(t.speakerReview).toBeNull();
  const s = useSummaryStore();
  s.summary = {
    path,
    source_segments: 3,
    source_created_at: 10,
    markdown: "old",
  } as NonNullable<typeof s.summary>;
  expect(s.isStale).toBe(true);
  s.summary.source_created_at = 10001;
  expect(s.isStale).toBe(false);
  view.unmount();
});
it("skips without saving guessed identities", async () => {
  const view = await open();
  view.find("speaker-skip").trigger("click");
  expect(invoke).toHaveBeenCalledWith("summary_generate", { path });
  expect(vi.mocked(invoke).mock.calls.some(([c]) => c === "speaker_save")).toBe(
    false,
  );
  view.unmount();
});
it("does not send or overwrite anything after switching files", async () => {
  const view = await open();
  usePlayerStore().mediaInfo = { path: "/another.wav" } as MediaInfo;
  view.find("speaker-save").trigger("click");
  view.find("speaker-skip").trigger("click");
  expect(
    vi
      .mocked(invoke)
      .mock.calls.some(
        ([c]) => c === "summary_generate" || c === "speaker_save",
      ),
  ).toBe(false);
  view.unmount();
});
it("excludes dominant voices with brief interjections and updates the original turn index", async () => {
  const view = await open();
  expect(sampleIndex(source, groups, 0, ["high", "mixed", "mixed"])).toBe(0);
  const filter = view.find("review-only");
  Reflect.set(filter, "checked", true);
  filter.trigger("change");
  await nextTick();
  expect(view.nodes().filter((n) => n.tagName === "SELECT")).toHaveLength(1);
  const row = view.find("speaker-row-1");
  row.value = "0";
  row.trigger("change");
  view.find("speaker-save").trigger("click");
  await nextTick();
  expect(invoke).toHaveBeenCalledWith(
    "speaker_save",
    expect.objectContaining({ groups: [0, 0, 0] }),
  );
  view.unmount();
});
it("previews AI over existing groups without changing the saved names", async () => {
  const t = useTranscriptStore();
  t.transcript = {
    ...source,
    speakers: { groups, names: ["A", "B"], revision: 20 },
  };
  const view = await open();
  expect(invoke).not.toHaveBeenCalledWith("speaker_groups", expect.anything());
  view.find("speaker-upgrade").trigger("click");
  await nextTick();
  await nextTick();
  expect(invoke).toHaveBeenCalledWith("speaker_groups", { path, revision: 20 });
  expect(view.find("review-only")).toBeTruthy();
  expect(t.transcript?.speakers?.names).toEqual(["A", "B"]);
  view.unmount();
});

function configure(provider: string) {
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  const remote = provider !== "ollama";
  const status = {
    provider,
    model: "selected",
    configured: true,
    remote,
    base_url: remote ? "https://example.org" : "http://localhost:11434",
  };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "summary_status") return status;
    if (command === "speaker_names")
      return [{ group: 0, name: "นิด", evidence: [1], introduction: false }];
    return fallback(command, args);
  });
}
it("automatically checks the local summary model and waits for acceptance", async () => {
  configure("ollama");
  const view = await open();
  await vi.waitFor(() => expect(view.find("accept-name-0")).toBeTruthy());
  expect(invoke).toHaveBeenCalledWith("speaker_names", {
    request: expect.objectContaining({
      path,
      revision: 10,
      draftId: "test",
      provider: "ollama",
      model: "selected",
      allowRemote: false,
    }),
  });
  expect(view.find("voice-name-0").value).toBe("");
  view.find("accept-name-0").trigger("click");
  await nextTick();
  expect(view.find("voice-name-0").value).toBe("นิด");
  expect(invoke).not.toHaveBeenCalledWith("speaker_save", expect.anything());
  view.unmount();
});
it.each(["deepseek", "igenco"])(
  "waits for consent before using %s",
  async (provider) => {
    configure(provider);
    const view = await open();
    await vi.waitFor(() => expect(view.find("suggest-names")).toBeTruthy());
    expect(invoke).not.toHaveBeenCalledWith("speaker_names", expect.anything());
    view.find("suggest-names").trigger("click");
    expect(invoke).toHaveBeenCalledWith("speaker_names", {
      request: expect.objectContaining({
        provider,
        model: "selected",
        baseUrl: "https://example.org",
        allowRemote: true,
      }),
    });
    view.unmount();
  },
);
it("cancels pending name analysis before starting the summary on skip", async () => {
  configure("ollama");
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => {
    finish = resolve;
  });
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "speaker_names") await waiting;
    return fallback(command, args);
  });
  const view = await open();
  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("speaker_names", expect.anything()),
  );
  view.find("speaker-skip").trigger("click");
  expect(invoke).toHaveBeenCalledWith("speaker_names_cancel", {
    id: expect.any(String),
  });
  expect(invoke).not.toHaveBeenCalledWith("summary_generate", { path });
  finish();
  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("summary_generate", { path }),
  );
  view.unmount();
});
