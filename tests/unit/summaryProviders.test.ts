import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, getActivePinia, setActivePinia } from 'pinia';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import SettingsModal from '@/components/settings/SettingsModal.vue';
import SummaryTab from '@/components/transcript/SummaryTab.vue';
import { useSummaryStore } from '@/stores/summaryStore';
import { usePlayerStore } from '@/stores/playerStore';
import { setLocale } from '@/composables/useI18n';
import { useSettingsStore } from '@/stores/settingsStore';
import { selectSummaryProvider } from '@/utils/summaryProviders';
import { providerHost, providerIsRemote } from '@/utils/providerLocation';

describe('summary provider presets', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('keeps IGENCO separate from arbitrary custom gateways', () => {
    const current = useSettingsStore().settings.summary;
    const gateway = selectSummaryProvider(current, 'igenco');
    expect(gateway).toMatchObject({
      provider: 'igenco',
      base_url: 'https://llm-gateway.igenco.dev/v1',
      model: 'gpt-6.1-terra',
      context_tokens: 65_536,
    });
    expect(selectSummaryProvider(gateway, 'custom')).toMatchObject({ base_url: '', model: '' });
    expect(selectSummaryProvider(gateway, 'openai').model).toBe('');
    const existing = { ...gateway, provider: 'openai', model: 'selected-model' };
    expect(selectSummaryProvider(existing, 'igenco').model).toBe('selected-model');
  });

  it('applies the larger context only when switching to IGENCO', () => {
    const current = useSettingsStore().settings.summary;
    const gateway = selectSummaryProvider(current, 'igenco');
    const adjusted = { ...gateway, context_tokens: 16_384 };
    expect(selectSummaryProvider(adjusted, 'igenco')).toEqual(adjusted);
    for (const provider of ['ollama', 'openai', 'deepseek', 'custom']) {
      expect(selectSummaryProvider(gateway, provider).context_tokens).toBe(current.context_tokens);
    }
  });

  it('starts Custom with an empty address and model, preserving summary preferences', () => {
    const current = useSettingsStore().settings.summary;
    const selected = selectSummaryProvider(current, 'custom');
    expect(selected).toEqual({ ...current, provider: 'custom', base_url: '', model: '' });
    const saved = { ...selected, base_url: 'https://llm-gateway.igenco.dev/v1', model: 'gateway-model' };
    expect(selectSummaryProvider(saved, 'custom')).toEqual(saved);
    expect(selectSummaryProvider(saved, 'ollama').model).toBe('qwen3:30b-instruct');
    expect(selectSummaryProvider(saved, 'openai').model).toBe('');
  });

  it.each(['en', 'th'])('offers Custom with URL and key fields (%s)', async (locale) => {
    setLocale(locale);
    const store = useSettingsStore();
    store.openSettings('ai');
    store.settings.summary = {
      ...store.settings.summary,
      provider: 'custom',
      base_url: 'https://llm-gateway.igenco.dev/v1',
      model: 'gateway-model',
    };
    const context: { teleports?: Record<string, string> } = {};
    await renderToString(createSSRApp(SettingsModal).use(getActivePinia()!), context);
    const html = context.teleports?.body ?? '';
    expect(html).toMatch(/<option value="custom"[^>]* selected>/);
    expect(html).toContain('https://llm-gateway.igenco.dev/v1');
    expect(html).toContain('type="password"');
  });

  it('selects DeepSeek without carrying a local model to its API', () => {
    const current = useSettingsStore().settings.summary;
    current.language = 'th';
    current.format = 'custom';
    current.instructions = 'Keep action items first';
    const selected = selectSummaryProvider(current, 'deepseek');
    expect(selected).toEqual({
      format: 'custom',
      meeting_detail: 'detailed',
      provider: 'deepseek',
      base_url: 'https://api.deepseek.com',
      model: 'deepseek-flash',
      context_tokens: 32768,
      language: 'th',
      instructions: 'Keep action items first',
    });
    expect(current.provider).toBe('ollama');
    expect(providerIsRemote(selected.base_url)).toBe(true);
    expect(providerHost(selected.base_url)).toBe('api.deepseek.com');
  });

  it('does not reset a saved DeepSeek address or model on reselect', () => {
    const current = {
      ...useSettingsStore().settings.summary,
      provider: 'deepseek',
      base_url: 'https://api.deepseek.com/v1',
      model: 'deepseek-v4-pro',
    };
    expect(selectSummaryProvider(current, 'deepseek')).toEqual(current);
  });

  it('restores a usable local model when leaving DeepSeek', () => {
    const current = {
      ...useSettingsStore().settings.summary,
      provider: 'deepseek',
      base_url: 'https://api.deepseek.com',
      model: 'deepseek-flash',
    };
    expect(selectSummaryProvider(current, 'ollama')).toMatchObject({
      provider: 'ollama',
      base_url: 'http://localhost:11434',
      model: 'qwen3:30b-instruct',
    });
    expect(selectSummaryProvider(current, 'openai')).toMatchObject({
      provider: 'openai',
      base_url: 'https://api.openai.com/v1',
      model: '',
    });
  });

  it('preserves the existing model when switching the legacy presets', () => {
    const current = {
      ...useSettingsStore().settings.summary,
      model: 'custom-model',
    };
    expect(selectSummaryProvider(current, 'openai')).toMatchObject({
      provider: 'openai',
      base_url: 'https://api.openai.com/v1',
      model: 'custom-model',
    });
  });

  it.each(['en', 'th'])(
    'offers DeepSeek and shows its destination before a request (%s)',
    async (locale) => {
      setLocale(locale);
      const store = useSettingsStore();
      store.openSettings('ai');
      store.settings.summary = {
        ...store.settings.summary,
        provider: 'deepseek',
        base_url: 'https://api.deepseek.com',
        model: 'deepseek-flash',
      };
      const context: { teleports?: Record<string, string> } = {};
      await renderToString(
        createSSRApp(SettingsModal).use(getActivePinia()!),
        context,
      );
      const html = context.teleports?.body ?? '';
      expect(html).toMatch(/<option value="deepseek"[^>]* selected>DeepSeek<\/option>/);
      expect(html).toContain(
        locale === 'th'
          ? 'บทถอดเสียงจะถูกส่งไปที่ api.deepseek.com'
          : 'Transcripts are sent to api.deepseek.com.',
      );
      expect(html).toContain('type="password"');
    },
  );

  it('does not tell a DeepSeek user to install or pull an Ollama model', async () => {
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
    store.status = {
      provider: 'deepseek',
      base_url: 'https://api.deepseek.com',
      model: '',
      configured: false,
      remote: true,
      has_key: false,
    };
    const app = () => createSSRApp(SummaryTab).use(getActivePinia()!);
    const setup = await renderToString(app());
    expect(setup).not.toContain('ollama pull');
    expect(setup).not.toContain('a model you run yourself');

    store.status.configured = true;
    store.status.model = 'unknown-model';
    store.error = 'The model "unknown-model" is not available on this server';
    const missingModel = await renderToString(app());
    expect(missingModel).not.toContain('ollama pull');
    expect(missingModel).toContain(
      'The provider does not offer unknown-model.',
    );
    store.error = 'Could not reach the model server';
    const unreachable = await renderToString(app());
    expect(unreachable).not.toContain('ollama serve');
    expect(unreachable).toContain('Check your internet connection');
  });
});
