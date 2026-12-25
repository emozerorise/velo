import { attributedRows, speakerNames } from '@/utils/speakers';
import { defaults } from '@/utils/asr';
import { choose, modeFor, type Profile } from '@/utils/asrProfile';
import { stageClock, type Estimate } from '@/utils/stageTiming';
import { useToast } from '@/composables/useToast';
import { translate } from '@/composables/useI18n';
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { listen } from '@tauri-apps/api/event';
import { transcriptService } from '@/services/transcriptService';
import { usePlayerStore } from './playerStore';
import { usePlaylistStore } from './playlistStore';
import { useSettingsStore } from './settingsStore';
import { useWorkspaceStore } from './workspaceStore';
import type {
  CloudSource,
  ModelProgress,
  TranscriptExecution,
  TranscriptDeviceEvent,
  Transcript,
  TranscriptEngineStatus,
  TranscriptError,
  TranscriptProgress,
  TranscriptStage,
} from '@/types/transcript';

/** Spoken languages worth offering before the full picker exists. This is the
 *  language of the audio, which has nothing to do with the app's own UI
 *  language -- the two are set in different places on purpose. */
export const TRANSCRIPT_LANGUAGES = [
  { code: 'auto', key: 'transcript.lang.auto' },
  { code: 'th-en', key: 'asr.mixed' },
  { code: 'th', key: 'transcript.lang.th' },
  { code: 'en', key: 'transcript.lang.en' },
] as const;

export type SpeechModel = 'whisper' | 'typhoon';

export const useTranscriptStore = defineStore('transcript', () => {
  const player = usePlayerStore();
  const settings = useSettingsStore();

  const workspace = useWorkspaceStore();
  const videoPanelOpen = ref(true);
  const isPanelOpen = computed({
    get: () => workspace.mode === 'reading' || videoPanelOpen.value,
    set: (value: boolean) => {
      videoPanelOpen.value = value;
    },
  });
  const isReadingMode = computed(() => workspace.mode === 'reading');
  const transcript = ref<Transcript | null>(null);
  const reviewVoices = ref(false);
  const speakerReview = ref<{ path: string; resume: boolean } | null>(null);
  const speakerRows = computed(() => attributedRows(transcript.value,
    index => translate('speakers.number', { index })));
  const namedSpeakers = computed(() => speakerNames(transcript.value?.speakers));
  function reviewSpeakers(resume = false) {
    const path = currentPath();
    if (path && !captionSource.value && path === transcript.value?.path)
      speakerReview.value = { path, resume };
  }
  const captionSource = ref<{ path: string; title: string } | null>(null);
  const engine = ref<TranscriptEngineStatus | null>(null);
  // Language and vocabulary live in the persisted settings: the terms an
  // organisation says out loud barely change between meetings, so typing them
  // once should be enough.
  const language = computed({
    get: () => settings.settings.transcript.language,
    set: (value: string) => {
      settings.settings.transcript.language = value;
    },
  });

  const prompt = computed({
    get: () => settings.settings.transcript.prompt,
    set: (value: string) => {
      settings.settings.transcript.prompt = value;
    },
  });

  const execution = ref<TranscriptExecution | null>(null);
  const isRunning = ref(false);
  const stage = ref<TranscriptStage | null>(null);
  const progress = ref(-1);
  const cloud = ref<CloudSource | null>(null);
  const clock = stageClock();
  const estimate = ref<Estimate | null>(null);
  function clearTiming() {
    cloud.value = null;
    estimate.value = clock.sample('', -1);
  }
  const error = ref<string | null>(null);

  // The speech model is downloaded on first use rather than shipped, so the
  // panel has a whole state of its own before it can transcribe anything.
  const isDownloading = ref(false);
  const installing = ref<SpeechModel | null>(null);
  const failedInstall = ref<SpeechModel | null>(null);
  const installStep = ref('');
  let cancelRequested = false;
  const downloaded = ref(0);
  const downloadTotal = ref(0);
  const modelError = ref<string | null>(null);

  let unlistenFunctions: (() => void)[] = [];
  let loadGeneration = 0;

  /// The segment covering the playhead. Segments are ordered and
  /// non-overlapping, so a binary search keeps this cheap at 10Hz.
  const activeIndex = computed(() => {
    const segments = transcript.value?.segments;
    if (!segments || segments.length === 0) return -1;

    const t = player.currentTime;
    let lo = 0;
    let hi = segments.length - 1;
    let found = -1;

    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const seg = segments[mid];
      if (t < seg.start) {
        hi = mid - 1;
      } else {
        found = mid;
        lo = mid + 1;
      }
    }

    return found;
  });

  const hasTranscript = computed(
    () => (transcript.value?.segments.length ?? 0) > 0,
  );

  async function initListeners() {
    cleanupListeners();

    const u1 = await listen<TranscriptProgress>(
      'velo://transcript-progress',
      (event) => {
        if (event.payload.path !== currentPath()) return;
        isRunning.value = true;
        stage.value = event.payload.stage;
        progress.value = event.payload.progress;
        cloud.value =
          stage.value === 'extracting' ? (event.payload.cloud ?? null) : null;
        estimate.value = clock.sample(stage.value, progress.value);
      },
    );

    const u2 = await listen<Transcript>('velo://transcript-ready', (event) => {
      if (event.payload.path === currentPath()) {
        loadGeneration++;
        transcript.value = event.payload;
        if (reviewVoices.value && !speakerReview.value?.resume) reviewSpeakers();
        if (event.payload.run) execution.value = event.payload.run.execution;
      }
      resetJob();
    });

    const u3 = await listen<TranscriptError>(
      'velo://transcript-error',
      (event) => {
        if (event.payload.path === currentPath()) {
          execution.value = transcript.value?.run?.execution ?? null;
          error.value = event.payload.message;
        }
        resetJob();
      },
    );

    const u4 = await listen<ModelProgress>(
      'velo://transcript-model-progress',
      (event) => {
        isDownloading.value = true;
        downloaded.value = event.payload.received;
        downloadTotal.value = event.payload.total;
      },
    );

    const u5 = await listen('velo://transcript-model-ready', () => {
      if (!installing.value) void refreshEngine();
    });

    const u6 = await listen<TranscriptDeviceEvent>(
      'velo://transcript-device',
      (event) => {
        if (event.payload.path !== currentPath()) return;
        execution.value = {
          device: event.payload.device,
          gpu_name: event.payload.gpu_name,
          fallback: event.payload.fallback,
        };
        if (event.payload.fallback) {
          useToast().showToast(
            translate(
              event.payload.fallback === 'no_gpu'
                ? 'transcript.device.noGpu'
                : 'transcript.device.gpuFailed',
            ),
            6000,
            'transcript-device',
          );
        }
      },
    );
    const u7 = await listen<{ path: string; model: string }>(
      'velo://transcript-model-fallback',
      ({ payload }) => {
        if (payload.path !== currentPath()) return;
        fallbackModel.value = payload.model;
        useToast().showToast(
          translate('asr.switched', {
            model:
              payload.model === 'typhoon' ? 'Typhoon Edge' : 'Whisper Turbo',
          }),
          6000,
          'transcript-model',
        );
      },
    );
    unlistenFunctions = [u1, u2, u3, u4, u5, u6, u7];

    await refreshEngine();
  }

  async function refreshEngine() {
    try {
      engine.value = await transcriptService.engineStatus();
      isDownloading.value = !!installing.value || engine.value.downloading;
    } catch (e) {
      console.error('Failed to read transcript engine status:', e);
    }
  }

  const profile = ref<Profile | null>(null);
  const measuring = ref(false);
  const measureError = ref(false);
  let pending: Promise<void> | null = null;
  let stopping = false;
  async function measure(force = false) {
    if (pending) return pending;
    if (isRunning.value || isDownloading.value) return;
    measureError.value = false;
    measuring.value = true;
    stopping = false;
    pending = transcriptService
      .profile(force)
      .then((result) => {
        profile.value = result;
      })
      .catch(() => {
        measureError.value = !stopping;
      })
      .finally(() => {
        measuring.value = false;
        pending = null;
      });
    return pending;
  }
  async function stopMeasure() {
    if (!pending) return;
    stopping = true;
    await transcriptService.stopProfile();
    await pending;
  }
  const fallbackModel = ref<string | null>(null);
  const choice = computed(() =>
    choose(
      settings.settings.transcript.asr,
      language.value,
      settings.settings.transcript.device,
      engine.value,
      profile.value,
    ),
  );
  const jobModel = ref<SpeechModel>();
  const typhoon = computed(
    () =>
      (isRunning.value && fallbackModel.value
        ? fallbackModel.value
        : (jobModel.value ?? choice.value.model)) === 'typhoon',
  );
  function modelReady(model: SpeechModel) {
    return !!(model === 'typhoon' ? engine.value?.typhoon_ready : engine.value?.ready);
  }
  function modelBytes(model: SpeechModel) {
    return model === 'typhoon' ? 133601280 : (engine.value?.model_bytes ?? 0);
  }
  function downloadModel(useEdge = false) {
    return installModels([useEdge ? 'typhoon' : 'whisper']);
  }
  async function installModels(requested: SpeechModel[]) {
    if (isDownloading.value || isRunning.value) return;
    const queue = [...new Set(requested)].filter(model => !modelReady(model));
    if (!queue.length) return;
    modelError.value = null;
    failedInstall.value = null;
    cancelRequested = false;
    isDownloading.value = true;
    try {
      for (const [index, model] of queue.entries()) {
        if (cancelRequested) break;
        installing.value = model;
        installStep.value = queue.length > 1 ? (index + 1) + '/' + queue.length : '';
        downloaded.value = 0;
        downloadTotal.value = modelBytes(model);
        await stopMeasure();
        if (cancelRequested) break;
        await transcriptService.downloadModel(model === 'typhoon');
        await refreshEngine();
        if (!modelReady(model) && !cancelRequested) throw new Error('Model unavailable after installation');
      }
    } catch (e) {
      if (!cancelRequested) {
        failedInstall.value = installing.value;
        modelError.value =
          e instanceof Object && 'details' in e ? String(e.details) : String(e);
      }
      await refreshEngine();
    } finally {
      installing.value = null;
      installStep.value = '';
      isDownloading.value = false;
      void measure();
    }
  }

  /// Resolves with the bytes freed, so the caller can report the result.
  async function removeModel(useEdge = false): Promise<number> {
    failedInstall.value = null;
    modelError.value = null;
    try {
      await stopMeasure();
      const freed = await transcriptService.removeModel(useEdge);
      await refreshEngine();
      void measure();
      return freed;
    } catch (e) {
      modelError.value =
        e instanceof Object && 'details' in e ? String(e.details) : String(e);
      return 0;
    }
  }

  async function cancelDownload() {
    cancelRequested = true;
    try {
      await transcriptService.cancelDownload();
    } catch (e) {
      console.error('Failed to cancel the model download:', e);
    }
  }

  function cleanupListeners() {
    unlistenFunctions.forEach((unlisten) => unlisten());
    unlistenFunctions = [];
  }

  function currentPath(): string | null {
    return captionSource.value?.path ?? player.mediaInfo?.path ?? null;
  }

  function resetJob() {
    jobModel.value = undefined;
    isRunning.value = false;
    stage.value = null;
    progress.value = -1;
    clearTiming();
  }

  /// Called when the player swaps files: drop the old transcript and pick up
  /// a cached one for the new path if there is one.
  async function loadForCurrentMedia() {
    const generation = ++loadGeneration;
    transcript.value = null;
    reviewVoices.value = false;
    speakerReview.value = null;
    clearTiming();
    execution.value = null;
    error.value = null;

    const path = currentPath();
    if (!path) return;

    try {
      const cached = await transcriptService.get(path);
      if (generation === loadGeneration && path === currentPath()) {
        transcript.value = cached;
        execution.value = cached?.run?.execution ?? null;
      }
    } catch (e) {
      console.error('Failed to load transcript:', e);
    }
  }

  let startRevision = 0;
  async function generate(model?: SpeechModel) {
    const path = currentPath();
    if (!path || isRunning.value || captionSource.value) return;

    const revision = ++startRevision;
    error.value = null;
    execution.value = null;
    fallbackModel.value = null;
    jobModel.value = model;
    isRunning.value = true;
    stage.value = 'extracting';
    progress.value = -1;
    clearTiming();
    void settings.saveSettings(settings.settings);

    try {
      if (pending) await stopMeasure();
      if (revision !== startRevision || path !== currentPath()) {
        resetJob();
        return;
      }
      const configured = settings.settings.transcript.asr;
      const options = model
        ? { ...(configured ?? defaults()), mode: 'manual' as const, model }
        : configured;
      const mode = modeFor(options);
      const selected = choice.value;
      const manual = mode === 'manual';
      await transcriptService.generate(
        path,
        model === 'typhoon' ? 'th' : language.value,
        prompt.value,
        model === 'typhoon' ? 'cpu' : manual ? settings.settings.transcript.device : selected.device,
        manual || !options
          ? options
          : {
              ...options,
              mode,
              model: selected.model,
              threads: selected.threads,
            },
      );
    } catch (e) {
      error.value = String(e);
      resetJob();
    }
  }

  async function cancel() {
    startRevision++;
    try {
      await transcriptService.cancel();
    } catch (e) {
      console.error('Failed to cancel transcription:', e);
    }
  }

  /// Drops the cached transcript and returns the panel to its setup state
  /// rather than re-running immediately -- a second attempt is usually a
  /// second attempt *with different vocabulary*.
  async function discard() {
    const path = currentPath();
    if (!path) return;
    const generation = ++loadGeneration;
    try {
      await transcriptService.remove(path);
    } catch (e) {
      error.value = String(e);
      return;
    }
    if (generation === loadGeneration && path === currentPath()) {
      transcript.value = null;
      execution.value = null;
    }
  }

  function jumpTo(seconds: number) {
    if (!captionSource.value) player.seekAbsolute(seconds);
  }

  // View changes never reload media or restart an expensive transcript job.
  function showVideo() {
    workspace.showVideo();
    isPanelOpen.value = true;
    usePlaylistStore().isDrawerOpen = false;
  }

  function showReading() {
    workspace.showReading();
    isPanelOpen.value = true;
    usePlaylistStore().isDrawerOpen = false;
  }

  function togglePanel() {
    if (isReadingMode.value) {
      showVideo();
      return;
    }
    isPanelOpen.value = !isPanelOpen.value;
    if (isPanelOpen.value) {
      usePlaylistStore().isDrawerOpen = false;
    }
  }

  return {
    isPanelOpen,
    isReadingMode,
    showVideo,
    showReading,
    transcript,
    speakerRows,
    reviewSpeakers,
    namedSpeakers,
    speakerReview,
    reviewVoices,
    captionSource,
    engine,
    typhoon,
    choice,
    profile,
    measuring,
    measureError,
    measure,
    stopMeasure,
    language,
    prompt,
    isRunning,
    execution,
    cloud,
    estimate,
    stage,
    progress,
    error,
    isDownloading,
    downloaded,
    downloadTotal,
    modelError,
    activeIndex,
    hasTranscript,
    initListeners,
    cleanupListeners,
    refreshEngine,
    installModels,
    installing,
    installStep,
    failedInstall,
    modelReady,
    modelBytes,
    downloadModel,
    cancelDownload,
    removeModel,
    loadForCurrentMedia,
    generate,
    cancel,
    discard,
    jumpTo,
    togglePanel,
  };
});
