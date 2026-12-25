import { summaryService } from '@/services/summaryService';
import { describe, it, expect, vi } from 'vitest';
import { createPinia, getActivePinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import SummaryTab from '@/components/transcript/SummaryTab.vue';
import { usePlayerStore } from '@/stores/playerStore';
import { useSummaryStore } from '@/stores/summaryStore';
import { useTranscriptStore } from '@/stores/transcriptStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { setLocale } from '@/composables/useI18n';
import { mountView } from './helpers/mountView';

describe('source-aware summary navigation', () => {
  it('shows the saved model and assigned names without opening tools or starting review', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    setLocale('th');
    const path = '/voice.aac';
    const player = usePlayerStore();
    player.mediaInfo = { path } as NonNullable<typeof player.mediaInfo>;
    const transcripts = useTranscriptStore();
    transcripts.transcript = {
      path, language: 'th', model: 'asr', prompt: '', created_at: 1,
      segments: [{ start: 0, end: 1, text: 'A' }, { start: 1, end: 2, text: 'B' }],
      speakers: { revision: 2, groups: [0, 1], names: ['มายด์', '', 'Unused'] },
    };
    const store = useSummaryStore();
    store.summary = {
      path, model: 'saved-model', language: 'th', created_at: 3, source_created_at: 2,
      source_segments: 2, markdown: 'คุณมายด์เสนอแนวทาง\n\nข้อความกลาง',
    };
    const view = mountView(SummaryTab, { reading: true, moments: [], tools: false }, pinia);
    expect(view.find('summary-author').text).toBe('saved-model');
    expect(view.find('speaker-name-0').text).toBe('มายด์');
    const highlighted = () => view.nodes().find(n => n.text === 'คุณมายด์');
    expect(highlighted()?.props['data-speaker-tone']).toBe(0);
    view.find('speaker-filter-0').trigger('click');
    await nextTick();
    expect(view.find('speaker-filter-0').props['aria-pressed']).toBe(true);
    expect(highlighted()).toBeDefined();
    expect(view.nodes().some(n => n.text === 'ข้อความกลาง')).toBe(false);
    view.find('all-speakers').trigger('click');
    await nextTick();
    expect(view.nodes().some(n => n.text === 'ข้อความกลาง')).toBe(true);
    expect(transcripts.speakerReview).toBeNull();
    expect(() => view.find('refresh-stale')).toThrow();
    transcripts.transcript.speakers!.revision++;
    await nextTick();
    expect(view.find('refresh-stale')).toBeTruthy();
    expect(highlighted()).toBeUndefined();
    expect(view.find('speaker-name-0').text).toBe('มายด์');
    view.find('edit-speakers').trigger('click');
    expect(transcripts.speakerReview).toEqual({ path, resume: false });
    transcripts.speakerReview = null;
    store.summary = null;
    await nextTick();
    expect(view.find('speaker-name-0').text).toBe('มายด์');
    transcripts.transcript.path = '/different.aac';
    await nextTick();
    expect(() => view.find('speaker-names')).toThrow();
    view.unmount();
    setLocale('en');
  });

  it('keeps the transcript and shows the saved summary until deletion succeeds', async () => {
    setActivePinia(createPinia());
    setLocale('en');
    const player = usePlayerStore();
    player.mediaInfo = { path: '/sample.mp3' } as NonNullable<typeof player.mediaInfo>;
    const store = useSummaryStore();
    const transcripts = useTranscriptStore();
    transcripts.transcript = {
      path: '/sample.mp3', language: 'en', model: 'local', prompt: '', created_at: 0,
      segments: [{ start: 0, end: 1, text: 'Sample' }],
    };
    const original = transcripts.transcript;
    store.summary = {
      path: '/sample.mp3', model: 'old', language: 'en', created_at: 0,
      source_segments: 1, markdown: 'Previous summary',
    };
    store.error = 'previous error';
    const remove = vi.spyOn(summaryService, 'remove').mockRejectedValueOnce(new Error('disk')).mockResolvedValue();
    const view = mountView(SummaryTab, {}, getActivePinia()!);
    view.find('clear-summary').trigger('click');
    await nextTick();
    view.find('cancel-clear').trigger('click');
    await nextTick();
    expect(remove).not.toHaveBeenCalled();
    view.find('clear-summary').trigger('click');
    await nextTick();
    view.find('confirm-clear').trigger('click');
    await vi.waitFor(() => expect(view.find('clear-failed')).toBeTruthy());
    expect(store.summary?.markdown).toBe('Previous summary');
    view.find('confirm-clear').trigger('click');
    await vi.waitFor(() => expect(store.summary).toBeNull());
    expect(remove).toHaveBeenCalledWith('/sample.mp3');
    expect(store.error).toBeNull();
    expect(transcripts.transcript).toBe(original);
    expect(view.find('start-summary')).toBeTruthy();
    view.unmount();
    vi.restoreAllMocks();
  });

  it('regenerates without deleting the previous cache or changing its visible result', async () => {
    setActivePinia(createPinia());
    setLocale('en');
    usePlayerStore().mediaInfo = { path: '/sample.mp3' } as NonNullable<
      ReturnType<typeof usePlayerStore>['mediaInfo']
    >;
    const store = useSummaryStore();
    store.summary = {
      path: '/sample.mp3',
      model: 'old',
      language: 'en',
      created_at: 0,
      source_segments: 1,
      markdown: 'Previous summary',
    };
    const settings = useSettingsStore();
    const probe = vi.spyOn(summaryService, 'probe').mockResolvedValue(['first', 'second']);
    const save = vi.spyOn(settings, 'saveSummaryOptions').mockImplementation(async ({ model }) => {
      if (model) settings.settings.summary.model = model;
      return true;
    });
    vi.spyOn(store,'refreshStatus').mockResolvedValue();
    const discard = vi.spyOn(store, 'discard').mockResolvedValue();
    const summarise = vi.spyOn(store, 'summarise').mockResolvedValue();
    const view = mountView(SummaryTab, {}, getActivePinia()!);
    useTranscriptStore().transcript = {
      path: '/sample.mp3', language: 'en', model: 'local', prompt: '', created_at: 1,
      segments: [{ start: 0, end: 1, text: 'A' }, { start: 1, end: 2, text: 'B' }],
    };
    await nextTick();
    view.find('refresh-stale').trigger('click');
    await nextTick();
    await vi.waitFor(() => expect(view.find('model-first')).toBeTruthy());
    expect(probe).toHaveBeenCalledOnce();
    expect(summarise).not.toHaveBeenCalled();
    view.find('model-first').trigger('click');
    await nextTick();
    expect(view.find('model-first').props['aria-pressed']).toBe(true);
    expect(view.find('model-second').props['aria-pressed']).toBe(false);
    view.find('model-second').trigger('click');
    await nextTick();
    expect(view.find('model-first').props['aria-pressed']).toBe(false);
    expect(view.find('model-second').props['aria-pressed']).toBe(true);
    expect(probe).toHaveBeenCalledOnce();
    view.find('back-to-summary').trigger('click');
    await nextTick();
    expect(save).not.toHaveBeenCalled();
    expect(summarise).not.toHaveBeenCalled();
    view.find('regenerate').trigger('click');
    await vi.waitFor(() => expect(view.find('model-second')).toBeTruthy());
    view.find('model-second').trigger('click');
    await nextTick();
    view.find('start-summary').trigger('click');
    await vi.waitFor(() => expect(summarise).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledWith({model: 'second'});
    expect(discard).not.toHaveBeenCalled();
    expect(store.summary.markdown).toBe('Previous summary');
    view.unmount();
    vi.restoreAllMocks();
  });
  it('seeks exact starts; other-file, absent, hidden and invented labels cannot seek', async () => {
    setActivePinia(createPinia());
    setLocale('en');
    usePlayerStore().mediaInfo = {
      path: '/sample.mp3',
      file_name: 'sample.mp3',
      duration: 60,
      video_codec: null,
      audio_codec: 'mp3',
      width: 0,
      height: 0,
      fps: 0,
      hwdec_current: null,
    };
    const store = useSummaryStore();
    store.summary = {
      path: '/sample.mp3',
      model: 'test',
      language: 'en',
      created_at: 0,
      source_segments: 1,
      markdown: 'Supported [00:30] invented [00:31]',
    };
    const source = useTranscriptStore();
    source.transcript = {
      path: '/sample.mp3',
      language: 'en',
      model: 'test',
      prompt: '',
      created_at: 0,
      segments: [{ start: 30.9, end: 37.38, text: 'source' }],
    };
    const seek = vi.spyOn(usePlayerStore(), 'seekAbsolute').mockResolvedValue();
    const view = mountView(SummaryTab, {}, getActivePinia()!);
    const button = () =>
      view.nodes().find((node) => node.props['aria-label'] === 'Jump to 00:30');
    expect(button()).toBeUndefined();
    expect(view.nodes().some((node) => node.text.includes('[00:31]'))).toBe(false);
    useSettingsStore().settings.general.show_summary_timestamps = true;
    await nextTick();
    expect(button()).toBeDefined();
    expect(
      view.nodes().some((node) => node.props['aria-label'] === 'Jump to 00:31'),
    ).toBe(false);
    button()!.trigger('click');
    expect(seek).toHaveBeenCalledWith(30.9);
    useSettingsStore().settings.general.show_summary_timestamps = false;
    await nextTick();
    expect(button()).toBeUndefined();
    useSettingsStore().settings.general.show_summary_timestamps = true;
    source.transcript.path = '/other.mp3';
    await nextTick();
    expect(button()).toBeUndefined();
    source.transcript = null;
    await nextTick();
    expect(button()).toBeUndefined();
    view.unmount();
    seek.mockRestore();
  });
});
