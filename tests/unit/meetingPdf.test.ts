import { it, expect, vi } from 'vitest';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { pdfTimeline, saveMeetingPdf, renderMeetingPdf } from '@/services/meetingPdf';
import { groupSummarySections } from '@/utils/summaryMarkdown';

vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn() }));

const doc = {
  title: 'ทบทวนผลทดสอบ UAT',
  date: 'สรุปเมื่อ 17 ธ.ค. 2569',
  duration: '40:34',
  speakers: 'ผู้พูดที่ยืนยันแล้ว · มิน, กานต์',
  warning: '',
  sections: groupSummarySections(
    '## ภาพรวม\nทีมทดสอบพบว่าระบบแจ้งเตือนล่าช้า จึงตกลงตรวจสอบก่อนเปิดใช้จริง [00:10]\n## งานที่ต้องทำ\n| ผู้รับผิดชอบ | งาน | กำหนดส่ง |\n|---|---|---|\n| มิน | เพิ่มชุดทดสอบ | 22 ธ.ค. |',
  ),
  moments: [{ start: 10, title: 'ตรวจสอบก่อนเปิดใช้จริง', text: 'ตรวจสอบ' }],
};
it('does not write after cancel or when a non-PDF is chosen', async () => {
  vi.mocked(save).mockResolvedValueOnce(null).mockResolvedValueOnce('/notes.md');
  expect(await saveMeetingPdf(doc)).toBe('cancel');
  expect(await saveMeetingPdf(doc)).toBe('invalid');
  expect(writeFile).not.toHaveBeenCalled();
});
it('writes real PDF bytes with a local Thai font and supports long meetings', async () => {
  vi.mocked(save).mockResolvedValueOnce('/sample.pdf');
  expect(await saveMeetingPdf(doc)).toBe('saved');
  const [file, bytes] = vi.mocked(writeFile).mock.calls[0];
  expect(file).toBe('/sample.pdf');
  expect(bytes).toBeInstanceOf(Uint8Array);
  expect(Buffer.from(bytes as Uint8Array).toString('latin1')).toContain('%PDF-');
  const long = await renderMeetingPdf({
    ...doc,
    sections: Array.from({ length: 16 }, () => doc.sections).flat(),
  });
  expect(
    Buffer.from(long)
      .toString('latin1')
      .match(/\/Type \/Page\b/g)?.length,
  ).toBeGreaterThan(1);
});

it('groups only consecutive identical PDF entries without changing playback references', () => {
  const moments = [7, 13, 17, 25, 3599, 3602].map((start) => ({
    start,
    title: start === 25 ? 'ผู้พูด 2' : 'ผู้พูด 1',
    text: String(start),
  }));
  expect(pdfTimeline(moments).map((row) => row.time)).toEqual([
    '00:07–00:17',
    '00:25',
    '59:59–01:00:02',
  ]);
  expect(moments).toHaveLength(6);
  expect(pdfTimeline([])).toEqual([]);
});

it('saves the preview buffer unchanged', async () => {
  const bytes = await renderMeetingPdf(doc);
  vi.mocked(save).mockResolvedValueOnce('/preview.pdf');
  expect(await saveMeetingPdf(doc, bytes)).toBe('saved');
  expect(vi.mocked(writeFile).mock.calls.at(-1)?.[1]).toBe(bytes);
});
