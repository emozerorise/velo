<template>
  <div
    ref="scrollElement"
    data-testid="summary-reader"
    :class="{ article: !!moments }"
    class="summary-reader flex-1 min-h-0 overflow-y-auto overscroll-contain"
  >
    <div class="summary-stack min-h-full flex flex-col">
      <!-- No media -->
      <div
        v-if="!hasMedia"
        class="flex-1 flex flex-col items-center justify-center text-center p-8 gap-2 text-fg/40"
      >
        <FileAudio class="w-8 h-8 opacity-40" />
        <p class="text-xs">{{ t('summary.openFirst') }}</p>
      </div>

      <!-- Provider not set up -->
      <div
        v-else-if="
          !store.hasSummary && store.status && !store.status.configured
        "
        class="flex-1 flex flex-col w-full max-w-[650px] mx-auto items-center justify-center text-center p-6 gap-4"
      >
        <Sparkles class="w-8 h-8 text-fg/25" />
        <div>
          <p class="text-base font-medium text-fg/90">
            {{ t('summary.notConfigured') }}
          </p>
          <p class="mt-1.5 text-sm leading-relaxed text-fg/65">
            {{ t('summary.notConfiguredDesc') }}
          </p>
        </div>

        <button
          class="reader-primary min-h-10 px-5 py-2 active:scale-[0.98]"
          @click="settings.openSettings('ai')"
        >
          {{ t('summary.openSettings') }}
        </button>

        <div v-if="isOllama" class="w-full text-left">
          <p class="text-[10.5px] text-fg/30 mb-1">
            {{ t('summary.pullHint') }}
          </p>
          <button
            class="w-full px-2.5 py-1.5 rounded-lg bg-fg/[0.07] hover:bg-fg/[0.12] font-mono text-[11px] text-fg/70 text-left transition-colors"
            @click="copy(PULL_COMMAND)"
          >
            {{ PULL_COMMAND }}
          </button>
        </div>
      </div>

      <!-- Running -->
      <div
        v-else-if="store.isRunning"
        class="flex-1 flex flex-col min-h-0"
      >
        <AudioJobProgress
          v-if="store.chained"
          include-summary
          :stage="store.stage"
          :format-label="t(`summary.format.${settings.settings.summary.format ?? 'meeting'}`)"
          :summary-label="stageLabel"
          :summary-progress="store.measuredProgress"
          :estimate="store.estimate"
          :keep-previous="store.hasSummary"
          @cancel="store.cancel()"
        />
        <SummaryProgress
          v-else
          :estimate="store.estimate"
          :keep-previous="store.hasSummary"
          :label="stageLabel"
          :stage="store.stage"
          :progress="store.measuredProgress"
          :streamed="store.streamed"
          :format-label="t(`summary.format.${settings.settings.summary.format ?? 'meeting'}`)"
          @cancel="store.cancel()"
        />
      </div>

      <!-- Finished -->
      <template v-else-if="store.hasSummary && !reselecting">
        <slot name="heading" />
        <div v-if="moments && tools" class="tools-backdrop" aria-hidden="true" @click="dismissTools" />
        <div
          v-show="!moments || tools || confirmClear || store.error || optionsError"
          class="summary-toolbar shrink-0 px-5 py-4 border-b border-fg/10 bg-surface space-y-3"
          :class="{ 'summary-toolbar-reading': reading, 'tools-popup': moments && tools }"
          :role="moments && tools ? 'group' : undefined"
          :aria-label="moments && tools ? t('reader.more') : undefined"
          @keydown.esc="dismissTools"
        >
          <div class="summary-model-row flex items-center gap-2 min-w-0">
            <Sparkles
              v-if="!reading"
              class="w-4 h-4 text-accent shrink-0"
              aria-hidden="true"
            />
            <component
              :is="reading ? 'h1' : 'h2'" v-if="!moments"
              :class="
                reading
                  ? 'text-[30px] leading-[40px] font-semibold tracking-tight text-fg/95'
                  : 'text-base font-semibold text-fg/95'
              "
              >{{ t('summary.readingTitle') }}</component
            >
            <span
              v-if="!moments || !tools"
              class="ml-auto text-[11px] text-fg/45 font-mono truncate"
              :title="store.summary?.model"
            >
              {{ t(`summary.format.${savedFormat}`) }} ·
              <span v-if="savedFormat === 'meeting' && savedDetail === 'detailed'" data-testid="saved-summary-detail">{{ t('summary.detail.detailed') }} ·</span>
              {{ store.summary?.model }}
            </span>
          </div>
          <div v-if="!confirmClear" class="flex flex-wrap gap-2 summary-actions">
            <button
              ref="copyTrigger"
              @keydown.shift.tab="dismissTools"
              @click="copy(displayMarkdown)"
            >
              <Check v-if="copied" class="w-3.5 h-3.5 text-success" />
              <Copy v-else class="w-3.5 h-3.5" />
              <span aria-live="polite">{{
                copied ? t('summary.copied') : t('summary.copy')
              }}</span>
            </button>
            <button
              v-if="moments && recording"
              :disabled="!library.writesEnabled"
              @click="togglePin"
            >
              <Pin class="size-3.5" />
              {{ t(recording.pinned ? 'library.unpin' : 'library.pin') }}
            </button>
            <button
              v-if="moments && !transcripts.captionSource && player.mediaInfo?.video_codec && player.mediaInfo.width"
              data-testid="reader-video"
              @click="transcripts.showVideo()"
            >
              <Maximize2 class="size-3.5" />
              {{ t('workspace.watchVideo') }}
            </button>
            <button ref="againTrigger" data-testid="regenerate" :disabled="clearBusy" @click="regenerate">
              <RefreshCw class="w-3.5 h-3.5" />
              {{ t('summary.again') }}
            </button>
            <button
              v-if="!reading"
              :aria-pressed="expanded"
              @click="emit('toggle-reading')"
            >
              <Minimize2 v-if="expanded" class="w-3.5 h-3.5" />
              <Maximize2 v-else class="w-3.5 h-3.5" />
              {{ expanded ? t('summary.collapse') : t('summary.expand') }}
            </button>
            <button
              :aria-pressed="showTimestamps"
              :disabled="settings.summaryOptionsSaving"
              @click="toggleTimestamps"
              @keydown.space.stop.prevent="toggleTimestamps"
            >
              <Clock class="w-3.5 h-3.5" aria-hidden="true" />
              {{ moments ? t(showTimestamps ? 'reader.hideTimes' : 'reader.showTimes') : t('summary.showTimestamps') }}
              <Check
                v-if="showTimestamps"
                class="w-3 h-3 text-accent"
                aria-hidden="true"
              />
            </button>
            <details v-if="moments && tools" class="tool-details">
              <summary><Info class="size-3.5" />{{ t('reader.info') }}</summary>
              <p class="px-3 py-2 text-xs">{{ sourcePath?.split(/[\\/]/).pop() }} · {{ t(`summary.format.${savedFormat}`) }}</p>
              <TranscriptionDeviceStatus />
            </details>
            <button
              @click="promptOpen = true"
              @keydown.space.stop.prevent="promptOpen = true"
            >
              <Pencil class="w-3.5 h-3.5" aria-hidden="true" />
              {{ t('summary.editPrompt') }}
              ·
              {{
                t(
                  `summary.format.${settings.settings.summary.format ?? 'meeting'}`,
                )
              }}
            </button>
            <button
              ref="clearTrigger" type="button" data-testid="clear-summary"
              :disabled="clearBusy"
              @keydown.tab.exact="dismissTools" @click="toggleClear(true)">
              <Trash2 class="size-3.5" aria-hidden="true" />
              {{ t('summary.clear') }}
            </button>
          </div>
          <div
v-else role="group" :aria-label="t('summary.clearTitle')"
            class="flex w-full flex-wrap items-center gap-3 rounded-xl border border-danger/25 bg-danger/5 p-3 text-sm"
            @keydown.esc.stop.prevent="toggleClear(false)">
            <div class="min-w-0 flex-1 basis-64">
              <p class="font-semibold">{{ t('summary.clearTitle') }}</p>
              <p class="truncate" :title="store.summary?.path">{{ store.summary?.path.split(/[\\/]/).pop() }}</p>
              <p class="text-xs leading-relaxed text-fg/70">{{ t('summary.clearHint') }}</p>
              <p v-if="store.discardFailed" role="alert" class="text-danger" data-testid="clear-failed">{{ t('summary.clearFailed') }}</p>
            </div>
            <button
ref="cancelClear" type="button" data-testid="cancel-clear"
              class="rounded-lg border border-fg/15 px-3 py-2" :disabled="store.discarding"
              @click="toggleClear(false)">{{ t('summary.cancel') }}</button>
            <button
type="button" data-testid="confirm-clear" :disabled="clearBusy"
              class="rounded-lg bg-danger/15 px-3 py-2 font-semibold text-danger hover:bg-danger/25 disabled:opacity-50"
              @click="clearSaved">{{ t(store.discarding ? 'summary.clearing' : 'summary.clearConfirm') }}</button>
          </div>
          <p v-if="optionsError" role="alert" class="text-xs text-danger">
            {{ optionsError }}
          </p>
          <div
            v-if="store.error"
            role="alert"
            class="rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-sm leading-relaxed"
          >
            <p class="font-semibold text-fg/90">{{ t('summary.previousShown') }}</p>
            <p class="mt-1 text-fg/65">{{ displayError }}</p>
          </div>
        </div>

        <p
          v-if="(store.summary?.omitted_uncertain_claims ?? 0) > 0"
          data-testid="summary-omission"
          role="status"
          class="px-5 py-3 text-sm leading-relaxed text-fg/70 bg-warning/10 border-b border-warning/20"
        >
          {{ t('summary.omission', { count: store.summary?.omitted_uncertain_claims ?? 0 }) }}
        </p>
        <p
          v-if="store.isStale"
          class="px-3 py-2 text-[11px] text-amber-500/90 bg-amber-500/10 border-b border-amber-500/20"
        >
          {{ t('summary.stale') }}
        </p>

        <div
          class="summary-scroll shrink-0 px-4 py-5"
          :class="reading ? 'summary-reading' : 'bg-inset/[0.08]'"
        >
          <div
            class="mx-auto"
            :class="
              reading ? 'max-w-[64rem] space-y-7' : 'max-w-[46rem] space-y-4'
            "
          >
            <template
              v-for="(section, index) in sections"
              :key="`${store.summary?.created_at}-${index}`"
            >
              <details
                v-if="
                  !moments && savedFormat === 'meeting' &&
                  section.kind === 'topics' &&
                  sections.some((item) => item.kind !== 'topics' && item.nodes.length > 0)
                "
                class="summary-card group"
                :data-kind="section.kind"
                :open="savedFormat === 'meeting' && savedDetail === 'detailed'"
              >
                <summary
                  class="flex items-center gap-2 p-4 cursor-pointer list-none text-sm font-semibold text-fg/85 focus-visible:outline focus-visible:outline-accent rounded-2xl"
                >
                  <List
                    class="w-4 h-4 text-fg/45 shrink-0"
                    aria-hidden="true"
                  />
                  <span class="flex-1">{{ section.title }}</span>
                  <span
                    class="text-[11px] font-normal text-fg/45 group-open:hidden"
                    >{{ t('summary.showDetails') }}</span
                  >
                  <ChevronDown
                    class="w-4 h-4 text-fg/45 group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div class="px-4 pb-4">
                  <SummarySectionBody
                    :nodes="section.nodes"
                    :show-timestamps="canSeek"
                    @seek="seek"
                  />
                </div>
              </details>
              <section
                v-else
                :data-kind="section.kind" class="summary-card p-4"
                :class="{
                  'border-accent/20 bg-accent/[0.04]':
                    section.kind === 'overview',
                }"
              >
                <h3
                  v-if="section.title && (!moments || section.kind !== 'overview' || index !== 0)"
                  class="flex items-center gap-2 font-semibold text-fg/95 mb-3"
                  :class="reading ? 'text-[22px]' : 'text-sm'"
                >
                  <component
                    :is="sectionIcon(section.kind)"
                    v-if="!moments || section.kind === 'decisions' || section.kind === 'questions'"
                    class="w-4 h-4 shrink-0"
                    :class="
                      section.kind === 'actions'
                        ? 'text-success'
                        : 'text-accent'
                    "
                    aria-hidden="true"
                  />
                  {{ section.title }}
                </h3>
                <SummarySectionBody
                  :article="!!moments && savedFormat !== 'custom'"
                  :nodes="section.nodes"
                  :show-timestamps="canSeek"
                  @seek="seek"
                />
              </section>
            </template>
            <MeetingTimeline
              v-if="moments"
              :key="store.summary?.path"
              :moments="moments"
              @ask="emit('ask', $event)"
              @seek="seek"
              @transcript="emit('follow', $event)"
            />
            <p
              v-if="showTimestamps && !moments"
              class="text-[11px] leading-relaxed text-fg/40 px-1"
            >
              {{ t('summary.citationHint') }}
            </p>
          </div>
        </div>
      </template>

      <div v-else class="summary-empty">
        <div class="setup-card">
          <p v-if="cleared" role="status" class="mb-4 text-sm text-accent">{{ t('summary.cleared') }}</p>
          <button
            v-if="reselecting" type="button" data-testid="back-to-summary"
            class="mb-5 inline-flex items-center gap-2 text-sm text-accent"
            :disabled="settings.summaryOptionsSaving" @click="backToSummary">
            <ChevronRight class="size-4 rotate-180" aria-hidden="true" />
            {{ t('summary.backToSaved') }}
          </button>
          <div class="setup-heading">
            <span class="setup-icon" aria-hidden="true"><AudioLines /></span>
            <div>
              <h2>{{ t(reselecting ? 'summary.chooseAgain' : reuse ? 'summary.runSummaryOnly' : 'summary.prepare') }}</h2>
              <p v-if="reselecting" class="text-sm">{{ t('summary.savedModel', { model: store.summary?.model ?? '—' }) }}</p>
              <p>{{ t(reselecting ? 'summary.progressKeep' : reuse ? 'summary.empty' : 'summary.setupHelp') }}</p>
            </div>
          </div>

          <div v-if="!reselecting && !transcripts.hasTranscript" class="setup-modes" role="group" :aria-label="t('summary.chooseAction')">
            <button type="button" data-testid="mode-summary" :aria-pressed="!transcriptOnly" @click="transcriptOnly = false">
              <Sparkles aria-hidden="true" />{{ t('summary.run') }}
            </button>
            <button type="button" data-testid="mode-transcript" :aria-pressed="transcriptOnly" @click="transcriptOnly = true">
              {{ t('summary.transcriptOnly') }}
            </button>
          </div>

          <div v-if="showSpeech" class="speech-options">
            <label class="speech-row">
              <AudioLines aria-hidden="true" />
              <span>{{ t('summary.speechModel') }}</span>
              <select
                data-testid="speech-model" :aria-label="t('summary.speechModel')"
                :value="speechModel ?? ''" :disabled="transcripts.isRunning || transcripts.isDownloading"
                @change="speechModel = (($event.target as HTMLSelectElement).value || undefined) as SpeechModel | undefined"
              >
                <option value="">{{ transcripts.hasTranscript ? t('summary.reuse') : t('summary.speechDefault') + ' · ' + (transcripts.choice.model === 'typhoon' ? 'Typhoon Edge' : 'Whisper Turbo') }}</option>
                <option value="whisper">Whisper Turbo</option>
                <option value="typhoon">Typhoon Edge · {{ t('summary.thaiCpu') }}</option>
              </select>
              <ChevronDown aria-hidden="true" />
            </label>
            <TranscriptionDeviceStatus v-if="reuse" class="saved-run" />
            <p v-else-if="transcripts.hasTranscript" role="status" class="px-3 pb-3 text-sm text-amber-600 dark:text-amber-400">
              {{ t('summary.replaceTranscript') }}
            </p>
            <p v-if="transcripts.error" role="alert" class="px-3 pb-2 text-sm text-danger">{{ transcripts.error }}</p>
          </div>
          <div v-if="withSummary" class="setup-options">
            <button v-if="reselecting" type="button" data-testid="change-provider" @click="settings.openSettings('ai')">
              <SlidersHorizontal aria-hidden="true" />
              <span>{{ t('summary.changeProvider') }}</span>
              <bdi class="setup-value truncate">{{ providerHost }}</bdi>
              <ChevronRight aria-hidden="true" />
            </button>
            <button
              type="button" data-testid="choose-summary-format" aria-haspopup="dialog"
              :title="t('summary.editPrompt')" @click="promptOpen = true">
              <SlidersHorizontal aria-hidden="true" />
              <span>{{ t('summary.formatLabel') }}</span>
              <span class="setup-value">{{ t(`summary.format.${settings.settings.summary.format ?? 'meeting'}`) }}</span>
              <ChevronRight aria-hidden="true" />
            </button>
            <button
              ref="modelTrigger"
              type="button" data-testid="choose-summary-model"
              :aria-expanded="modelsOpen"
              :disabled="settings.summaryOptionsSaving"
              @keydown.esc="closeModels"
              @click="modelsOpen ? closeModels() : loadModels()">
              <Cpu aria-hidden="true" />
              <span>{{ t('summary.summaryModel') }}</span>
              <span class="setup-value truncate">{{ selectedModel || '—' }}</span>
              <ChevronDown aria-hidden="true" :class="{ 'rotate-180': modelsOpen }" />
            </button>
          </div>
          <div
            v-if="withSummary && modelsOpen"
            class="mt-2 rounded-xl border border-fg/15 p-2 text-base"
            role="group" :aria-label="t('summary.summaryModel')" @keydown.esc.stop="closeModels">
            <p v-if="loadingModels" role="status" class="p-3">{{ t('summary.loadingModels') }}</p>
            <template v-else>
              <p v-if="modelError" role="alert" data-testid="model-error" class="p-3 text-danger">{{ modelError }}</p>
              <button v-if="!models.length" class="px-3 py-2 text-accent" @click="loadModels">
                {{ t('library.retry') }}
              </button>
              <template v-else>
                <p class="px-3 py-2 text-sm text-fg/70">{{ t(reselecting ? 'summary.modelOnConfirm' : 'summary.modelDefault') }}</p>
                <div class="max-h-56 overflow-y-auto">
                  <button
                    v-for="name in models" :key="name" type="button"
                    :data-testid="'model-' + name"
                    :aria-pressed="name === selectedModel"
                    :disabled="settings.summaryOptionsSaving"
                    class="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-accent/5 aria-pressed:bg-accent/10 aria-pressed:text-accent"
                    @click="chooseModel(name)">
                    <span class="break-all">{{ name }}</span>
                    <CircleCheck v-if="name === selectedModel" class="size-5 shrink-0" aria-hidden="true" />
                  </button>
                </div>
              </template>
            </template>
          </div>

          <p class="setup-privacy" aria-live="polite">
            <ShieldCheck aria-hidden="true" />
            <span v-if="!withSummary">{{ t('summary.transcriptDescription') }}</span>
            <span v-else-if="remote">
              {{ t(reselecting || transcripts.hasTranscript ? 'summary.remoteExisting' : 'summary.remoteChained') }}
              <bdi class="block">{{ providerHost }}</bdi>
            </span>
            <span v-else>{{ t('summary.localNote') }}</span>
          </p>
          <SpeechInstaller
            v-if="needsDownload || (showSpeech && !reuse && transcripts.isDownloading)"
            :only="edge ? 'typhoon' : 'whisper'"
          />
          <button
            v-else-if="withSummary" type="button" class="setup-start" data-testid="start-summary"
            :disabled="settings.summaryOptionsSaving || chat.isRunning || transcripts.isRunning || (reselecting && (loadingModels || !selectedModel || blocked))"
            @click="startSummary">
            {{ t(reselecting ? 'summary.confirmAgain' : reuse ? 'summary.startSummary' : transcripts.hasTranscript ? 'summary.redoBoth' : 'summary.startBoth') }}
            <ArrowRight aria-hidden="true" />
          </button>
          <button
            v-else type="button" class="setup-start" data-testid="start-transcript"
            :disabled="transcripts.isRunning" @click="transcribeOnly">
            {{ t('summary.startTranscript') }} <ArrowRight aria-hidden="true" />
          </button>

          <div
            v-if="store.error"
            role="alert" class="mt-4 text-sm text-danger break-words"
          >
            <p>{{ displayError }}</p>
            <p v-if="errorHint" class="mt-1 text-fg/45">{{ errorHint }}</p>
            <button
              v-if="store.apiKeyRejected"
              class="mt-1.5 text-accent hover:underline"
              @click="settings.openSettings('ai')"
            >
              {{ t('summary.fixApiKey') }}
            </button>

            <!-- Whatever arrived before it failed is still worth reading. -->
            <div
              v-if="store.streamed"
              class="mt-2 max-h-40 overflow-y-auto text-left text-fg/55 whitespace-pre-wrap"
            >
              {{ store.streamed }}
            </div>
          </div>
        </div>
      </div>
      <slot :scroll-element="scrollElement" />
    </div>
  </div>
  <SummaryPromptEditor :open="promptOpen" @close="promptOpen = false" />
</template>

<script setup lang="ts">
import SpeechInstaller from '@/components/transcript/SpeechInstaller.vue';
import { computed, ref, watch, nextTick } from 'vue';
import { useChatStore } from '@/stores/chatStore';
import { useLibraryStore } from '@/stores/libraryStore';
import {
  Info,
  Pin,
  Check,
  Copy,
  FileAudio,
  Cpu,
  ArrowRight,
  AudioLines,
  SlidersHorizontal,
  ChevronRight,
  ShieldCheck,
  RefreshCw,
  Sparkles,
  Maximize2,
  Minimize2,
  List,
  ChevronDown,
  CircleCheck,
  CircleHelp,
  AlignLeft,
  Clock,
  Pencil,
  Trash2,
} from '@lucide/vue';
import { summaryService } from '@/services/summaryService';
import SummarySectionBody from './SummarySectionBody.vue';
import SummaryPromptEditor from './SummaryPromptEditor.vue';
import AudioJobProgress from './AudioJobProgress.vue';
import SummaryProgress from './SummaryProgress.vue';
import { useSummaryStore } from '@/stores/summaryStore';
import { useTranscriptStore, type SpeechModel } from '@/stores/transcriptStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useI18n } from '@/composables/useI18n';
import {
  groupSummarySections,
  summaryForCopy,
  type SummarySection,
} from '@/utils/summaryMarkdown';
import { providerHost as hostFor, providerIsRemote } from '@/utils/providerLocation';

import TranscriptionDeviceStatus from './TranscriptionDeviceStatus.vue';
import MeetingTimeline from './MeetingTimeline.vue';
import type { Moment } from '@/utils/meetingReader';
const props = defineProps<{ expanded?: boolean; reading?: boolean; moments?: Moment[]; article?: SummarySection[]; tools?: boolean }>();
const canSeek = computed(() => showTimestamps.value && (!props.moments || (!transcripts.captionSource && !store.isStale)));
function seek(seconds: number) {
  if (props.moments) emit('seek',seconds);
  else store.jumpTo(seconds);
}
const copyTrigger = ref<HTMLButtonElement>();
watch(() => props.tools, async (show) => {
  if (!show) return;
  await nextTick();
  copyTrigger.value?.focus({ preventScroll: true });
});
const emit = defineEmits<{
  (e: 'close-tools'): void;
  (e: 'goto-transcript'): void;
  (e: 'ask', item: Moment): void;
  (e: 'seek', seconds: number): void;
  (e: 'follow', seconds: number): void;
  (e: 'toggle-reading'): void;
}>();

const store = useSummaryStore();
const chat = useChatStore();
const scrollElement = ref<HTMLElement | null>(null);
watch(() => store.isRunning, async (running) => {
  if (!running) return;
  await nextTick();
  if (scrollElement.value) scrollElement.value.scrollTop = 0;
});
const transcripts = useTranscriptStore();
const settings = useSettingsStore();
const player = usePlayerStore();
const { t } = useI18n();

const PULL_COMMAND = 'ollama pull qwen3:30b-instruct';

const copied = ref(false);
const promptOpen = ref(false);
const transcriptOnly = ref(false);
const reselecting = ref(false);
const confirmClear = ref(false);
const cleared = ref(false);
const clearTrigger = ref<HTMLButtonElement | null>(null);
const cancelClear = ref<HTMLButtonElement | null>(null);
const clearBusy = computed(() => chat.isRunning || transcripts.isRunning || store.isRunning || store.discarding);
const sourcePath = computed(() => transcripts.captionSource?.path ?? player.mediaInfo?.path);
const library = useLibraryStore();
const recording = computed(() => library.snapshot.recordings.find(r => r.path === sourcePath.value));
function dismissTools(event?: Event) {
  if (!props.tools || store.discarding) return;
  event?.stopPropagation();
  event?.preventDefault();
  confirmClear.value = false;
  emit('close-tools');
}
async function togglePin() {
  const item = recording.value;
  if (!item) return;
  const saved = await library.apply({ type: 'set_pin', id: item.id, pinned: !item.pinned });
  if (saved && item.id === recording.value?.id) dismissTools();
}
watch([sourcePath, () => store.summary, () => store.isRunning], () => {
  confirmClear.value = false;
  cleared.value = false;
});
async function toggleClear(open: boolean) {
  if (store.discarding) return;
  confirmClear.value = open;
  await nextTick();
  (open ? cancelClear : clearTrigger).value?.focus();
}
async function clearSaved() {
  if (!confirmClear.value || clearBusy.value) return;
  const path = sourcePath.value;
  await store.discard();
  cleared.value = path === sourcePath.value && !store.summary;
}
const againTrigger = ref<HTMLButtonElement | null>(null);
const draftModel = ref('');
const blocked = ref(false);
const selectedModel = computed(() => draftModel.value || settings.settings.summary.model);
const speechModel = ref<SpeechModel>();
const showSpeech = computed(() => !reselecting.value && !transcripts.captionSource);
const reuse = computed(() => transcripts.hasTranscript && !speechModel.value);
const edge = computed(() => (speechModel.value ?? transcripts.choice.model) === 'typhoon');
const needsDownload = computed(() => showSpeech.value && !reuse.value && transcripts.engine &&
  !(edge.value ? transcripts.engine.typhoon_ready : transcripts.engine.ready));
watch([sourcePath, () => transcripts.transcript], () => { speechModel.value = undefined; });
const withSummary = computed(() => reselecting.value || transcripts.hasTranscript || !transcriptOnly.value);
watch([() => player.mediaInfo?.path, () => transcripts.captionSource?.path], () => {
  transcriptOnly.value = false;
  reselecting.value = false;
  draftModel.value = '';
});
const modelTrigger = ref<HTMLButtonElement | null>(null);
const modelsOpen = ref(false);
const models = ref<string[]>([]);
const loadingModels = ref(false);
const modelError = ref('');
let modelRequest = 0;
watch([
  () => player.mediaInfo?.path, withSummary, () => settings.settings.summary.provider,
  () => settings.settings.summary.base_url, () => store.credentialRevision, () => store.isRunning,
], () => {
  modelRequest++;
  loadingModels.value = false;
  blocked.value = false;
  modelsOpen.value = false;
  draftModel.value = '';
  if (reselecting.value && !store.isRunning) void loadModels();
});
function closeModels() {
  modelRequest++;
  loadingModels.value = false;
  modelsOpen.value = false;
  void nextTick(() => modelTrigger.value?.focus());
}
async function loadModels() {
  const request = ++modelRequest;
  modelsOpen.value = true;
  loadingModels.value = true;
  blocked.value = false;
  modelError.value = '';
  models.value = [];
  try {
    const names = await summaryService.probe();
    if (request !== modelRequest) return;
    models.value = [...new Set(names.map(name => name.trim()).filter(Boolean))];
    if (!models.value.length) modelError.value = t('summary.noModels');
    if (reselecting.value && models.value.length && !models.value.includes(selectedModel.value)) {
      blocked.value = true;
      modelError.value = t('summary.selectAvailable');
    }
  } catch (error) {
    if (request !== modelRequest) return;
    const message = String((error as { details?: string })?.details ?? error);
    blocked.value = message.includes('API key was rejected') || message.includes('keychain');
    modelError.value = message.includes('keychain') ? t('settings.access')
      : message.includes('API key was rejected') && settings.settings.summary.provider === 'deepseek'
        ? t('settings.rejected') : t('summary.modelsFailed');
  } finally {
    if (request === modelRequest) loadingModels.value = false;
  }
}
async function chooseModel(model: string) {
  if (settings.summaryOptionsSaving) return;
  if (reselecting.value) {
    draftModel.value = model;
    blocked.value = false;
    modelError.value = '';
    return closeModels();
  }
  if (model === settings.settings.summary.model) return closeModels();
  modelError.value = '';
  if (!await settings.saveSummaryOptions({ model })) {
    modelError.value = t('summary.optionsSaveError');
    return;
  }
  closeModels();
  await store.refreshStatus();
}
const optionsError = ref('');
const showTimestamps = computed(
  () => settings.settings.general.show_summary_timestamps === true,
);
async function toggleTimestamps() {
  if (settings.summaryOptionsSaving) return;
  optionsError.value = '';
  if (
    !(await settings.saveSummaryOptions({
      showTimestamps: !showTimestamps.value,
    }))
  )
    optionsError.value = t('summary.optionsSaveError');
}
const hasMedia = computed(() => player.mediaInfo !== null || !!transcripts.captionSource);
const isOllama = computed(
  () =>
    (store.status?.provider ?? settings.settings.summary.provider) === 'ollama',
);
const displayError = computed(() => {
  const error = store.error ?? '';
  if (error.includes('a factual block has no source citation') ||
      error.includes('unsupported citation [') || error.includes('no supported summary returned')) {
    return t('summary.citationFailed');
  }
  const boundedErrors = {
    summary_work_limit: 'summary.workLimit',
    summary_gateway_invalid_sources: 'summary.gatewayInvalidSources',
    summary_review_unstable: 'summary.reviewUnstable',
    summary_review_invalid: 'summary.reviewInvalid',
    summary_layout_unsupported: 'summary.layoutUnsupportedParts',
    summary_part_layout_invalid: 'summary.partLayoutInvalid',
    summary_no_supported_content: 'summary.noSupportedContent',
  } as const;
  if (Object.hasOwn(boundedErrors, error))
    return t(boundedErrors[error as keyof typeof boundedErrors]);
  if (error === 'unsupported_summary_layout') return t('summary.unsupportedLayout');
  if (error === 'summary_output_limit' || error.includes('reached the output limit'))
    return t('summary.outputLimit');
  if (error === 'summary_context_limit' || error.includes('context budget'))
    return t('summary.contextLimit');
  if (error.includes('ended before completion')) return t('summary.incomplete');
  return error;
});
defineExpose({ copySummary: () => copy(displayMarkdown.value), copied, reselecting });
const savedFormat = computed(() => store.summary?.format ?? 'meeting');
const savedDetail = computed(() => store.summary?.meeting_detail ?? 'standard');
const displayMarkdown = computed(() => summaryForCopy(
  store.summary?.markdown ?? '', showTimestamps.value,
));
const sections = computed(() =>
  props.article ?? groupSummarySections(
    displayMarkdown.value,
    transcripts.transcript?.path === store.summary?.path
      ? transcripts.transcript?.segments ?? [] : [],
  ),
);
function sectionIcon(kind: SummarySection['kind']) {
  return {
    overview: AlignLeft,
    decisions: CircleCheck,
    actions: List,
    topics: List,
    questions: CircleHelp,
    other: AlignLeft,
  }[kind];
}

const destination = computed(() => reselecting.value
  ? settings.settings.summary.base_url : store.status?.base_url ?? settings.settings.summary.base_url);
const providerHost = computed(() => hostFor(destination.value));
const remote = computed(() => reselecting.value ? providerIsRemote(destination.value)
  : store.status?.remote ?? providerIsRemote(destination.value));

const stageLabel = computed(() => {
  const total = Math.max(1, store.mapTotal);
  const done = Math.min(total, Math.max(1, store.mapped + 1));
  switch (store.stage) {
    case 'writing_parts':
      return t('summary.writingParts', { done, total });
    case 'checking_consistency':
      return t('summary.checkingConsistency', { done, total });
    case 'replacing_parts':
      return t('summary.replacingParts');
    case 'assembling_summary':
      return t('summary.assemblingParts');
    case 'reducing':
      return t('summary.reducing', { done: store.mapped + 1, total: store.mapTotal });
    case 'writing_summary':
      return t('summary.writingDirect');
    case 'checking_references':
      return t('summary.checkingReferences');
    case 'checking':
      return t('summary.checking');
    case 'extracting':
      return t('summary.extracting');
    case 'transcribing':
      return t('summary.transcribing');
    case 'mapping':
      // A transcript small enough for one pass never shows a section count.
      return store.mapTotal > 1
        ? t('summary.mapping', {
            done: store.mapped + 1,
            total: store.mapTotal,
          })
        : t('summary.summarising');
    case 'reviewing':
      return t('summary.reviewing');
    case 'extracting_evidence':
      return t('summary.extractingEvidence');
    case 'checking_evidence':
      return t('summary.checkingEvidence');
    case 'composing_summary':
      return t('summary.composingSummary');
    default:
      return t('summary.summarising');
  }
});

/// The two failures worth spelling out, since both have a one-line fix.
const errorHint = computed(() => {
  const message = store.error ?? '';
  if (message.includes('Could not reach')) {
    return t(
      isOllama.value
        ? 'summary.hintUnreachable'
        : 'summary.hintRemoteUnreachable',
    );
  }
  if (message.includes('took too long')) return t('summary.hintSlow');
  if (message.includes('not available on this server')) {
    return t(isOllama.value ? 'summary.hintModel' : 'summary.hintRemoteModel', {
      model: store.status?.model ?? '',
    });
  }
  return null;
});

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    window.setTimeout(() => (copied.value = false), 1500);
  } catch (e) {
    console.error('Failed to copy:', e);
  }
}

/// Keep the last result until a checked replacement arrives. The transcript
/// is never redone for a second opinion.
function regenerate() {
  if (chat.isRunning || transcripts.isRunning) return;
  reselecting.value = true;
  draftModel.value = '';
  if (scrollElement.value) scrollElement.value.scrollTop = 0;
  void loadModels();
}

function backToSummary() {
  closeModels();
  reselecting.value = false;
  draftModel.value = '';
  void nextTick(() => againTrigger.value?.focus());
}

async function startSummary() {
  if (chat.isRunning || store.isRunning || transcripts.isRunning || settings.summaryOptionsSaving) return;
  if (!reselecting.value) return store.transcribeAndSummarise(speechModel.value);
  if (!selectedModel.value || loadingModels.value || blocked.value) return;
  const request = modelRequest;
  const model = selectedModel.value;
  if (model !== settings.settings.summary.model) {
    if (!await settings.saveSummaryOptions({ model })) {
      modelError.value = t('summary.optionsSaveError');
      modelsOpen.value = true;
      return;
    }
    void store.refreshStatus();
  }
  if (request !== modelRequest || !reselecting.value || chat.isRunning || transcripts.isRunning) return;
  reselecting.value = false;
  draftModel.value = '';
  closeModels();
  await store.summarise();
}

function transcribeOnly() {
  emit('goto-transcript');
  void transcripts.generate(speechModel.value);
}
</script>

<style scoped>
.summary-toolbar-reading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 16px;
  padding: 24px 40px 16px;
}
.summary-toolbar-reading .summary-model-row {
  display: contents;
}
.summary-toolbar-reading .summary-actions {
  margin: 0;
}
.summary-reading {
  padding: 32px 40px;
}
.summary-reading .summary-card {
  border: 0;
  background: transparent;
  border-radius: 0;
  padding: 0;
}
.summary-reading :deep(.summary-bullet) {
  width: 7px;
  height: 7px;
  background: rgb(var(--velo-accent));
}
.summary-reading details > summary {
  padding: 12px 0;
}
.summary-reading details > div {
  padding: 0 0 12px;
}
.summary-empty {
  container-type: inline-size;
  display: flex;
  flex: 1 0 auto;
  padding: 14px var(--reader-gutter) 28px;
}
.setup-card {
  @apply w-full max-w-[750px] rounded-2xl border border-fg/10 bg-fg/[.022] text-fg;
  margin: 0 auto auto;
  padding: clamp(16px, 3cqw, 24px);
  box-shadow: 0 6px 24px rgb(15 23 42 / 0.07);
  overflow-wrap: anywhere;
  font-size: 15px;
}
.setup-heading {
  @apply mb-5 flex items-center gap-4;
}
.setup-icon {
  @apply grid size-12 shrink-0 place-items-center rounded-xl bg-fg/5 text-fg;
}
.setup-icon svg { width: 58%; height: 58%; }
.setup-heading h2 {
  @apply font-semibold tracking-tight;
  font-size: 22px;
  line-height: 1.4;
}
.setup-heading p { @apply mt-1 text-fg/65; }
.setup-card button {
  @apply transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50;
}
.setup-modes {
  @apply grid grid-cols-2 gap-1 rounded-2xl bg-fg/[0.065] p-1;
}
.setup-modes button {
  @apply flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 font-semibold text-fg/75 hover:text-accent;
}
.setup-modes button[aria-pressed="true"] {
  @apply bg-surface text-fg shadow-sm;
}
.setup-modes svg, .setup-start svg { @apply size-5 shrink-0; }
.speech-options { @apply mt-4 rounded-xl bg-fg/5; }
.speech-row {
  @apply grid items-center gap-3 px-3 py-3 font-semibold;
  grid-template-columns: 22px auto minmax(0, 1fr) 20px;
}
.speech-row svg { @apply size-5 text-fg/60; }
.speech-row svg:last-child { pointer-events: none; grid-area: 1 / 4; }
.speech-row select {
  @apply appearance-none bg-transparent cursor-pointer font-normal text-right truncate rounded-md focus-visible:outline-accent;
  grid-area: 1 / 3 / 2 / 5;
  padding: 4px 32px 4px 0;
  min-width: 0;
}
.speech-row option { @apply bg-surface text-fg; }
.speech-options .saved-run { @apply gap-x-3 border-0 bg-transparent px-3 pt-0 pb-3; }
.speech-options + .setup-options { margin-top: 10px; border-top: none; }
@container (max-width: 490px) {
  .speech-row { grid-template-columns: 20px 1fr 20px; gap: 4px 8px; }
  .speech-row select { grid-area: 2 / 2 / 3 / 4; text-align: left; }
  .speech-row svg:last-child { grid-area: 2 / 3; }
}
.setup-options { @apply mt-4 divide-y divide-fg/10 border-y border-fg/10; }
.setup-options button {
  @apply grid min-h-[54px] w-full items-center gap-3 px-3 py-3 text-left font-semibold hover:bg-accent/5;
  grid-template-columns: 22px auto minmax(0, 1fr) 20px;
}
.setup-options svg, .setup-privacy svg { @apply size-5 shrink-0 text-fg/60; }
.setup-options svg:last-child { @apply size-6; }
.setup-value { @apply text-right font-normal text-fg/85; }
.setup-privacy {
  @apply my-5 flex items-center gap-3 px-3 text-fg/80;
  font-size: 0.93em;
}
.setup-start {
  @apply flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-fg px-4 py-2 font-medium text-surface hover:opacity-90;
  font-size: 15px;
}
@container (max-width: 640px) {
  .setup-card { padding: 18px; border-radius: 16px; font-size: 15px; }
  .setup-heading { gap: 14px; margin-bottom: 20px; }
  .setup-heading h2 { font-size: 23px; }
  .setup-icon { width: 50px; height: 50px; border-radius: 13px; }
  .setup-modes button { min-height: 44px; gap: 6px; padding: 8px; }
  .setup-modes svg, .setup-start svg { width: 20px; height: 20px; }
  .setup-options { margin-top: 16px; }
  .setup-options button { min-height: 54px; grid-template-columns: 22px auto minmax(0, 1fr) 18px; }
  .setup-options button, .setup-privacy { gap: 10px; padding-inline: 2px; }
  .setup-options button svg, .setup-privacy svg { width: 22px; height: 22px; }
  .setup-privacy { margin-block: 20px; }
  .setup-start { min-height: 44px; }
}
@container (max-width: 390px) {
  .setup-modes { grid-template-columns: 1fr; }
  .setup-options button { grid-template-columns: 22px minmax(0, 1fr) 20px; row-gap: 2px; }
  .setup-value { grid-column: 2; text-align: left; }
  .setup-options svg { grid-row: 1 / 3; }
  .setup-options svg:last-child { grid-column: 3; }
}
@media (max-height: 550px) {
  .summary-toolbar {
    padding: 8px 16px;
  }
  .summary-model-row,
  .summary-toolbar-reading .summary-model-row {
    display: none;
  }
  .summary-toolbar-reading {
    padding: 8px 16px;
  }
  .summary-reading {
    padding: 16px 24px;
  }
  .summary-actions {
    flex-wrap: nowrap;
    overflow-x: auto;
    margin-top: 0;
  }
  .summary-actions button {
    flex-shrink: 0;
  }
  .summary-scroll {
    min-height: 160px;
  }
  .summary-empty {
    padding: 12px 24px;
  }
}
.summary-actions button {
  @apply inline-flex items-center gap-1.5 rounded-lg border border-fg/10 bg-fg/[0.03] px-2.5 py-2 text-xs text-fg/70 transition-colors hover:bg-fg/[0.08] hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent;
}
.summary-card {
  @apply rounded-2xl border border-fg/[0.08] bg-surface;
}
summary::-webkit-details-marker {
  display: none;
}
.article { scrollbar-gutter: stable both-edges; }
.article .summary-reading,.article .summary-toolbar-reading{width:100%;max-width:none;margin:0 auto;padding:0 var(--reader-pad) 16px;overflow-wrap:anywhere}
.article .summary-toolbar-reading{gap:8px;margin-bottom:16px}
.tools-backdrop {
  position: fixed;
  inset: 0;
  z-index: 11;
}
.article .tools-popup {
  position: fixed;
  z-index: 12;
  right: 16px;
  top: calc(var(--reader-bar) - 2px);
  width: min(300px, calc(100vw - 32px));
  max-height: calc(100vh - var(--reader-bar) - 12px);
  overflow: auto;
  overscroll-behavior: contain;
  padding: 6px;
  background: rgb(var(--reader-box));
  border: 1px solid rgb(var(--velo-fg)/.12);
  border-radius: 16px;
  box-shadow: 0 10px 30px #0003;
}
.tools-popup .summary-actions {
  flex-direction: column;
  width: 100%;
  min-width: 0;
  gap: 1px;
  overflow: visible;
}
.tools-popup .summary-actions button, .tool-details summary {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: 10px;
  color: rgb(var(--velo-fg)/.9);
  font-size: 14px;
  text-align: start;
}
.tools-popup .summary-actions button:hover, .tool-details summary:hover {
  background: rgb(var(--velo-fg)/.08);
}
.tools-popup .summary-actions button:focus-visible { outline-offset: -2px; }
.tools-popup .summary-actions button:last-child { color: rgb(var(--velo-danger)); }
.article .summary-card{font-size:15px;line-height:1.75}
.article [data-kind=overview]{font-size:15.5px;text-wrap:pretty}
.article :is([data-kind=questions], [data-kind=decisions]){border-left:3px solid rgb(var(--velo-accent));padding-left:16px}
.article .summary-card:is([data-kind=questions], [data-kind=decisions]) h3{font-size:14px;color:rgb(var(--velo-accent));margin-bottom:3px}
.article [data-kind=topics] :deep(.summary-body>div:has(h4)){margin-top:16px}
.article [data-kind=topics] :deep(.summary-body>div:first-child){margin-top:0}
.article [data-kind=topics] :deep(h4){font-size:15px;line-height:1.6;color:rgb(var(--velo-fg))}
.article [data-kind=topics] :deep(.summary-body>div+p){margin-top:4px}
.article .summary-card :deep(.summary-body){color:rgb(var(--velo-fg)/.87)}
.article .summary-card :deep(.summary-body>p:first-child){margin-top:0}
.article .summary-card:not([data-kind=actions]) :deep(.summary-body>p+p){margin-top:12px}
.article .summary-card h3{font-size:17px;font-weight:610;margin:0 0 8px;line-height:1.55}
.article .summary-card :deep(.summary-bullet){display:none}
.article .summary-card :deep(.summary-body){font-size:inherit;line-height:inherit}
.article .summary-card :deep(.summary-body>div){margin-top:6px}
.article [data-kind=actions] :deep(.summary-body>.work-row){border-top:1px solid rgb(var(--velo-fg)/.1);padding:9px 0;margin:0;font-size:14px}

.article .summary-card :deep(.summary-body .whitespace-pre-wrap),
.article .summary-card :deep(.summary-body .select-none){display:inline}
.article .summary-card :deep(.summary-body .select-none button){margin-left:5px}
.article .summary-card :deep(.summary-body .select-none svg){display:inline}
.article .summary-card :deep(.summary-body .select-none button){min-height:20px;padding:1px 7px;border:none;line-height:1.1;font-size:11.5px;font-family:inherit;font-weight:500;font-variant-numeric:tabular-nums;background:rgb(var(--velo-accent)/.12)}
.article .summary-card :deep(table){font-size:14px}
.article .summary-card :deep(td){min-width:80px}
.article .summary-reading>div>*+*{margin-top:20px}
.article .summary-card :deep(.summary-body .select-none button:hover){box-shadow:0 0 0 1px currentColor}
.article .summary-card :deep(.summary-body .select-none svg){fill:currentColor;stroke-width:1}
.article .summary-card :deep(strong){font-weight:610;color:rgb(var(--velo-fg))}
.article .summary-reading>div>[data-kind=decisions]{margin:19px 0 22px}
</style>
