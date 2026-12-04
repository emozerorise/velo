import type { SummarySettings } from '@/types/settings';

export const DEFAULT_CONTEXT_TOKENS = 32_768;
const IGENCO_CONTEXT_TOKENS = 65_536;

/** Apply only on a deliberate switch, never while loading saved settings. */
export function selectSummaryProvider(current: SummarySettings, provider: string): SummarySettings {
  if (provider === current.provider) return { ...current };

  if (provider === 'igenco') {
    const base_url = 'https://llm-gateway.igenco.dev/v1';
    const model = current.base_url.trim().replace(/\/+$/, '') === base_url && current.model
      ? current.model
      : 'gpt-6.1-terra';
    return { ...current, provider, base_url, model, context_tokens: IGENCO_CONTEXT_TOKENS };
  }

  const context_tokens =
    current.provider === 'igenco' && current.context_tokens === IGENCO_CONTEXT_TOKENS
      ? DEFAULT_CONTEXT_TOKENS
      : current.context_tokens;

  if (provider === 'custom') {
    return { ...current, provider, context_tokens, base_url: '', model: '' };
  }

  if (provider === 'deepseek') {
    return {
      ...current,
      provider,
      context_tokens,
      base_url: 'https://api.deepseek.com',
      model: 'deepseek-flash',
    };
  }

  // A provider-specific model cannot be carried back to a local/OpenAI server. Leave
  // model choices alone when switching the two pre-existing presets.
  return {
    ...current,
    provider,
    context_tokens,
    base_url: provider === 'openai' ? 'https://api.openai.com/v1' : 'http://localhost:11434',
    model:
      ['deepseek', 'custom', 'igenco'].includes(current.provider)
        ? provider === 'openai'
          ? ''
          : 'qwen3:30b-instruct'
        : current.model,
  };
}
