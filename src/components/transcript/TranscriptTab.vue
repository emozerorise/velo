<template>
  <div
    v-if="needsModel || (store.isDownloading && !store.hasTranscript)"
    class="flex-1 min-h-0 overflow-y-auto flex flex-col w-full max-w-[650px] mx-auto p-6"
  >
    <div class="my-auto space-y-4">
      <h2 class="text-xl font-semibold">{{ t('transcript.modelMissing') }}</h2>
      <SpeechInstaller :only="store.typhoon ? 'typhoon' : 'whisper'" />
      <button class="text-sm text-accent" @click="settings.openSettings('transcript')">{{ t('install.manage') }}</button>
    </div>
  </div>

  <!-- No media -->
  <div
    v-else-if="!hasMedia"
    class="flex-1 flex flex-col items-center justify-center text-center p-8 gap-2 text-fg/40"
  >
    <FileAudio class="w-8 h-8 opacity-40" />
    <p class="text-xs">{{ t('transcript.openFirst') }}</p>
    <button
      data-testid="empty-transcript-open-file"
      class="reader-primary mt-3 px-5 py-2.5"
      @click="openFileDialog"
    >
      {{ t('workspace.openFile') }}
    </button>
  </div>

  <AudioJobProgress
    v-else-if="store.isRunning"
    :stage="store.stage"
    @cancel="store.cancel()"
  />

  <!-- Empty: offer to generate -->
  <div
    v-else-if="!store.hasTranscript"
    class="flex-1 flex flex-col w-full max-w-[650px] mx-auto items-center justify-center text-center p-6 gap-4"
  >
    <button class="text-xs text-accent" @click="settings.openSettings('transcript')">
      {{ store.typhoon ? 'Typhoon Edge · CPU' : 'Whisper Turbo' }} · {{ t('settings.tab.transcript') }}
    </button>
    <p class="text-sm text-fg/65 max-w-md">{{ t('transcript.empty') }}</p>

    <div class="w-full text-left">
      <label
        for="transcript-vocabulary"
        class="block text-[13px] text-fg/65 mb-1.5"
      >
        {{ t('transcript.vocabulary') }}
        <span class="text-fg/25">{{ t('transcript.optional') }}</span>
      </label>
      <textarea
        id="transcript-vocabulary"
        v-model="store.prompt"
        rows="3"
        :placeholder="t('transcript.vocabularyPlaceholder')"
        class="w-full px-2.5 py-2 rounded-lg bg-fg/[0.07] text-fg/85 text-sm leading-relaxed outline-none focus:ring-1 focus:ring-accent placeholder:text-fg/50 resize-none"
      />
      <p class="mt-1.5 text-xs text-fg/60 leading-relaxed">
        {{ t('transcript.vocabularyHint') }}
      </p>
    </div>

    <label
      class="w-full flex items-center justify-between gap-2 text-[13px] text-fg/65"
    >
      <span>{{ t('transcript.spokenLanguage') }}</span>
      <select
        :disabled="settings.settings.transcript.asr?.model === 'typhoon'"
        :value="settings.settings.transcript.asr?.model === 'typhoon' ? 'th' : store.language"
        class="flex-1 max-w-[9rem] px-2 py-1.5 rounded-lg bg-fg/[0.07] text-fg/85 text-xs outline-none"
        @change="store.language = ($event.target as HTMLSelectElement).value"
      >
        <option
          v-for="lang in TRANSCRIPT_LANGUAGES"
          :key="lang.code"
          :value="lang.code"
        >
          {{ t(lang.key) }}
        </option>
      </select>
    </label>

    <label class="flex items-center gap-2 text-sm">
      <input v-model="store.reviewVoices" type="checkbox" /> {{ t('speakers.option') }}
    </label>
    <button
      class="reader-primary min-h-10 px-5 py-2 active:scale-[0.98]"
      @click="store.generate()"
    >
      {{ t('transcript.generate') }}
    </button>

    <p v-if="store.error" class="text-[11px] text-danger/90 break-words">
      {{ store.error }}
    </p>
  </div>

  <!-- Transcript -->
  <template v-else>
    <div class="transcript-tools" :class="{ reader: reading }">
      <div class="actions">
        <div class="search-box">
          <Search aria-hidden="true" />
          <input
            ref="searchField"
            v-model="query"
            data-testid="transcript-search"
            type="text"
            :aria-label="t('transcript.search')"
            :placeholder="t('transcript.search')"
            @keydown.esc.stop="query = ''"
          />
          <span v-if="query" role="status" class="tabular-nums text-xs">{{ visibleSegments.length }}/{{ store.transcript?.segments.length }}</span>
          <button
            v-if="query" data-testid="clear-search" :aria-label="t('transcript.clearSearch')"
            @click="query = ''; searchField?.focus()"
          ><X aria-hidden="true" /></button>
        </div>
        <button v-if="!store.captionSource" :title="t('speakers.manage')" :aria-label="t('speakers.manage')" @click="store.reviewSpeakers()">
          <Users /><span v-if="reading">{{ t('speakers.manage') }}</span>
        </button>
        <button
          :title="t('transcript.copy')"
          :aria-label="copied ? t('summary.copied') : t('transcript.copy')"
          @click="copyAll"
        >
          <Check v-if="copied" class="text-success" />
          <Copy v-else />
          <span v-if="reading">{{ t(copied ? 'summary.copied' : 'transcript.copyAll') }}</span>
        </button>
        <button
          v-if="!store.captionSource"
          data-testid="redo-transcript"
          :title="t('transcript.again')"
          :aria-label="t('transcript.again')"
          :aria-expanded="confirmRedo"
          @click="confirmRedo = !confirmRedo"
        >
          <RefreshCw /><span v-if="reading">{{ t('transcript.again') }}</span>
        </button>
      </div>
      <div v-if="confirmRedo" class="redo" @keydown.esc.stop="confirmRedo = false">
        <p>{{ t('transcript.redoWarning') }}</p>
        <button data-testid="cancel-redo" @click="confirmRedo = false">{{ t('transcript.cancel') }}</button>
        <button class="text-danger" @click="confirmRedo = false; store.discard()">{{ t('transcript.redoConfirm') }}</button>
      </div>
    </div>
    <div
      ref="listEl"
      data-testid="transcript-scroll"
      class="flex-1 min-h-0 overflow-y-auto overscroll-contain"
      :class="reading ? 'timeline' : 'px-2 py-2'"
    >
      <div :class="reading ? 'timeline-body' : 'flex flex-col gap-0.5'">
        <button
          v-for="item in visibleSegments"
          :key="item.index"
          :ref="(el) => registerRow(item.index, el)"
          :class="reading ? 'segment' : 'flex gap-2.5 items-baseline px-2.5 py-1.5 text-left rounded-lg text-fg/75 hover:bg-fg/5 aria-current:bg-accent/15'"
          :aria-current="item.index === store.activeIndex ? 'true' : undefined"
          @click="store.jumpTo(item.segment.start)"
        >
          <span :class="reading ? 'stamp' : 'font-mono text-[10px] text-accent'">{{ formatTime(item.segment.start) }}</span>
          <span v-if="!filter" class="reading-text min-w-0">{{ item.segment.text }}</span>
          <span v-else class="reading-text min-w-0">
            <template v-for="(part, i) in item.segment.text.split(filter)" :key="i">
              <mark v-if="i % 2">{{ part }}</mark><template v-else>{{ part }}</template>
            </template>
          </span>
        </button>
        <p v-if="!visibleSegments.length" class="p-6 text-center text-sm text-fg/60">{{ t('transcript.noMatches') }}</p>
      </div>
    </div>
  </template>
</template>

<script setup lang="ts">
import { Users } from '@lucide/vue';
import SpeechInstaller from '@/components/transcript/SpeechInstaller.vue';
import { useSettingsStore } from '@/stores/settingsStore';
import AudioJobProgress from './AudioJobProgress.vue';
import { computed, nextTick, ref, watch } from 'vue';
import {
  FileAudio,
  Search,
  Copy,
  Check,
  RefreshCw,
  X,
} from '@lucide/vue';
import {
  useTranscriptStore,
  TRANSCRIPT_LANGUAGES,
} from '@/stores/transcriptStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useI18n } from '@/composables/useI18n';
import { useReadingScroll } from '@/composables/useReadingScroll';
import { useKeyboardShortcuts } from '@/composables/useKeyboardShortcuts';
import { formatTime } from '@/utils/formatters';

const props = withDefaults(
  defineProps<{ reading?: boolean; visible?: boolean }>(),
  {
    reading: false,
    visible: true,
  },
);
const store = useTranscriptStore();
const settings = useSettingsStore();
const { t } = useI18n();
const player = usePlayerStore();
const { openFileDialog } = useKeyboardShortcuts();

const query = ref('');
const searchField = ref<HTMLInputElement>();
const confirmRedo = ref(false);
watch(() => props.visible, () => { confirmRedo.value = false; });
watch(() => store.transcript, () => {
  confirmRedo.value = false;
  query.value = '';
});
const filter = computed(() => {
  const term = query.value.trim();
  return term ? new RegExp('(' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'i') : null;
});
const copied = ref(false);
const listEl = ref<HTMLElement | null>(null);
useReadingScroll(listEl, () => props.reading);
const rows = new Map<number, HTMLElement>();

const hasMedia = computed(() => player.mediaInfo !== null || !!store.captionSource);
// `engine` is null only until the first status call returns; showing the
// download prompt before then would flash it at someone who has the model.
const needsModel = computed(
  () =>
    hasMedia.value &&
    !store.hasTranscript &&
    store.engine !== null &&
    !(store.typhoon ? store.engine.typhoon_ready : store.engine.ready),
);
const visibleSegments = computed(() => {
  const segments = store.speakerRows;
  const pattern = filter.value;
  return segments
    .map((segment, index) => ({ segment, index }))
    .filter((item) => !pattern || pattern.test(item.segment.text));
});

function registerRow(index: number, el: unknown) {
  if (el instanceof HTMLElement) {
    rows.set(index, el);
  } else {
    rows.delete(index);
  }
}

defineExpose({
  async revealSource(seconds: number) {
    query.value = '';
    await nextTick();
    const index = store.transcript?.segments.findIndex(row => row.start === seconds);
    if (index != null) rows.get(index)?.scrollIntoView({ block: 'center' });
  },
});

// Follow the playhead, but not while the reader is searching for something.
watch(
  () => store.activeIndex,
  async (index) => {
    if (index < 0 || query.value !== '' || !store.isPanelOpen || !props.visible)
      return;
    await nextTick();
    rows.get(index)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  },
);

async function copyAll() {
  const segments = store.speakerRows;
  const text = segments
    .map((s) => `[${formatTime(s.start)}] ${s.text}`)
    .join('\n');

  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    window.setTimeout(() => (copied.value = false), 1500);
  } catch (e) {
    console.error('Failed to copy transcript:', e);
  }
}
</script>

<style scoped>
.transcript-tools {
  container-type: inline-size;
  padding: 8px 12px;
  font-size: 13px;
  color: rgb(var(--velo-fg)/.78);
}
.transcript-tools.reader { padding: 0 var(--reader-pad) 8px; }
.actions, .redo, .search-box, .transcript-tools button {
  display: flex;
  align-items: center;
  gap: 8px;
}
.actions { padding-bottom: 10px; border-bottom: 1px solid rgb(var(--velo-fg)/.1); }
.search-box {
  flex: 1;
  min-width: 0;
  padding: 0 10px;
  background: rgb(var(--velo-fg)/.06);
  border-radius: 12px;
  color: rgb(var(--velo-fg)/.62);
}
.search-box:focus-within { outline: 2px solid rgb(var(--velo-accent)/.65); }
.search-box input {
  background: transparent;
  min-width: 0;
  flex: 1;
  height: 38px;
  font-size: 14px;
  color: rgb(var(--velo-fg));
  outline: none;
}
.transcript-tools svg { flex: none; width: 16px; height: 16px; }
.transcript-tools button {
  justify-content: center;
  min-height: 34px;
  padding: 0 10px;
  border-radius: 10px;
  font-weight: 500;
}
.transcript-tools button:hover { background: rgb(var(--velo-fg)/.08); }
.search-box button { min-height: 24px; padding: 4px; }
.redo { flex-wrap: wrap; justify-content: flex-end; padding-block: 8px; }
.redo p { flex: 1 1 240px; }
@container (max-width: 525px) {
  .actions > button span { display: none; }
  .actions > button { padding-inline: 7px; }
  .actions { gap: 4px; }
}
.timeline { padding: 0 var(--reader-pad) 48px; }
.timeline-body { display: grid; grid-template-columns: max-content minmax(0, 1fr); }
.segment {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  column-gap: 20px;
  align-items: baseline;
  padding: 11px 0;
  text-align: left;
  border-radius: 10px;
  color: rgb(var(--velo-fg)/.86);
  transition: background .15s;
  scroll-margin-block: 12px;
}
.timeline-body > p { grid-column: 1 / -1; }
.segment:hover { background: rgb(var(--velo-fg)/.045); }
.segment .reading-text { overflow-wrap: anywhere; padding-right: 6px; line-height: 1.78; }
.stamp {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  font-weight: 550;
  padding: 3px 8px;
  border-radius: 7px;
  text-align: center;
  color: rgb(var(--velo-accent));
  background: rgb(var(--velo-accent)/.085);
}
.segment[aria-current] { color: rgb(var(--velo-fg)); background: rgb(var(--velo-accent)/.09); }
.segment[aria-current] .stamp { color: rgb(var(--velo-surface)); background: rgb(var(--velo-accent)); }
mark { color: inherit; background: rgb(var(--velo-warning)/.3); border-radius: 3px; }
@supports not (grid-template-columns: subgrid) {
  .segment { grid-template-columns: 72px minmax(0, 1fr); }
}
@media (max-width: 600px) {
  .segment { column-gap: 10px; }
}
</style>
