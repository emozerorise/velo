import { computed } from 'vue';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTranscriptStore } from '@/stores/transcriptStore';
import { useSummaryStore } from '@/stores/summaryStore';
import { useI18n } from './useI18n';

// Match Thai names even when followed immediately by a verb. Replace in one
// pass so that a generated alias cannot be matched again as a real name.
export function nameMask(names: string[], label: (index: number) => string) {
  const aliases = new Map<string, string>();
  names.forEach((name, i) => {
    if (!name.trim()) return;
    const raw = name.trim().toLowerCase();
    aliases.set(raw, label(i + 1));
    if (/^[ก-ฮ]/u.test(raw)) {
      const bare = raw.replace(/^(คุณ|พี่|น้อง)(?=.)/u, '');
      if (!aliases.has(bare)) aliases.set(bare, label(i + 1));
      aliases.set('คุณ' + bare, label(i + 1));
    }
  });
  const alternatives = [...aliases.keys()].sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!alternatives.length) return (text: string) => text;
  const pattern = new RegExp(String.raw`\[(?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d+)?\]|` + alternatives.join('|'), 'giu');
  return (text: string) => text.replace(pattern, (name, at) => {
    if (/^[a-z0-9]/i.test(name) && /[a-z0-9]/i.test(text[at - 1] ?? '')) return name;
    if (/[a-z0-9]$/i.test(name) && /[a-z0-9]/i.test(text[at + name.length] ?? '')) return name;
    const alias = aliases.get(name.toLowerCase());
    if (!alias) return name;
    return alias + (/[ก-๙]/u.test(text[at + name.length] ?? '') ? ' ' : '');
  });
}

export function useSummaryNames() {
  const settings = useSettingsStore();
  const transcripts = useTranscriptStore();
  const summaries = useSummaryStore();
  const { t } = useI18n();
  const mask = computed(() => nameMask(
    transcripts.transcript?.path === summaries.summary?.path ? transcripts.transcript?.speakers?.names ?? [] : [],
    index => t('speakers.number', { index }),
  ));
  const hidden = computed(() => !!settings.settings.general.hide_summary_speakers);
  const pdfHidden = computed(() => !!settings.settings.general.hide_pdf_speakers);
  function markdown(hide: boolean) {
    const raw = summaries.summary?.markdown ?? '';
    return hide ? mask.value(raw) : raw;
  }
  return { hidden, pdfHidden, mask, markdown };
}
