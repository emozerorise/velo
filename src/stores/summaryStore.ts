import { recordModel } from '@/utils/summaryModelHistory';
import { stageClock, type Estimate } from '@/utils/stageTiming';
import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { listen } from '@tauri-apps/api/event';
import { summaryService } from '@/services/summaryService';
import { usePlayerStore } from './playerStore';
import { useTranscriptStore, type SpeechModel } from './transcriptStore';
import type {
  ChainStage,
  Summary,
  SummaryDelta,
  SummaryFailure,
  SummaryProgress,
  SummaryStatus,
} from '@/types/summary';
import type { Transcript, TranscriptError } from '@/types/transcript';

/** The language of the summary, which is not the app's UI language. */
export const SUMMARY_LANGUAGES = [
  { code: 'auto', key: 'summary.lang.auto' },
  { code: 'th', key: 'summary.lang.th' },
  { code: 'en', key: 'summary.lang.en' },
] as const;

/** Ordered, so the panel can say "step 3 of 4" without hardcoding it twice. */
const CHAIN_STEPS: ChainStage[] = [
  'checking',
  'extracting',
  'transcribing',
  'mapping',
];

function errorMessage(value: unknown): string {
  if (
    typeof value === 'object' &&
    value !== null &&
    'details' in value &&
    typeof value.details === 'string'
  ) {
    return value.details;
  }
  return String(value);
}

export const useSummaryStore = defineStore('summary', () => {
  const player = usePlayerStore();
  const transcripts = useTranscriptStore();

  const summary = ref<Summary | null>(null);
  const status = ref<SummaryStatus | null>(null);
  const models = ref<string[]>([]);

  const stage = ref<ChainStage | null>(null);
  /** True while a single click is carrying a run through transcription too. */
  const chained = ref(false);
  /** Set the moment the user cancels, so the resulting error stays silent. */
  const cancelling = ref(false);

  /** Legacy streaming events; reviewed jobs publish only the complete result. */
  const streamed = ref('');
  const mapped = ref(0);
  const mapTotal = ref(0);
  const error = ref<string | null>(null);
  const discarding = ref(false);
  const discardFailed = ref(false);
  const credentialRevision = ref(0);

  let unlistenFunctions: (() => void)[] = [];
  let loadGeneration = 0;

  const isRunning = computed(() => stage.value !== null);
  const hasSummary = computed(() => (summary.value?.markdown.length ?? 0) > 0);
  const apiKeyRejected = computed(
    () => error.value?.includes('API key was rejected') ?? false,
  );

  /** A summary made from a transcript that has since been redone. */
  const isStale = computed(() => {
    const current = transcripts.transcript?.segments.length;
    return (
      summary.value !== null &&
      current !== undefined &&
      (summary.value.source_segments !== current ||
        ((summary.value.source_created_at != null || !!transcripts.transcript?.speakers) &&
          summary.value.source_created_at !== (transcripts.transcript?.speakers?.revision ?? transcripts.transcript?.created_at)))
    );
  });

  /** 1-based position in the chained run; 0 when only summarising. */
  const step = computed(() => {
    if (!chained.value || stage.value === null) return 0;
    const at = CHAIN_STEPS.indexOf(
      ['reducing', 'reviewing', 'extracting_evidence', 'checking_evidence', 'composing_summary', 'writing_summary', 'checking_references', 'writing_parts', 'checking_consistency', 'replacing_parts', 'assembling_summary'].includes(stage.value) ? 'mapping' : stage.value === 'naming' ? 'transcribing' : stage.value,
    );
    return at < 0 ? 0 : at + 1;
  });

  /** 0..1, or -1 where the running stage cannot report a fraction. */
  const progress = computed(() => {
    if (stage.value === 'extracting' || stage.value === 'transcribing') {
      return transcripts.progress;
    }
    if (['mapping', 'reducing'].includes(stage.value ?? '') && mapTotal.value > 0) {
      return mapped.value / mapTotal.value;
    }
    return -1;
  });

  // A part count measures only the current pass. The gateway may split it again.
  const measuredProgress = computed(() => stage.value === 'writing_parts' && mapTotal.value > 0
    ? mapped.value / mapTotal.value : progress.value);
  const clock = stageClock();
  const estimate = ref<Estimate | null>(null);

  function currentPath(): string | null {
    return transcripts.captionSource?.path ?? player.mediaInfo?.path ?? null;
  }

  let preflight = 0;
  function resetJob() {
    preflight++;
    estimate.value = clock.sample('', -1);
    stage.value = null;
    chained.value = false;
    cancelling.value = false;
    mapped.value = 0;
    mapTotal.value = 0;
  }

  async function initListeners() {
    cleanupListeners();

    const u1 = await listen<SummaryProgress>(
      'velo://summary-progress',
      (event) => {
        if (event.payload.path !== currentPath()) return;
        stage.value = event.payload.stage;
        mapped.value = event.payload.done;
        mapTotal.value = event.payload.total;
        estimate.value = clock.sample(event.payload.stage + '/' + mapTotal.value, measuredProgress.value);
      },
    );

    const u2 = await listen<SummaryDelta>('velo://summary-delta', (event) => {
      if (event.payload.path !== currentPath()) return;
      streamed.value += event.payload.text;
    });

    const u3 = await listen<Summary>('velo://summary-ready', (event) => {
      if (event.payload.path !== currentPath()) return;
      loadGeneration++;
      summary.value = event.payload;
      if (status.value) recordModel(status.value, event.payload.model);
      streamed.value = '';
      resetJob();
    });

    const u4 = await listen<SummaryFailure>('velo://summary-error', (event) => {
      if (event.payload.path !== currentPath()) return;
      // A cancelled job reports as an error; the user already knows.
      if (!cancelling.value) {
        error.value = event.payload.message;
      } else {
        // Nothing partial is worth keeping from a run the user stopped.
        streamed.value = '';
      }
      resetJob();
    });

    // The chain's own joint. The transcript is saved before this fires, so
    // the summary command can load it straight from disk.
    const u5 = await listen<Transcript>('velo://transcript-ready', (event) => {
      if (!chained.value || event.payload.path !== currentPath()) return;
      // The transcription stage is over. Clearing it hands the run to the
      // summariser, which otherwise sees a job already in flight and stops.
      if (transcripts.reviewVoices && !transcripts.captionSource) {
        resetJob();
        transcripts.speakerReview = { path: event.payload.path, resume: true };
        return;
      }
      stage.value = null;
      void summarise();
    });

    const u6 = await listen<TranscriptError>('velo://transcript-error', (event) => {
      // Transcription failed or was cancelled: never summarise a partial.
      if (chained.value && event.payload.path === currentPath()) resetJob();
    });

    unlistenFunctions = [u1, u2, u3, u4, u5, u6];
    await refreshStatus();
  }

  function cleanupListeners() {
    unlistenFunctions.forEach((unlisten) => unlisten());
    unlistenFunctions = [];
  }

  // While chained, the transcript stages are this run's stages.
  watch(
    () => transcripts.stage,
    (value) => {
      if (chained.value && value) stage.value = value;
    },
  );

  async function refreshStatus() {
    try {
      status.value = await summaryService.status();
    } catch (e) {
      status.value = null;
      console.error('Failed to read summary status:', e);
    }
  }

  async function setApiKey(key: string): Promise<boolean> {
    try {
      await summaryService.setApiKey(key);
      credentialRevision.value++;
      await refreshStatus();
      error.value = null;
      return true;
    } catch (e) {
      error.value = errorMessage(e);
      return false;
    }
  }

  async function clearApiKey(): Promise<boolean> {
    try {
      await summaryService.clearApiKey();
      credentialRevision.value++;
      await refreshStatus();
      error.value = null;
      return true;
    } catch (e) {
      error.value = errorMessage(e);
      return false;
    }
  }

  /** Reachability check that doubles as the model picker's source. */
  async function probe(ticket?: number): Promise<boolean> {
    try {
      const available = await summaryService.probe();
      if (ticket !== undefined && ticket !== preflight) return false;
      models.value = available;
      return true;
    } catch (e) {
      if (ticket !== undefined && ticket !== preflight) return false;
      error.value = errorMessage(e);
      return false;
    }
  }

  async function loadForCurrentMedia() {
    const generation = ++loadGeneration;
    if (stage.value === 'checking') resetJob();
    summary.value = null;
    discardFailed.value = false;
    streamed.value = '';
    error.value = null;

    const path = currentPath();
    if (!path) {
      // Completion events for a closed file are ignored by the path guard.
      resetJob();
      return;
    }

    try {
      const cached = await summaryService.get(path);
      if (generation === loadGeneration && path === currentPath())
        summary.value = cached;
    } catch (e) {
      console.error('Failed to load summary:', e);
    }
  }

  async function summarise() {
    const path = currentPath();
    if (!path || discarding.value || isRunning.value) return;

    error.value = null;
    streamed.value = '';
    cancelling.value = false;
    mapped.value = 0;
    mapTotal.value = 0;
    estimate.value = clock.sample('', -1);
    stage.value = 'mapping';

    try {
      await summaryService.generate(path);
    } catch (e) {
      error.value = errorMessage(e);
      resetJob();
    }
  }

  /// Transcribe if needed, then summarise, from one click.
  ///
  /// The preflight is the point: a stopped Ollama is found in seconds,
  /// rather than after an hour of transcription that cannot be used.
  async function transcribeAndSummarise(model?: SpeechModel) {
    const path = currentPath();
    if (!path || discarding.value || isRunning.value || transcripts.isRunning) return;

    error.value = null;

    if ((transcripts.hasTranscript && !model) || transcripts.captionSource) {
      if (transcripts.reviewVoices && !transcripts.captionSource) transcripts.reviewSpeakers(true);
      else await summarise();
      return;
    }

    stage.value = 'checking';
    const ticket = ++preflight;
    const ready = await probe(ticket);
    if (ticket !== preflight) return;
    if (!ready || path !== currentPath()) return resetJob();

    chained.value = true;
    stage.value = 'extracting';
    await transcripts.generate(model);

    // `generate` swallows its own start-up failures, so confirm it took.
    if (!transcripts.isRunning) resetJob();
  }

  async function cancel() {
    cancelling.value = true;
    const running = stage.value;
    chained.value = false;

    try {
      if (running === 'extracting' || running === 'transcribing' || running === 'naming') {
        await transcripts.cancel();
        resetJob();
      } else if (
        running === 'mapping' ||
        running === 'reducing' ||
        running === 'reviewing' ||
        running === 'extracting_evidence' ||
        running === 'checking_evidence' ||
        running === 'composing_summary' ||
        running === 'writing_summary' ||
        running === 'checking_references' ||
        running === 'writing_parts' ||
        running === 'checking_consistency' ||
        running === 'replacing_parts' ||
        running === 'assembling_summary'
      ) {
        await summaryService.cancel();
      } else {
        resetJob();
      }
    } catch (e) {
      console.error('Failed to cancel:', e);
      resetJob();
    }
  }

  function jumpTo(seconds: number) {
    if (!transcripts.captionSource) player.seekAbsolute(seconds);
  }

  async function discard() {
    const path = currentPath();
    if (!path || summary.value?.path !== path || discarding.value ||
        isRunning.value || transcripts.isRunning) return;

    discarding.value = true;
    discardFailed.value = false;
    const generation = ++loadGeneration;
    try {
      await summaryService.remove(path);
      if (generation === loadGeneration && path === currentPath()) {
        summary.value = null;
        streamed.value = '';
        error.value = null;
      }
    } catch {
      if (generation === loadGeneration && path === currentPath())
        discardFailed.value = true;
    } finally {
      discarding.value = false;
    }
  }

  return {
    summary,
    status,
    models,
    credentialRevision,
    stage,
    chained,
    streamed,
    mapped,
    mapTotal,
    error,
    isRunning,
    hasSummary,
    apiKeyRejected,
    isStale,
    step,
    progress,
    measuredProgress,
    estimate,
    initListeners,
    cleanupListeners,
    refreshStatus,
    setApiKey,
    clearApiKey,
    probe,
    loadForCurrentMedia,
    summarise,
    transcribeAndSummarise,
    cancel,
    discarding,
    discardFailed,
    discard,
    jumpTo,
  };
});
