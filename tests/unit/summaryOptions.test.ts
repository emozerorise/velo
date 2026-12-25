import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, getActivePinia, setActivePinia } from 'pinia';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { invoke } from '@tauri-apps/api/core';
import { useSettingsStore } from '@/stores/settingsStore';
import { nameMask } from '@/composables/useSummaryNames';
import { summaryForCopy } from '@/utils/summaryMarkdown';
import SummaryPromptEditor from '@/components/transcript/SummaryPromptEditor.vue';
import { setLocale } from '@/composables/useI18n';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
}));

describe('summary reading options', () => {
  it('masks named speakers in Thai and English without changing the original or citations', () => {
    const mask = nameMask(['นุ่น', 'พี่โน', 'Alex', 'Alex Kim'], i => 'Speaker ' + i);
    expect(mask('คุณนุ่นทดสอบ [04:42] พี่โนจะแจ้ง ALEX KIM และ Alex')).toBe(
      'Speaker 1 ทดสอบ [04:42] Speaker 2 จะแจ้ง Speaker 4 และ Speaker 3');
    expect(mask('Alexandra')).toBe('Alexandra');
  });
  it('saves each speaker preference separately and preserves the last saved value on failure', async () => {
    const store = useSettingsStore();
    const speakerOption = { key: 'hide_copy_speakers', hidden: true } as const;
    expect(await store.saveSummaryOptions({ speakerOption })).toBe(true);
    expect(store.settings.general).toMatchObject({
      hide_summary_speakers: false, hide_pdf_speakers: false, hide_copy_speakers: true,
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Disk full'));
    expect(await store.saveSummaryOptions({ speakerOption: { ...speakerOption, hidden: false } })).toBe(false);
    expect(store.settings.general.hide_copy_speakers).toBe(true);
  });
  it('persists detail with format and instructions atomically, without calling a model', async () => {
    const store = useSettingsStore();
    expect(await store.saveSummaryOptions({format: 'meeting', meeting_detail: 'detailed', instructions: 'Keep the reasons'})).toBe(true);
    expect(vi.mocked(invoke).mock.calls.map(([c]) => c)).toEqual(['settings_save']);
    expect(vi.mocked(invoke).mock.calls[0][1]).toMatchObject({ settings: {summary: {format: 'meeting', meeting_detail: 'detailed', instructions: 'Keep the reasons'}} });
    expect(store.settings.summary.meeting_detail).toBe('detailed');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Disk full'));
    expect(await store.saveSummaryOptions({meeting_detail: 'standard', instructions: 'Unsaved'})).toBe(false);
    expect(store.settings.summary.meeting_detail).toBe('detailed');
    expect(store.settings.summary.instructions).toBe('Keep the reasons');
  });
  it('saves format and prompt together without invoking a model', async () => {
    const store = useSettingsStore();
    expect(
      await store.saveSummaryOptions({
        format: 'custom',
        instructions: 'Write one paragraph',
      }),
    ).toBe(true);
    expect(store.settings.summary.format).toBe('custom');
    expect(store.settings.summary.instructions).toBe('Write one paragraph');
    expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).toEqual([
      'settings_save',
    ]);
    expect(vi.mocked(invoke).mock.calls[0][1]).toMatchObject({
      settings: {
        summary: { format: 'custom', instructions: 'Write one paragraph' },
      },
    });
  });
  it.each(['en', 'th'])(
    'offers all three summary formats without saving on open (%s)',
    async (locale) => {
      setLocale(locale);
      const context: { teleports?: Record<string, string> } = {};
      const html = await renderToString(
        createSSRApp(SummaryPromptEditor, { open: true }).use(
          getActivePinia()!,
        ),
        context,
      );
      const body = html + (context.teleports?.body ?? '');
      expect(body).toContain('value="meeting"');
      expect(body).toContain('value="key_points"');
      expect(body).toContain('value="custom"');
      expect(body).toContain(
        locale === 'th' ? 'สรุปตาม prompt ของฉัน' : 'My own prompt',
      );
      expect(invoke).not.toHaveBeenCalled();
    },
  );
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('copies without citations while preserving headings, nesting and non-time brackets', () => {
    const markdown =
      '## Decisions\n- Keep **owner** [00:05] [1:02:03]\n  - See [Document] at 12:34 [00:08]\n';
    expect(summaryForCopy(markdown, false)).toBe(
      '## Decisions\n- Keep **owner**\n  - See [Document] at 12:34\n',
    );
    expect(summaryForCopy(markdown, true)).toBe(markdown);
  });
  it('persists the hidden-time preference without changing provider or summary instructions', async () => {
    const store = useSettingsStore();
    store.settings.summary.instructions = 'Use the agreed owner';
    const originalSummary = { ...store.settings.summary };
    expect(await store.saveSummaryOptions({ showTimestamps: false })).toBe(
      true,
    );
    expect(store.settings.general.show_summary_timestamps).toBe(false);
    expect(store.settings.summary).toEqual(originalSummary);
    expect(invoke).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenCalledWith('settings_save', {
      settings: store.settings,
    });
  });
  it('saves a custom prompt without starting a summary request', async () => {
    const store = useSettingsStore();
    expect(
      await store.saveSummaryOptions({
        instructions: 'Focus on owners and deadlines',
      }),
    ).toBe(true);
    expect(store.settings.summary.instructions).toBe(
      'Focus on owners and deadlines',
    );
    expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).toEqual([
      'settings_save',
    ]);
  });
  it('keeps the saved prompt and view preference when persistence fails', async () => {
    const store = useSettingsStore();
    store.settings.general.show_summary_timestamps = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Disk full'));
    expect(
      await store.saveSummaryOptions({
        instructions: 'Unsaved',
        showTimestamps: false,
      }),
    ).toBe(false);
    expect(store.settings.summary.instructions).toBe('');
    expect(store.settings.general.show_summary_timestamps).toBe(true);
    expect(invoke).toHaveBeenCalledOnce();
  });
  it.each(['en', 'th'])(
    'shows an editable prompt, three examples and an explicit save (%s)',
    async (locale) => {
      setLocale(locale);
      useSettingsStore().settings.summary.instructions =
        '<script>Custom focus</script>';
      const context: { teleports?: Record<string, string> } = {};
      const html = await renderToString(
        createSSRApp(SummaryPromptEditor, { open: true }).use(
          getActivePinia()!,
        ),
        context,
      );
      const body = html + (context.teleports?.body ?? '');
      expect(body).toContain('<textarea');
      expect(body).toContain('&lt;script&gt;Custom focus&lt;/script&gt;');
      expect(body).not.toContain('<script>');
      expect(body).toContain(
        locale === 'th' ? 'สรุปผู้บริหาร' : 'Executive summary',
      );
      expect(body).toContain(
        locale === 'th' ? 'เน้นงานที่ต้องทำ' : 'Action-focused',
      );
      expect(body).toContain(
        locale === 'th' ? 'ประชุมทีมพัฒนา' : 'Development meeting',
      );
      expect(body).toContain(locale === 'th' ? 'บันทึกการตั้งค่า' : 'Save settings');
      expect(invoke).not.toHaveBeenCalled();
    },
  );
});
