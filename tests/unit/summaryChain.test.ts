import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

/** Handlers registered through the mocked `listen`, so a test can fire the
 *  backend events the chain is built on. */
const handlers = new Map<string, (event: { payload: unknown }) => void>();
const invoke = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (command: string, args?: unknown) => invoke(command, args),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: (name: string, handler: (event: { payload: unknown }) => void) => {
    handlers.set(name, handler);
    return Promise.resolve(() => handlers.delete(name));
  },
}));

import { useSummaryStore } from '@/stores/summaryStore';
import { useTranscriptStore } from '@/stores/transcriptStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useChatStore } from '@/stores/chatStore';
import type { MediaInfo } from '@/types/player';
import type { Transcript } from '@/types/transcript';

const PATH = '/meetings/standup.mp4';

function emit(name: string, payload: unknown) {
  handlers.get(name)?.({ payload });
}

/** Lets the promise chains inside the store's event handlers settle. */
function settle() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function called(command: string) {
  return invoke.mock.calls.some(([name]) => name === command);
}

function transcript(segments = 3): Transcript {
  return {
    path: PATH,
    language: 'th',
    model: 'ggml-large-v3-turbo-q5_0.bin',
    prompt: '',
    created_at: 0,
    segments: Array.from({ length: segments }, (_, i) => ({
      start: i,
      end: i + 1,
      text: 'พูดอะไรสักอย่าง',
    })),
  };
}

describe('the transcribe-and-summarise chain', () => {
  it('ignores late playback and summary events after closing the recording', async () => {
    const player = usePlayerStore();
    const store = useSummaryStore();
    await player.initListeners();
    const media = player.mediaInfo!;
    store.stage = 'checking_references';
    player.closeIfCurrent(PATH);
    await store.loadForCurrentMedia();
    emit('velo://player-state', 'ended');
    emit('velo://time-update', {current_time: 20, duration: 60, percent: 33});
    emit('velo://media-loaded', media);
    emit('velo://summary-ready', {path: PATH, markdown: 'Late result'});
    expect(player.mediaInfo).toBeNull();
    expect(player.state).toBe('idle');
    expect(player.duration).toBe(0);
    expect(store.summary).toBeNull();
    expect(store.isRunning).toBe(false);
    player.loadFile(PATH);
    emit('velo://media-loaded', media);
    expect(player.mediaInfo?.path).toBe(PATH);
    player.cleanupListeners();
  });

  it.each(['extracting_evidence','checking_evidence','composing_summary'])('handles %s through registered progress events and preserves cached content on failure', async(stage)=>{
    const store=useSummaryStore();
    store.summary={path:PATH,model:'old',language:'th',markdown:'Previous summary',created_at:0,source_segments:3};
    await store.transcribeAndSummarise();
    emit('velo://transcript-ready',transcript());await settle();
    emit('velo://summary-progress',{path:PATH,stage,done:0,total:1});
    expect(store.stage).toBe(stage);expect(store.step).toBe(4);expect(store.isRunning).toBe(true);
    await store.cancel();expect(called('summary_cancel')).toBe(true);
    emit('velo://summary-error',{path:PATH,message:'Summary cancelled'});
    expect(store.summary.markdown).toBe('Previous summary');expect(store.isRunning).toBe(false);
    await store.summarise();
    emit('velo://summary-error',{path:PATH,message:'Evidence validation failed'});
    expect(store.summary.markdown).toBe('Previous summary');expect(store.error).toBe('Evidence validation failed');
  });
  it.each(['velo://summary-ready','velo://summary-error','velo://summary-progress','velo://summary-delta','velo://transcript-error'])('ignores another file terminal/progress events during a newer run (%s)', async (name) => {
    const store = useSummaryStore();
    store.summary = {path:PATH,model:'old',language:'th',markdown:'Previous summary',created_at:0,source_segments:3};
    if (name === 'velo://transcript-error') await store.transcribeAndSummarise();
    else await store.summarise();
    emit('velo://summary-progress',{path:PATH,stage:'checking_evidence',done:0,total:1});
    const before = store.stage;
    emit(name,{path:'/another.wav',model:'late',language:'th',markdown:'Late result',created_at:1,source_segments:3,message:'Late failure',stage:'composing_summary',done:0,total:1,text:'Late text'});
    expect(store.stage).toBe(before);
    expect(store.isRunning).toBe(true);
    expect(store.summary.markdown).toBe('Previous summary');
    expect(store.error).toBeNull();
    expect(store.streamed).toBe('');
  });
  it('can cancel source review and preserves the last complete summary on validation failure', async () => {
    const store = useSummaryStore();
    store.summary = { path: PATH, format: 'meeting', model: 'old', language: 'th', markdown: 'Previous summary', created_at: 0, source_segments: 3 };
    await store.summarise();
    emit('velo://summary-progress', { path: PATH, stage: 'reviewing', done: 0, total: 1 });
    expect(store.isRunning).toBe(true);
    await store.cancel();
    expect(called('summary_cancel')).toBe(true);
    emit('velo://summary-error', { path: PATH, message: 'Summary cancelled' });
    expect(store.error).toBeNull();
    expect(store.summary.markdown).toBe('Previous summary');
    await store.summarise();
    emit('velo://summary-error', { path: PATH, message: 'Summary validation failed' });
    expect(store.isRunning).toBe(false);
    expect(store.error).toBe('Summary validation failed');
    expect(store.summary.markdown).toBe('Previous summary');
    expect(called('summary_delete')).toBe(false);
  });
  it('first-use transcript completion and deletion refresh chat availability without inference or draft loss', async () => {
    let available = false;
    invoke.mockImplementation(async (command: string) => {
      if (command === 'chat_status') return { path: PATH, has_transcript: available, provider: 'ollama', model: 'synthetic', base_url: 'http://127.0.0.1:49995', configured: true, remote: false, has_key: false };
      if (command === 'transcript_engine_status') return { ready: false, downloading: false };
      return null;
    });
    const chat = useChatStore(); await chat.initListeners(); await chat.prepare(PATH); chat.setDraft('First question');
    const transcripts = useTranscriptStore(); await transcripts.initListeners();
    expect(chat.canSend).toBe(false);
    available = true; emit('velo://transcript-ready', transcript()); await settle();
    expect(chat.canSend).toBe(true); expect(chat.draft).toBe('First question');
    available = false; await transcripts.discard(); await settle();
    expect(chat.canSend).toBe(false); expect(chat.draft).toBe('First question');
    expect(called('chat_send')).toBe(false); expect(called('summary_probe')).toBe(false);
    expect(called('transcript_download_model')).toBe(false); chat.cleanupListeners(); transcripts.cleanupListeners();
  });
  it.each(['transcript', 'summary'])('late %s cache results never replace the selected file or a newer reload', async (kind) => {
    const transcripts = useTranscriptStore(), summaries = useSummaryStore(), player = usePlayerStore();
    const store = kind === 'transcript' ? transcripts : summaries;
    const current = () => kind === 'transcript' ? transcripts.transcript?.path : summaries.summary?.path;
    const pending: ((value: unknown) => void)[] = [];
    invoke.mockImplementation((command: string) => command === `${kind}_get` ? new Promise(resolve => pending.push(resolve)) : Promise.resolve(null));
    const a = store.loadForCurrentMedia(); player.mediaInfo = { ...player.mediaInfo!, path: '/b.wav' };
    const b = store.loadForCurrentMedia(); pending[1]({ path: '/b.wav', markdown: 'B', segments: [] }); await b;
    pending[0]({ path: PATH, markdown: 'A', segments: [] }); await a;
    expect(current()).toBe('/b.wav');
    const old = store.loadForCurrentMedia(), latest = store.loadForCurrentMedia();
    pending[3]({ path: '/b-new.wav', markdown: 'new', segments: [] }); await latest;
    pending[2]({ path: '/b-old.wav', markdown: 'old', segments: [] }); await old;
    expect(current()).toBe('/b-new.wav');
  });
  beforeEach(async () => {
    // The chain runs through the settings store, which touches the document
    // when it persists. These tests run headless, so give it just enough.
    globalThis.document = {
      documentElement: { lang: '', classList: { add() {}, remove() {}, toggle() {} } },
    } as unknown as Document;

    setActivePinia(createPinia());
    handlers.clear();
    invoke.mockReset();
    invoke.mockImplementation(async (command: string) => {
      switch (command) {
        case 'summary_status':
          return {
            provider: 'ollama',
            base_url: 'http://localhost:11434',
            model: 'qwen3:8b',
            configured: true,
            remote: false,
            has_key: false,
          };
        case 'summary_probe':
          return ['qwen3:8b'];
        default:
          return null;
      }
    });

    usePlayerStore().mediaInfo = { path: PATH } as unknown as MediaInfo;
    await useSummaryStore().initListeners();
    invoke.mockClear();
  });

  it('ignores a cancelled probe even when a second run is already checking', async () => {
    let finish!: (value: string[]) => void;
    const store = useSummaryStore();
    invoke.mockImplementationOnce(() => new Promise<string[]>(resolve => { finish = resolve; }));
    const pending = store.transcribeAndSummarise();
    await store.cancel();
    const retry = store.transcribeAndSummarise();
    finish(['old-model']);
    await Promise.all([pending, retry]);
    expect(store.models).toEqual(['qwen3:8b']);
    expect(invoke.mock.calls.filter(([name]) => name === 'transcript_generate')).toHaveLength(1);
  });

  it('stops before transcribing when the model server is unreachable', async () => {
    invoke.mockImplementation(async (command: string) => {
      if (command === 'summary_probe') throw 'Could not reach the model server';
      return null;
    });

    const store = useSummaryStore();
    await store.transcribeAndSummarise();

    expect(called('transcript_generate')).toBe(false);
    expect(store.isRunning).toBe(false);
    expect(store.error).toContain('Could not reach');
  });

  it('surfaces a structured rejected-key error from preflight', async () => {
    invoke.mockImplementation(async (command: string) => {
      if (command === 'summary_probe') {
        throw { type: 'Summary', details: 'The API key was rejected' };
      }
      return null;
    });

    const store = useSummaryStore();
    await store.transcribeAndSummarise();

    expect(store.error).toBe('The API key was rejected');
    expect(store.apiKeyRejected).toBe(true);
  });

  it.each([true, false])('waits for speaker review with cached transcript %s', async (cached) => {
    const speech = useTranscriptStore();
    speech.reviewVoices = true;
    if (cached) speech.transcript = transcript();
    await useSummaryStore().transcribeAndSummarise();
    if (!cached) emit('velo://transcript-ready', transcript());
    await settle();
    expect(speech.speakerReview).toEqual({ path: PATH, resume: true });
    expect(called('summary_generate')).toBe(false);
    expect(useSummaryStore().isRunning).toBe(false);
  });

  it('summarises once the transcript it started lands', async () => {
    const store = useSummaryStore();
    await store.transcribeAndSummarise();

    expect(called('transcript_generate')).toBe(true);
    expect(called('summary_generate')).toBe(false);
    expect(store.stage).toBe('extracting');

    emit('velo://transcript-ready', transcript());
    await settle();

    expect(called('summary_generate')).toBe(true);
  });

  it('does not summarise a transcript that was cancelled part way', async () => {
    const store = useSummaryStore();
    const transcripts = useTranscriptStore();

    await store.transcribeAndSummarise();
    transcripts.stage = 'transcribing';
    await settle();
    expect(store.stage).toBe('transcribing');

    await store.cancel();
    expect(called('transcript_cancel')).toBe(true);

    // Whatever arrives afterwards must not restart the chain.
    emit('velo://transcript-ready', transcript());
    await settle();

    expect(called('summary_generate')).toBe(false);
    expect(store.isRunning).toBe(false);
  });

  it.each(['whisper', 'typhoon'] as const)('retranscribes with %s only for this run', async (model) => {
    const store = useSummaryStore();
    const speech = useTranscriptStore();
    speech.transcript = transcript();
    const previous = JSON.stringify(useSettingsStore().settings.transcript);
    await store.transcribeAndSummarise(model);
    expect(invoke).toHaveBeenCalledWith('transcript_generate', expect.objectContaining({
      path: PATH,
      options: expect.objectContaining({ mode: 'manual', model }),
      ...(model === 'typhoon' ? { device: 'cpu', language: 'th' } : {}),
    }));
    expect(speech.typhoon).toBe(model === 'typhoon');
    expect(called('summary_generate')).toBe(false);
    emit('velo://transcript-ready', transcript(5));
    await settle();
    expect(called('summary_generate')).toBe(true);
    expect(JSON.stringify(useSettingsStore().settings.transcript)).toBe(previous);
  });

  it('retries the summary alone, never the transcription', async () => {
    const store = useSummaryStore();
    useTranscriptStore().transcript = transcript();

    await store.transcribeAndSummarise();

    expect(called('summary_generate')).toBe(true);
    expect(called('transcript_generate')).toBe(false);
    expect(store.stage).not.toBeNull();
  });

  it('keeps quiet about the error a cancel causes', async () => {
    const store = useSummaryStore();
    useTranscriptStore().transcript = transcript();

    await store.transcribeAndSummarise();
    emit('velo://summary-progress', { path: PATH, stage: 'reducing', done: 0, total: 1 });
    await store.cancel();

    emit('velo://summary-error', { path: PATH, message: 'Cancelled' });

    expect(store.error).toBeNull();
    expect(store.isRunning).toBe(false);
  });

  it('reports a failure that was not asked for', async () => {
    const store = useSummaryStore();
    useTranscriptStore().transcript = transcript();

    await store.transcribeAndSummarise();
    emit('velo://summary-error', { path: PATH, message: 'The provider failed to answer' });

    expect(store.error).toBe('The provider failed to answer');
    expect(store.isRunning).toBe(false);
  });

  it('streams the final pass and keeps the saved summary', async () => {
    const store = useSummaryStore();
    useTranscriptStore().transcript = transcript();

    await store.transcribeAndSummarise();
    emit('velo://summary-delta', { path: PATH, text: '## ภาพรวม\n' });
    emit('velo://summary-delta', { path: PATH, text: 'ทีมตกลงเลื่อน deploy' });
    expect(store.streamed).toContain('ทีมตกลงเลื่อน');

    emit('velo://summary-ready', {
      path: PATH,
      model: 'qwen3:8b',
      language: 'th',
      markdown: '## ภาพรวม\nทีมตกลงเลื่อน deploy [00:12]',
      created_at: 1,
      source_segments: 3,
    });

    expect(store.hasSummary).toBe(true);
    expect(store.streamed).toBe('');
    expect(store.isRunning).toBe(false);
    expect(store.isStale).toBe(false);
  });

  it('marks a summary stale once the transcript is redone', async () => {
    const store = useSummaryStore();
    const transcripts = useTranscriptStore();
    transcripts.transcript = transcript(3);

    emit('velo://summary-ready', {
      path: PATH,
      model: 'qwen3:8b',
      language: 'th',
      markdown: 'สรุป',
      created_at: 1,
      source_segments: 3,
    });
    expect(store.isStale).toBe(false);

    transcripts.transcript = transcript(9);
    expect(store.isStale).toBe(true);
  });

  it('numbers the steps of a chained run', async () => {
    const store = useSummaryStore();
    const transcripts = useTranscriptStore();

    await store.transcribeAndSummarise();
    expect(store.step).toBe(2);

    transcripts.stage = 'transcribing';
    await settle();
    expect(store.step).toBe(3);

    emit('velo://summary-progress', { path: PATH, stage: 'mapping', done: 0, total: 4 });
    expect(store.step).toBe(4);
    expect(store.progress).toBe(0);
  });

  it('sets and clears a key without reading it into the store', async () => {
    const store = useSummaryStore();

    await store.setApiKey('sk-secret');
    await store.clearApiKey();

    expect(invoke).toHaveBeenCalledWith('summary_set_api_key', { key: 'sk-secret' });
    expect(invoke).toHaveBeenCalledWith('summary_clear_api_key', undefined);
    expect('apiKey' in store).toBe(false);
  });

  it('recognises a rejected key and opens the AI settings tab', () => {
    const store = useSummaryStore();
    const settings = useSettingsStore();

    emit('velo://summary-error', {
      path: PATH,
      message: 'The API key was rejected',
    });
    expect(store.apiKeyRejected).toBe(true);

    settings.openSettings('ai');
    expect(settings.isSettingsOpen).toBe(true);
    expect(settings.activeTab).toBe('ai');
  });

  it('clears a rejected-key error after a replacement is saved', async () => {
    const store = useSummaryStore();
    emit('velo://summary-error', {
      path: PATH,
      message: 'The API key was rejected',
    });

    await store.setApiKey('sk-replacement');

    expect(store.apiKeyRejected).toBe(false);
  });
});
