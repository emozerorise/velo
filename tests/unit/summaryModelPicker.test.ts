import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import SummaryTab from '@/components/transcript/SummaryTab.vue';
import { summaryService } from '@/services/summaryService';
import { useSummaryStore } from '@/stores/summaryStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { usePlayerStore } from '@/stores/playerStore';
import { modelGroups, modelHistory, recordModel } from '@/utils/summaryModelHistory';
import { mountView, TestNode } from './helpers/mountView';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('summary model picker', () => {
  it('groups only available models, without duplicates or cross-provider history', () => {
    const data = new Map();
    vi.stubGlobal('localStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) });
    const provider = { provider: 'ollama', base_url: 'http://localhost:11434' };
    for (const name of ['a','b','a','c','gone']) recordModel(provider, name);
    expect(modelHistory({ ...provider, provider: 'other' })).toEqual([]);
    expect(modelGroups(['a','b','c','d'], modelHistory(provider), '')).toEqual({
      frequent: ['a'], recent: ['c','b'], other: ['d'],
    });
  });

  it('searches five models and closes on selection without saving or reloading', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', { activeElement: null });
    vi.stubGlobal('HTMLElement', TestNode);
    vi.stubGlobal('Document', class {});
    vi.stubGlobal('ShadowRoot', class {});
    const pinia = createPinia();
    setActivePinia(pinia);
    const player = usePlayerStore();
    player.mediaInfo = { path: '/sample.mp3' } as NonNullable<typeof player.mediaInfo>;
    useSummaryStore().summary = {
      path: '/sample.mp3', model: 'old', language: 'en', created_at: 0,
      source_segments: 1, markdown: 'Previous summary',
    };
    const settings = useSettingsStore();
    settings.settings.summary.model = 'old';
    const save = vi.spyOn(settings, 'saveSummaryOptions');
    const probe = vi.spyOn(summaryService, 'probe').mockResolvedValue(['old','a','b','c','Qwen']);
    const view = mountView(SummaryTab, {}, pinia);
    view.find('regenerate').trigger('click');
    await vi.waitFor(() => expect(view.find('change-model')).toBeTruthy());
    view.find('change-model').trigger('click');
    await nextTick();
    const input = view.find('model-search');
    input.value = 'qWE';
    input.trigger('input');
    await nextTick();
    expect(() => view.find('model-old')).toThrow();
    view.find('model-Qwen').trigger('click');
    await nextTick();
    expect(view.find('change-model').props['aria-expanded']).toBe(false);
    view.find('change-model').trigger('click');
    await nextTick();
    expect(view.find('model-Qwen').props['aria-pressed']).toBe(true);
    expect(view.find('model-old').props['aria-pressed']).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(probe).toHaveBeenCalledOnce();
    view.unmount();
  });
});
