<template>
  <SpeakerReview
    v-if="store.speakerReview && store.transcript && store.speakerReview.path === source && store.transcript.path === source"
    :key="source"
    :source="store.transcript"
    :resume="store.speakerReview.resume"
  />
  <section
    v-show="store.isPanelOpen"
    class="workspace fixed inset-y-0 right-0 z-40 flex pointer-events-auto text-fg"
    :class="[
      reading ? 'inset-x-0' : 'w-[26rem] max-w-[50vw] border-l border-fg/10 shadow-2xl',
      { 'meeting-reader': reading, 'library-collapsed': libraryCollapsed && reading },
    ]"
    :aria-label="t('workspace.summaryTitle')"
    @keydown.space.stop
  >
    <template v-if="reading">
      <button
        v-if="sidebarOpen"
        class="absolute inset-0 z-[4] bg-black/50 sidebar-backdrop"
        :aria-label="t('workspace.closePlaylist')"
        @click="sidebarOpen = false"
      />
      <ReadingSidebar
        v-show="workspace.narrow || !libraryCollapsed"
        data-testid="reader-library"
        reader
        :home="!hasSource && workspace.view === 'summary'"
        :open="sidebarOpen"
        @collapse="collapseLibrary"
        @home="goHome"
        @live="meeting.open()"
        @close="sidebarOpen = false"
      />
    </template>
    <div class="workspace-content isolate overflow-hidden flex-1 min-w-0 min-h-0 flex flex-col">
      <header v-if="reading" class="meeting-bar workspace-header" data-tauri-drag-region>
        <button
          ref="sidebarToggle"
          class="icon sidebar-toggle"
          :aria-label="t('reader.library')"
          :aria-expanded="workspace.narrow ? sidebarOpen : !libraryCollapsed"
          @click="toggleSidebar"
        >
          <PanelLeft />
        </button>
        <WorkspaceRail v-if="!readerMode" ref="rail" horizontal @welcome-chat="focusWelcome" />
        <template v-else>
          <nav class="views" :aria-label="t('reader.views')">
            <button
              :aria-pressed="workspace.view === 'summary' && !conversation"
              @click="selectView('summary')"
            >
              <FileText />{{ t('reader.summary') }}
            </button>
            <button
              data-testid="tool-transcript"
              :aria-pressed="workspace.view === 'transcript'"
              @click="selectView('transcript')"
            >
              <AudioLines />{{ t('transcript.title') }}
            </button>
            <button
              v-if="!store.captionSource"
              data-testid="tool-chat"
              :aria-pressed="conversation"
              @click="selectView('chat')"
            >
              <MessageCircle />{{ t('reader.chat') }}
            </button>
          </nav>
          <span class="flex-1" data-tauri-drag-region />
          <button
            v-if="!store.captionSource"
            ref="playerToggle"
            class="listen"
            data-testid="tool-player"
            :aria-pressed="workspace.playerOpen"
            aria-controls="workspace-player"
            :title="t(workspace.playerOpen ? 'reader.hide' : 'workspace.playerTitle')"
            :aria-label="t('workspace.playerTitle')"
            @click="workspace.togglePlayer"
          >
            <Headphones /><span>{{ t('workspace.playerTitle') }}</span>
          </button>
          <button class="pdf" aria-haspopup="dialog" :aria-label="t('reader.export')" @click="pdfOpen = true">
            <Download /><span>{{ t('reader.export') }}</span>
          </button>
          <button
            class="icon copy"
            :aria-label="t('summary.copy')"
            :title="t('summary.copy')"
            @click="summaryTab?.copySummary()"
          >
            <Check v-if="summaryTab?.copied" /><Copy v-else />
          </button>
          <button
            ref="moreToggle"
            class="icon"
            :aria-expanded="tools"
            :aria-label="t('reader.more')"
            :title="t('reader.more')"
            @click="
              selectView('summary');
              tools = !tools;
            "
          >
            <Ellipsis />
          </button>
        </template>
      </header>
      <header
        v-else
        class="flex items-center gap-2 px-4 py-3 border-b border-fg/10 shrink-0 bg-surface"
      >
        <FileText class="w-4 h-4 text-accent" aria-hidden="true" />
        <span class="text-sm font-medium text-fg/90">{{
          t(workspace.view === 'summary' ? 'workspace.summaryTitle' : 'transcript.title')
        }}</span>
        <button
          class="ml-auto p-1.5 rounded-lg text-fg/60 hover:text-fg"
          :aria-label="t('workspace.fullReading')"
          @click="store.showReading()"
        >
          <Maximize2 class="w-4 h-4" />
        </button>
        <button
          class="p-1.5 rounded-lg text-fg/60 hover:text-fg"
          :aria-label="t('summary.closePanel')"
          @click="store.isPanelOpen = false"
        >
          <X class="w-4 h-4" />
        </button>
      </header>
      <MeetingHeading
        v-if="reading && hasSource && !headingInArticle"
        v-bind="heading"
        :date="readerMode ? dateLabel : ''"
      />
      <TranscriptionDeviceStatus
        v-if="!store.isRunning && !summaries.chained && (workspace.view === 'transcript' || (!readerMode && !summaryTab?.reselecting && (summaries.hasSummary || !!store.captionSource)))"
        :class="{ 'transcript-meta': reading && workspace.view === 'transcript' }"
      />
      <PlayerShelf
        v-if="!store.captionSource"
        :video-element="videoElement"
        :meeting="readerMode"
        :segments="screenSegments"
        :moments="moments"
        :class="{ 'order-last': !readerMode }"
        @ask="ask"
        @close="readerMode ? playerToggle?.focus() : focusTool('player')"
      />
      <MeetingPdf
        v-if="pdfOpen && readerMode && summaries.summary"
        :title="pdfHidden ? mask(currentTitle) : currentTitle"
        :date="dateLabel"
        :duration="store.captionSource ? '' : formatTime(player.duration)"
        :sections="article"
        :moments="pdfMoments"
        :warning="warning"
        :speakers="!pdfHidden && !summaries.isStale && store.namedSpeakers.length ? t('speakers.roster') + ' · ' + store.namedSpeakers.join(', ') : ''"
        @close="pdfOpen = false"
      />
      <!-- Visibility changes must not discard reader search, scroll or drafts. -->
      <div
        v-show="workspace.view === 'transcript'"
        id="workspace-transcript"
        class="workspace-reader flex-1 min-h-0 flex flex-col bg-surface"
        @keydown.esc.stop="closeTool('transcript', $event)"
      >
        <TranscriptTab
          ref="transcriptTab"
          :reading="reading"
          :visible="workspace.view === 'transcript' && store.isPanelOpen"
        />
      </div>
      <div
        v-show="workspace.view === 'summary' && !conversation"
        id="workspace-summary"
        class="workspace-reader flex-1 min-h-0 flex flex-col bg-surface"
      >
        <WorkspaceWelcome v-if="!hasSource" ref="welcome" />
        <p v-if="!hasSource" class="sr-only" aria-live="polite">
          {{ welcomeAnnouncement }}
        </p>
        <div v-show="hasSource" class="flex-1 min-h-0 flex flex-col">
          <SummaryTab
            ref="summaryTab"
            :tools="tools"
            :moments="readerMode ? moments : undefined"
            :article="readerMode ? readingArticle : undefined"
            :expanded="reading"
            :reading="reading"
            @close-tools="closeTools"
            @seek="seek"
            @ask="ask"
            @follow="follow"
            @toggle-reading="reading ? store.showVideo() : store.showReading()"
            @goto-transcript="workspace.view = 'transcript'"
          >
            <template #heading>
              <MeetingHeading v-if="headingInArticle" v-bind="heading" compact />
            </template>
            <template #default="{ scrollElement }">
              <div
                v-if="!docked && !summaryTab?.reselecting && workspace.chatVisible && historyContext"
                class="summary-history"
              >
                <button
                  type="button"
                  data-testid="summary-chat-toggle"
                  :aria-expanded="!chatFolded"
                  aria-controls="workspace-chat"
                  @click="chatFolded = !chatFolded"
                >
                  <MessageCircle class="w-5 h-5 shrink-0 text-accent" aria-hidden="true" />
                  <span class="history-copy"
                    ><strong>{{ t('summary.previousChat') }}</strong
                    ><span>{{ t('summary.previousChatNote') }}</span></span
                  >
                  <span class="history-action">{{
                    t(chatFolded ? 'summary.openChat' : 'summary.foldChat')
                  }}</span>
                  <ChevronDown
                    class="w-4 h-4 shrink-0"
                    :class="{ 'rotate-180': !chatFolded }"
                    aria-hidden="true"
                  />
                </button>
              </div>
              <InlineChat
                v-if="!docked"
                v-show="
                  !summaryTab?.reselecting && workspace.chatVisible && !chatFolded && !!player.mediaInfo && !store.captionSource
                "
                :visible="
                  !summaryTab?.reselecting && workspace.chatVisible && !chatFolded && !!player.mediaInfo && !store.captionSource
                "
                :scroll-element="scrollElement"
                :inline-only="workspace.chatInline"
                @close="closeChat"
                @transcript="workspace.view = 'transcript'"
                @keydown.esc.stop="closeTool('chat', $event)"
              />
            </template>
          </SummaryTab>
        </div>
      </div>
      <InlineChat
        v-if="docked"
        ref="chatPanel"
        docked
        :inline-only="!conversation"
        :visible="conversation"
        @close="selectView('summary')"
        @transcript="selectView('transcript')"
        @sent="selectView('chat')"
        @moment="askCurrent"
        @keydown.esc.stop="selectView('summary')"
      />
    </div>
    <WorkspaceRail v-if="!reading" ref="rail" @welcome-chat="focusWelcome" />
  </section>
</template>

<script setup lang="ts">
import { useLibraryStore } from '@/stores/libraryStore';
const library = useLibraryStore();
import { computed, nextTick, ref, watch, onScopeDispose } from 'vue';
import {
  Headphones,
  AudioLines,
  Copy,
  Check,
  Download,
  Ellipsis,
  ChevronDown,
  MessageCircle,
  FileText,
  Maximize2,
  PanelLeft,
  X,
} from '@lucide/vue';
import SpeakerReview from './SpeakerReview.vue';
import MeetingHeading from './MeetingHeading.vue';
import MeetingPdf from './MeetingPdf.vue';
import type { TranscriptSegment } from '@/types/transcript';
import { useSummaryNames } from '@/composables/useSummaryNames';
import { pdfSections } from '@/utils/summaryReading';
import { groupSummarySections, type SummarySection } from '@/utils/summaryMarkdown';
import { articleSections, meetingMoments, meetingTitle } from '@/utils/meetingReader';
import { useChatStore } from '@/stores/chatStore';
import { useSettingsStore } from '@/stores/settingsStore';
import TranscriptTab from './TranscriptTab.vue';
import TranscriptionDeviceStatus from './TranscriptionDeviceStatus.vue';
import SummaryTab from './SummaryTab.vue';
import ReadingSidebar from '@/components/playlist/ReadingSidebar.vue';
import PlayerShelf from '@/components/player/PlayerShelf.vue';
import WorkspaceRail from '@/components/workspace/WorkspaceRail.vue';
import WorkspaceWelcome from '@/components/workspace/WorkspaceWelcome.vue';
import InlineChat from '@/components/chat/InlineChat.vue';
import { useTranscriptStore } from '@/stores/transcriptStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { useSummaryStore } from '@/stores/summaryStore';
import { useI18n } from '@/composables/useI18n';
import { formatTime } from '@/utils/formatters';
import { toolMayClose } from '@/utils/toolKeyboard';
import { useWorkspaceLayout } from '@/composables/useWorkspaceLayout';
import { useVideoMask } from '@/composables/useVideoMask';
import type { WorkspaceTool } from '@/types/workspace';
import { useMeetingStore } from '@/stores/meetingStore';
const meeting = useMeetingStore();
const store = useTranscriptStore();
const player = usePlayerStore();
const workspace = useWorkspaceStore();
const summaries = useSummaryStore();
const chatFolded = ref(summaries.isRunning);
const historyContext = ref(summaries.isRunning);
watch(
  () => player.mediaInfo?.path,
  () => {
    chatFolded.value = false;
    historyContext.value = false;
  },
);
// A fresh result (including a cached one) opens the conversation in place.
// Ending a cancelled or failed job leaves the previous conversation alone.
watch(
  () => summaries.summary,
  (result) => {
    if (
      store.captionSource ||
      !result?.markdown ||
      result.path !== player.mediaInfo?.path ||
      summaries.isRunning
    )
      return;
    historyContext.value = false;
    chatFolded.value = false;
    workspace.showSummaryChat();
  },
  { immediate: true },
);
watch(
  () => workspace.chatVisible && !workspace.chatInline,
  (visible) => {
    if (visible) chatFolded.value = false;
  },
);
// Keep the mounted chat and draft intact while a new summary takes focus.
watch(
  () => summaries.isRunning,
  (running) => {
    if (running) {
      chatFolded.value = true;
      historyContext.value = true;
    }
  },
);
const { t, locale } = useI18n();
const reading = computed(() => workspace.mode === 'reading');
const hasSource = computed(() => !!store.captionSource || !!player.mediaInfo);
const currentTitle = computed(
  () =>
    store.captionSource?.title ??
    (player.mediaInfo?.path ? library.displayName(player.mediaInfo.path) : t('workspace.noFile')),
);
const chat = useChatStore();
const settings = useSettingsStore();
const chatPanel = ref<InstanceType<typeof InlineChat>>();
const summaryTab = ref<InstanceType<typeof SummaryTab>>();
const transcriptTab = ref<InstanceType<typeof TranscriptTab>>();
const playerToggle = ref<HTMLButtonElement>();
const tools = ref(false);
const moreToggle = ref<HTMLButtonElement>();
function closeTools() {
  tools.value = false;
  moreToggle.value?.focus();
}
const pdfOpen = ref(false);
const source = computed(() => store.captionSource?.path ?? player.mediaInfo?.path);
const readerMode = computed(
  () =>
    reading.value &&
    !!source.value &&
    summaries.hasSummary &&
    source.value === summaries.summary?.path &&
    !summaries.isRunning &&
    !summaryTab.value?.reselecting,
);
const docked = computed(() => readerMode.value && !store.captionSource);
const conversation = computed(
  () => docked.value && workspace.view === 'summary' && workspace.chatOpen && !workspace.chatInline,
);
const segments = computed(() =>
  store.transcript?.path === source.value ? store.speakerRows : [],
);
const { hidden, pdfHidden, mask, markdown } = useSummaryNames();
const anonymousSegments = computed(() => segments.value.map(row => ({ ...row, text: mask.value(row.text) })));
const screenSegments = computed(() => hidden.value ? anonymousSegments.value : segments.value);
const parsed = computed(() => groupSummarySections(markdown(hidden.value), segments.value));
const pdfParsed = computed(() => pdfHidden.value === hidden.value
  ? parsed.value : groupSummarySections(markdown(pdfHidden.value), segments.value));
function buildArticle(sections: SummarySection[]) {
  return summaries.summary?.format !== 'custom'
    ? articleSections(sections, [t('reader.owner'), t('reader.task'), t('reader.due')]).map(
        (section) => {
          if (section.kind === 'decisions') return { ...section, title: t('reader.decision') };
          if (
            section.kind === 'actions' &&
            ['งานที่ต้องทำ', 'action items'].includes(section.title?.toLowerCase() ?? '')
          )
            return { ...section, title: t('reader.actions') };
          return section;
        },
      )
    : sections;
}
const article = computed(() => {
  const showTimes = !!settings.settings.general.show_pdf_timestamps;
  const sections = showTimes ? pdfParsed.value : groupSummarySections(markdown(pdfHidden.value));
  return pdfSections(buildArticle(sections), {
    title: t('meeting.followUp'),
    headers: [t('reader.task'), t('reader.owner'), t('reader.due')],
    unknown: t('speakers.unknown'),
  }, showTimes);
});
// Keep citation boundaries for filtering. Only validated timestamps can become seek buttons.
const readingArticle = computed(() => buildArticle(parsed.value));
const hasTimeline = computed(() => readerMode.value && !store.captionSource && !summaries.isStale);
const moments = computed(() => hasTimeline.value ? meetingMoments(parsed.value, screenSegments.value) : []);
const pdfMoments = computed(() => hasTimeline.value && !settings.settings.general.hide_pdf_timeline
  ? meetingMoments(pdfParsed.value, pdfHidden.value ? anonymousSegments.value : segments.value) : []);
const dateLabel = computed(() => {
  const at = summaries.summary?.created_at;
  return at
    ? t('reader.date', {
        date: new Date(at * 1000).toLocaleDateString(locale.value, { dateStyle: 'medium' }),
      })
    : '';
});
const headingInArticle = computed(() => readerMode.value && workspace.view === 'summary' &&
  !conversation.value && (!workspace.playerOpen || workspace.playerBelow));
const heading = computed(() => ({
  title: store.captionSource ? currentTitle.value : meetingTitle(currentTitle.value),
  filename: currentTitle.value,
  date: dateLabel.value,
  duration: !store.captionSource && player.duration ? formatTime(player.duration) : '',
}));
const warning = computed(() => {
  const count = summaries.summary?.omitted_uncertain_claims ?? 0;
  return [
    summaries.isStale ? t('summary.stale') : '',
    count ? t('summary.omission', { count }) : '',
  ]
    .filter(Boolean)
    .join(' ');
});
watch(
  docked,
  (active) => {
    workspace.dockedChat = active;
  },
  { immediate: true },
);
onScopeDispose(() => {
  workspace.dockedChat = false;
});
watch([source, readerMode], () => {
  tools.value = false;
  pdfOpen.value = false;
});
watch(
  () => summaries.summary,
  (result) => {
    if (result && result.path === source.value && !store.captionSource && reading.value) {
      if (typeof window !== 'undefined' && window.innerHeight < 520) workspace.miniPlayer = true;
    }
  },
  { immediate: true },
);
function selectView(view: 'summary' | 'transcript' | 'chat') {
  workspace.view = view === 'transcript' ? 'transcript' : 'summary';
  workspace.chatInline = view !== 'chat';
  workspace.chatOpen = !store.captionSource;
  if (view !== 'summary') tools.value = false;
}
function seek(seconds: number) {
  if (store.captionSource || summaries.isStale) return;
  workspace.playerOpen = true;
  player.seekAbsolute(seconds);
  if (player.state !== 'playing') player.play();
}
function follow(seconds: number) {
  selectView('transcript');
  player.seekAbsolute(seconds);
  void transcriptTab.value?.revealSource(seconds);
}
function ask(segment: Pick<TranscriptSegment, 'start' | 'text'>) {
  if (!docked.value || !segment.text.trim()) return;
  if (player.state === 'playing') player.pause();
  chat.attachExcerpt(
    t('reader.ref', { time: formatTime(segment.start) }) + ' “' + segment.text + '”',
  );
  void nextTick(() => chatPanel.value?.focusComposer());
}
function askCurrent() {
  const list = segments.value;
  const row =
    list[store.activeIndex] ??
    list.find((s) => s.start >= player.currentTime) ??
    list[list.length - 1];
  if (row) ask(row);
  else selectView('transcript');
}
const sidebarOpen = ref(false);
const libraryCollapsed = ref(false);
function collapseLibrary() {
  libraryCollapsed.value = true;
  void nextTick(() => sidebarToggle.value?.focus());
}
watch(() => workspace.narrow, () => { sidebarOpen.value = false; });
const sidebarToggle = ref<HTMLButtonElement>();
function toggleSidebar() {
  if (!workspace.narrow) {
    libraryCollapsed.value = false;
    return;
  }
  // Safari does not focus buttons on pointer clicks; preserve a return target.
  sidebarToggle.value?.focus();
  sidebarOpen.value = !sidebarOpen.value;
}
// The narrow playlist has a full-reader backdrop; unlike the permanent
// desktop sidebar it conceals both microphone controls and native preview.
useVideoMask(() => sidebarOpen.value && workspace.narrow);
const rail = ref<InstanceType<typeof WorkspaceRail> | null>(null);
const welcome = ref<InstanceType<typeof WorkspaceWelcome> | null>(null);
const welcomeAnnouncement = ref('');
function goHome() {
  sidebarOpen.value = false;
  welcomeAnnouncement.value = '';
  workspace.resetForMedia();
  store.captionSource = null;
  if (player.mediaInfo) {
    player.closeIfCurrent(player.mediaInfo.path);
  } else {
    // Captions can be open without a player path change for App.vue to observe.
    void store.loadForCurrentMedia();
    void summaries.loadForCurrentMedia();
  }
  void nextTick(() => welcome.value?.focusOpen());
}
function closeChat() {
  workspace.closeTool('chat');
  focusTool('chat');
}
function focusWelcome() {
  workspace.view = 'summary';
  workspace.closeTool('chat');
  workspace.playerOpen = false;
  welcomeAnnouncement.value = '';
  void nextTick(() => {
    welcome.value?.focusOpen();
    welcomeAnnouncement.value = t('chat.welcomeRequired');
  });
}
useWorkspaceLayout();
function focusTool(tool: WorkspaceTool) {
  void nextTick(() => rail.value?.focusTool(tool));
}
function closeTool(tool: WorkspaceTool, event: KeyboardEvent) {
  if (!toolMayClose(event)) return;
  if (readerMode.value && tool === 'transcript') selectView('summary');
  else workspace.closeTool(tool);
  focusTool(tool);
}
defineProps<{ videoElement?: HTMLElement | null }>();
</script>

<style scoped>
.summary-history {
  width: 100%;
  max-width: 760px;
  margin: 0 auto;
  padding: 16px 28px 28px;
}
.summary-history button {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 14px;
  padding: 18px 20px;
  text-align: left;
  border: 1px solid rgb(var(--velo-fg) / 0.1);
  border-radius: 16px;
  background: rgb(var(--velo-fg) / 0.025);
  color: rgb(var(--velo-fg) / 0.65);
}
.summary-history button:hover {
  background: rgb(var(--velo-accent) / 0.05);
}
.summary-history button:focus-visible {
  outline: 2px solid rgb(var(--velo-accent));
  outline-offset: 3px;
}
.history-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  line-height: 1.7;
}
.history-copy strong {
  font-size: 14px;
  font-weight: 600;
  color: rgb(var(--velo-fg) / 0.9);
}
.history-action {
  font-size: 12px;
  white-space: nowrap;
  color: rgb(var(--velo-accent));
}
@media (max-width: 700px) {
  .summary-history {
    padding: 12px 16px 20px;
  }
  .history-action {
    display: none;
  }
}
.sidebar-toggle,
.sidebar-backdrop {
  display: none;
}
@media (max-width: 899px) {
  .sidebar-backdrop { display: block; }
}
.meeting-reader {
  --reader-bar: 60px;
  --reader-gutter: clamp(20px, 5.4vw, 72px);
  --reader-pad: max(var(--reader-gutter), calc((100% - 750px) / 2));
  font-family: var(--reader-font);
  font-size: 15px;
  line-height: 1.55;
}
.meeting-reader .transcript-meta {
  padding: 0 var(--reader-pad) 14px;
  border: none;
  column-gap: 14px;
  font-size: 12.5px;
}
.library-collapsed .meeting-bar .sidebar-toggle {
  display: inline-flex;
}
.library-collapsed .meeting-bar {
  padding-left: 84px;
}
@media (max-width: 920px) {
  .meeting-reader { --reader-gutter: 3.2vw; }
}
@media (max-width: 699px) {
  .meeting-reader { --reader-gutter: 5vw; }
}
.meeting-bar {
  display: flex;
  align-items: center;
  flex: none;
  height: var(--reader-bar);
  gap: 7px;
  padding-inline: 19px;
  background: rgb(var(--velo-surface));
  border-bottom: 1px solid rgb(var(--velo-fg) / 0.07);
}
.meeting-bar button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  gap: 7px;
  border-radius: 9px;
  color: rgb(var(--velo-fg) / 0.87);
  font-size: 13px;
  line-height: 1.45;
  white-space: nowrap;
  transition: background-color 150ms, color 150ms;
}
.meeting-bar button:focus-visible {
  outline: 2px solid rgb(var(--velo-accent));
  outline-offset: 1px;
}
.meeting-bar svg {
  width: 16px;
  height: 16px;
  stroke-width: 1.8;
}
.meeting-bar .views {
  display: flex;
  align-items: center;
  gap: 2px;
}
.views button {
  padding: 6px 11px;
  min-height: 34px;
  font-size: 13.5px;
  color: rgb(var(--velo-fg) / 0.61);
}
.meeting-bar button:hover,
.meeting-bar [aria-pressed='true'] {
  background: rgb(var(--velo-fg) / 0.06);
  color: rgb(var(--velo-fg));
}
.meeting-bar [aria-pressed='true'] {
  font-weight: 550;
}
.meeting-bar .icon {
  width: 32px;
}
.meeting-bar .sidebar-toggle {
  display: none;
}
.meeting-bar .listen {
  border: 1px solid rgb(var(--velo-fg) / 0.16);
  border-radius: 19px;
  padding-inline: 13px;
}
.meeting-bar .listen svg {
  color: rgb(var(--velo-accent));
}
.meeting-bar .pdf {
  background: rgb(var(--velo-fg));
  color: rgb(var(--velo-surface));
  border-radius: 18px;
  padding-inline: 12px;
  gap: 6px;
  font-weight: 520;
}
.meeting-bar .pdf:hover {
  opacity: 0.86;
}
@media (max-width: 950px) {
  .meeting-bar .copy {
    display: none;
  }
}
@media (max-width: 830px), (min-width: 900px) and (max-width: 980px) {
  .meeting-bar .listen span {
    display: none;
  }
  .meeting-bar .listen {
    padding-inline: 7px;
    border: 0;
  }
}
@media (max-width: 920px) {
  .meeting-bar {
    gap: 3px;
    padding-inline: 12px;
  }
  .views button {
    font-size: 13px;
    padding-inline: 8px;
  }
}
@media (max-width: 899px) {
  .meeting-bar {
    padding-left: 84px;
  }
  .meeting-bar .sidebar-toggle {
    display: inline-flex;
  }
}
@media (max-width: 759px) {
  .views svg {
    display: none;
  }
}
@media (max-height: 650px) {
  .meeting-reader {
    --reader-bar: 48px;
  }
}
</style>
