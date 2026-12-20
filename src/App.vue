<template>
  <div
    class="relative w-full h-full overflow-hidden select-none bg-transparent"
    :class="{ 'cursor-none': !meeting.visible && !transcriptStore.isReadingMode && !areControlsVisible && playerStore.state === 'playing' }"
  >
    <!-- Toast HUD -->
    <ToastStack />

    <div :inert="meeting.visible">
      <!-- TopBar (auto-hiding) -->
      <Transition name="fade-bar">
        <TopBar
          v-if="!transcriptStore.isReadingMode && (areControlsVisible || playerStore.state !== 'playing')"
          class="fixed top-0 inset-x-0 z-30"
          :class="{ 'video-with-transcript': transcriptStore.isPanelOpen }"
        />
      </Transition>

      <!-- Center Video Interaction / Gesture Layer (Clicks on empty area) -->
      <div
        v-if="!transcriptStore.isReadingMode"
        ref="videoElement"
        class="absolute inset-0 z-10"
        :class="{ 'video-with-transcript': transcriptStore.isPanelOpen }"
        @click="onVideoClick"
        @dblclick="toggleFullscreen"
      />

      <!-- Empty state -->
      <div
        v-if="!transcriptStore.isReadingMode && !hasMedia && playlistStore.items.length === 0"
        class="absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none p-6"
      >
        <div class="pointer-events-auto w-full max-w-[320px] flex flex-col items-center text-center">
          <div
            class="w-14 h-14 mb-6 rounded-2xl bg-blue-500 flex items-center justify-center shadow-[0_10px_36px_-10px_rgba(59,130,246,0.9)]"
          >
            <Play class="w-6 h-6 fill-current text-white translate-x-[1px]" />
          </div>

          <h1 class="text-[22px] font-semibold tracking-tight text-fg">Velo</h1>
          <p class="mt-1.5 text-[13px] leading-relaxed text-fg/45">
            {{ t('app.tagline') }}
          </p>

          <div class="mt-7 w-full flex flex-col gap-2">
            <button
              class="w-full h-10 px-4 rounded-xl bg-blue-500 hover:bg-blue-400 active:scale-[0.98] text-white text-[13px] font-semibold transition-all flex items-center justify-center gap-2 shadow-[0_8px_28px_-10px_rgba(59,130,246,0.9)]"
              @click="openFileDialog"
            >
              <FolderOpen class="w-4 h-4" />
              <span>{{ t('app.openMedia') }}</span>
            </button>

            <button
              class="w-full h-10 px-4 rounded-xl bg-fg/[0.07] hover:bg-fg/[0.12] active:scale-[0.98] text-fg/85 text-[13px] font-medium transition-all flex items-center justify-center gap-2"
              @click="openDirectoryDialog"
            >
              <FolderArchive class="w-4 h-4" />
              <span>{{ t('app.openFolder') }}</span>
            </button>
          </div>

          <div class="mt-7 flex items-center gap-3 text-[11px] text-fg/30">
            <span class="flex items-center gap-1.5">
              <kbd class="px-1.5 py-0.5 rounded border border-fg/15 font-mono">Space</kbd>
              {{ t('app.hint.play') }}
            </span>
            <span class="flex items-center gap-1.5">
              <kbd class="px-1.5 py-0.5 rounded border border-fg/15 font-mono">⌘O</kbd>
              {{ t('app.hint.open') }}
            </span>
            <span class="flex items-center gap-1.5">
              <kbd class="px-1.5 py-0.5 rounded border border-fg/15 font-mono">F</kbd>
              {{ t('app.hint.full') }}
            </span>
          </div>
        </div>
      </div>

      <!-- Bottom Controls Overlay (auto-hiding) -->
      <Transition name="fade-bar">
        <div
          v-if="!transcriptStore.isReadingMode && (areControlsVisible || playerStore.state !== 'playing')"
          class="fixed bottom-0 inset-x-0 z-30"
          :class="{ 'video-with-transcript': transcriptStore.isPanelOpen }"
        >
          <ControlOverlay :compact="transcriptStore.isPanelOpen" />
        </div>
      </Transition>

      <!-- Side Drawer: Playlist -->
      <PlaylistDrawer v-if="!transcriptStore.isReadingMode" />

      <!-- Side Drawer: Transcript -->
      <TranscriptPanel :video-element="videoElement" />
    </div>

    <LiveMeeting v-if="meeting.visible" />

    <!-- Modals -->
    <SettingsModal />
    <MediaInfoModal />
    <UpdateNotice />
    <div
      v-if="updates.blocking"
      class="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 text-white"
      role="status"
      aria-live="polite"
    >
      {{ t(updates.phase === 'restarting' || updates.installsOnExit ? 'updates.restarting' : 'updates.installing') }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue';
import { useLibraryStore } from '@/stores/libraryStore';
import { Play, FolderOpen, FolderArchive } from '@lucide/vue';
import TopBar from '@/components/player/TopBar.vue';
import ControlOverlay from '@/components/player/ControlOverlay.vue';
import PlaylistDrawer from '@/components/playlist/PlaylistDrawer.vue';
import TranscriptPanel from '@/components/transcript/TranscriptPanel.vue';
import SettingsModal from '@/components/settings/SettingsModal.vue';
import MediaInfoModal from '@/components/player/MediaInfoModal.vue';
import { useMeetingStore } from '@/stores/meetingStore';
import { useVideoMask } from '@/composables/useVideoMask';
import ToastStack from '@/components/common/ToastStack.vue';
import UpdateNotice from '@/components/updates/UpdateNotice.vue';
import { useUpdateStore } from '@/stores/updateStore';
import { usePlayerStore } from '@/stores/playerStore';
import { usePlaylistStore } from '@/stores/playlistStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTranscriptStore } from '@/stores/transcriptStore';
import { useSummaryStore } from '@/stores/summaryStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { useChatStore } from '@/stores/chatStore';
import { useDictationStore } from '@/stores/dictationStore';
import { useKeyboardShortcuts } from '@/composables/useKeyboardShortcuts';
import { useAutoHideControls } from '@/composables/useAutoHideControls';
import { usePlaybackHistory } from '@/composables/usePlaybackHistory';
import { useI18n } from '@/composables/useI18n';

const playerStore = usePlayerStore();
const playlistStore = usePlaylistStore();
const settingsStore = useSettingsStore();
const transcriptStore = useTranscriptStore();
const summaryStore = useSummaryStore();
const chatStore = useChatStore();
const dictationStore = useDictationStore();
const updates = useUpdateStore();
const meeting = useMeetingStore();
const LiveMeeting = defineAsyncComponent(() => import('@/components/meeting/LiveMeeting.vue'));
useVideoMask(() => meeting.visible);
watch(() => meeting.visible, visible => {
  if (!visible) return;
  if (playerStore.state === 'playing') playerStore.pause();
  if (dictationStore.active) void dictationStore.cancel();
});
const videoElement = ref<HTMLElement | null>(null);

const { openFileDialog, openDirectoryDialog, toggleFullscreen } = useKeyboardShortcuts({
  register: true,
});
const { areControlsVisible } = useAutoHideControls();
const { t } = useI18n();
usePlaybackHistory();

let clickTimeout: number | null = null;

function onVideoClick() {
  if (updates.blocking) return;
  if (clickTimeout) {
    clearTimeout(clickTimeout);
    clickTimeout = null;
    return;
  }

  clickTimeout = window.setTimeout(() => {
    if (!updates.blocking) playerStore.togglePlay();
    clickTimeout = null;
  }, 200);
}

// The video is a native surface *behind* the webview, so the page has to go
// transparent for it to be visible. Keyed off media presence as well as
// state, so a dropped state event cannot leave the video hidden for good.
const hasMedia = computed(
  () => playerStore.state !== 'idle' || playerStore.mediaInfo !== null || playerStore.duration > 0
);

watch(
  hasMedia,
  (active) => {
    document.documentElement.classList.toggle('video-surface-active', active);
  },
  { immediate: true }
);

// A transcript belongs to one file, so swapping files swaps the panel's
// contents -- cached ones load instantly, the rest show the generate prompt.
watch(
  () => playerStore.mediaInfo?.path,
  (path) => {
    transcriptStore.captionSource = null;
    useWorkspaceStore().resetForMedia();
    void chatStore.prepare(path ?? '');
    void transcriptStore.loadForCurrentMedia();
    void summaryStore.loadForCurrentMedia();
  }
);

onMounted(async () => {
  await playerStore.initListeners();
  await transcriptStore.initListeners();
  await summaryStore.initListeners();
  await chatStore.initListeners();
  await dictationStore.initListeners();
  await settingsStore.loadSettings();
  void transcriptStore.measure();
  await useLibraryStore().initialize();
  void updates.start();
});

watch(() => playerStore.mediaInfo, media => {
  if (media) void useLibraryStore().updateDuration(media.path, media.duration);
});

onUnmounted(() => {
  updates.stop();
  document.documentElement.classList.remove('video-surface-active');
  playerStore.cleanupListeners();
  transcriptStore.cleanupListeners();
  summaryStore.cleanupListeners();
  void chatStore.cancel();
  chatStore.cleanupListeners();
  dictationStore.cleanupListeners();
});
</script>

<style scoped>
.fade-bar-enter-active,
.fade-bar-leave-active {
  transition: opacity 0.25s cubic-bezier(0.16, 1, 0.3, 1), transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}

.fade-bar-enter-from,
.fade-bar-leave-to {
  opacity: 0;
}

.video-with-transcript { right: min(26rem, 50vw); width: auto; }
</style>
