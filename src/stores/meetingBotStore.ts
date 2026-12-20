import { invoke } from '@tauri-apps/api/core';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { useMeetingStore } from './meetingStore';
import { usePlayerStore } from './playerStore';
import { useSummaryStore } from './summaryStore';
import { useTranscriptStore } from './transcriptStore';
import { useWorkspaceStore } from './workspaceStore';

type BotMode = 'captions' | 'audio';

interface BotJob {
  id: string;
  phase: 'waiting' | 'listening' | 'processing' | 'ready' | 'failed' | null;
  count: number | null;
  mode: BotMode | null;
  audioFrames: number | null;
  voicedFrames: number | null;
  tracks: number | null;
  error: string | null;
  source: string | null;
}

function request(action: 'start' | 'start_audio' | 'status' | 'finish' | 'cancel', input: string) {
  return invoke<BotJob>('meeting_bot_request', { action, input });
}

export const useMeetingBotStore = defineStore('meetingBot', () => {
  const job = ref<BotJob | null>(null);
  const starting = ref(false);
  const finishing = ref(false);
  const error = ref('');
  const title = ref('');
  const active = computed(() => starting.value ||
    ['waiting', 'listening', 'processing'].includes(job.value?.phase ?? ''));
  const summaries = useSummaryStore();
  let timer: number | undefined;

  async function openSummary() {
    const source = job.value?.source;
    if (!source || summaries.isRunning) return;
    const transcript = useTranscriptStore();
    usePlayerStore().pause();
    transcript.captionSource = { path: source, title: title.value };
    useWorkspaceStore().resetForMedia();
    transcript.showReading();
    useMeetingStore().visible = false;
    await Promise.all([transcript.loadForCurrentMedia(), summaries.loadForCurrentMedia()]);
    if (!summaries.hasSummary) await summaries.summarise();
  }

  function queuePoll(id: string) {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { void poll(id); }, 1500);
  }

  async function poll(id: string) {
    try {
      const status = await request('status', id);
      if (id !== job.value?.id) return;
      job.value = status;
      error.value = status.error ?? '';
      if (status.phase === 'ready') await openSummary();
      if (active.value) queuePoll(id);
    } catch (cause) {
      if (id !== job.value?.id) return;
      error.value = String(cause);
      if (error.value === 'job_not_found') job.value = null;
      else queuePoll(id);
    }
  }

  async function start(link: string, mode: BotMode) {
    if (active.value) return;
    starting.value = true;
    error.value = '';
    try {
      const created = await request(mode === 'audio' ? 'start_audio' : 'start', link);
      title.value = `Google Meet · ${new Date().toLocaleString()}`;
      job.value = { ...created, phase: 'waiting' };
      queuePoll(created.id);
    } catch (cause) {
      error.value = String(cause);
    } finally {
      starting.value = false;
    }
  }

  async function finish(action: 'finish' | 'cancel') {
    const id = job.value?.id;
    if (!id || finishing.value) return;
    finishing.value = true;
    error.value = '';
    try {
      await request(action, id);
      if (action === 'cancel') {
        window.clearTimeout(timer);
        job.value = null;
      }
    } catch (cause) {
      error.value = String(cause);
    } finally {
      finishing.value = false;
    }
  }

  return { job, starting, finishing, error, active, start, finish, openSummary };
});
