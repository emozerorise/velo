import { it, expect, vi } from 'vitest';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { saveMeetingPdf, renderMeetingPdf } from '@/services/meetingPdf';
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
