<template>
  <div
    data-tauri-drag-region
    class="w-full h-14 flex items-center justify-between gap-4 pl-[84px] pr-3 pointer-events-auto"
  >
    <!-- Opaque pills rather than a scrim: readable over any frame without
         veiling the video behind the window. -->
    <div
      class="min-w-0 max-w-[46vw] px-3 py-1.5 rounded-xl bg-chrome border border-fg/10"
    >
      <span class="block text-[13px] font-medium text-fg truncate">
        {{ currentTitle }}
      </span>
    </div>

    <div
      class="flex items-center gap-0.5 p-1 rounded-xl bg-chrome border border-fg/10"
    >
      <IconButton
        :title="t('topbar.mediaInfo')"
        size="md"
        @click="settingsStore.isMediaInfoOpen = true"
      >
        <Info class="w-[18px] h-[18px]" />
      </IconButton>

      <IconButton
        :title="t('topbar.transcript')"
        size="md"
        :active="transcriptStore.isPanelOpen"
        @click="transcriptStore.showReading()"
      >
        <Captions class="w-[18px] h-[18px]" />
      </IconButton>

      <IconButton
        :title="t('topbar.playlist')"
        size="md"
        :active="playlistStore.isDrawerOpen"
        @click="playlistStore.toggleDrawer(); transcriptStore.isPanelOpen = false"
      >
        <ListVideo class="w-[18px] h-[18px]" />
      </IconButton>

      <IconButton :title="t('meeting.title')" size="md" @click="meeting.open()">
        <Radio class="w-[18px] h-[18px]" />
      </IconButton>

      <IconButton
        :title="t('topbar.settings')"
        size="md"
        @click="settingsStore.isSettingsOpen = true"
      >
        <Settings class="w-[18px] h-[18px]" />
      </IconButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useLibraryStore } from '@/stores/libraryStore';
const library = useLibraryStore();
import { computed } from 'vue';
import { Info, ListVideo, Settings, Captions, Radio } from '@lucide/vue';
import IconButton from '@/components/common/IconButton.vue';
import { usePlayerStore } from '@/stores/playerStore';
import { usePlaylistStore } from '@/stores/playlistStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTranscriptStore } from '@/stores/transcriptStore';
import { useI18n } from '@/composables/useI18n';

import { useMeetingStore } from '@/stores/meetingStore';
const meeting = useMeetingStore();
const playerStore = usePlayerStore();
const playlistStore = usePlaylistStore();
const settingsStore = useSettingsStore();
const transcriptStore = useTranscriptStore();
const { t } = useI18n();

const currentTitle = computed(() => {
  if (playerStore.mediaInfo?.file_name) {
    return library.displayName(playerStore.mediaInfo.path);
  }
  if (playlistStore.currentItem?.fileName) {
    return library.displayName(playlistStore.currentItem.path);
  }
  return 'Velo';
});
</script>
