import { expect, it } from 'vitest';
import { pdfSections, readingSections, taskColumn } from '@/utils/summaryReading';
import { groupSummarySections } from '@/utils/summaryMarkdown';
import { prose } from '@/utils/meetingReader';

const labels = { title: 'งานติดตาม', headers: ['งาน', 'ผู้รับผิดชอบ', 'กำหนดส่ง'], unknown: 'ไม่ระบุ' };
const source = groupSummarySections([
  '## ขั้นตอนถัดไป',
  'ขอให้ส่งวิดีโอ [08:28] พี่โนจะแจ้งทีม [08:15] [08:16] คุณนุ่นเสนอให้แก้ก่อน [07:49]',
  '## ปัญหา',
  'คุณนุ่นทดสอบ [04:50] พี่โนให้แก้ไข [04:54]',
].join('\n'));

it('groups cited next steps at the end without inferring an owner from a mention', () => {
  const result = readingSections(source, ['นุ่น', 'พี่โน'], null, labels);
  expect(result.map(s => s.title)).toEqual(['ปัญหา', 'งานติดตาม']);
  const table = result[1].nodes[0];
  if (table.type !== 'table') throw new Error('Expected task table');
  expect(table.rows.map(row => row.map(prose))).toEqual([
    ['ขอให้ส่งวิดีโอ', 'ไม่ระบุ', 'ไม่ระบุ'],
    ['พี่โนจะแจ้งทีม', 'ไม่ระบุ', 'ไม่ระบุ'],
    ['คุณนุ่นเสนอให้แก้ก่อน', 'ไม่ระบุ', 'ไม่ระบุ'],
  ]);
  expect(table.rows[1][0].filter(p => p.type === 'stamp')).toHaveLength(2);
  expect(source[0].nodes[0].type).toBe('paragraph');
});

it('filters individual mentions and rows even when colours repeat', () => {
  const result = readingSections(source, ['นุ่น', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'พี่โน'], 'พี่โน', labels);
  expect(JSON.stringify(result)).not.toContain('นุ่น');
  expect(JSON.stringify(result)).toContain('พี่โนให้แก้ไข');
  const table = result[1].nodes[0];
  if (table.type !== 'table') throw new Error('Expected task table');
  expect(table.rows.map(row => prose(row[0]))).toEqual(['พี่โนจะแจ้งทีม']);
  expect(readingSections(source, ['Alice'], 'Alice', labels)).toEqual([]);
});

it('keeps declared owner and due date together when filtering', () => {
  const data = groupSummarySections('## Next steps\n- Owner: Alex | Task: Test | Due: Friday\n- Owner: Pat | Task: Review | Due: Monday');
  const table = readingSections(data, ['Alex', 'Pat'], 'Pat', labels)[0].nodes[0];
  if (table.type !== 'table') throw new Error('Expected task table');
  expect(table.rows.map(row => row.map(prose))).toEqual([['Review', 'Pat', 'Monday']]);
});

it('splits cited points, preserves qualifications and avoids crediting a mixed point to one speaker', () => {
  const data = groupSummarySections('คุณนุ่นเสนอให้แยก [00:10] [00:12] รอทดสอบ [00:14] [00:16] ยังไม่สรุป');
  const byTime = new Map([[10, 'นุ่น'], [12, 'นุ่น'], [14, 'นุ่น'], [16, 'พี่โน']]);
  const result = readingSections(data, ['นุ่น', 'พี่โน'], null, labels, true, byTime);
  const points = result[0].nodes.filter(n => n.type === 'paragraph');
  expect(points.map(p => p.speaker)).toEqual(['คุณนุ่น', undefined]);
  expect(points.map(p => prose(p.parts))).toEqual(['เสนอให้แยก', 'รอทดสอบ ยังไม่สรุป']);
  expect(readingSections(data, ['นุ่น', 'พี่โน'], 'พี่โน', labels, true, byTime)[0].nodes).toHaveLength(1);
});

it.each([true, false])('keeps three follow-up rows in the PDF when showTimes is %s', showTimes => {
  const sections = pdfSections(source, labels, showTimes);
  expect(sections.map(section => section.title)).toEqual(['ปัญหา', 'งานติดตาม']);
  const table = sections[1].nodes[0];
  if (table.type !== 'table') throw new Error('Expected task table');
  expect(taskColumn(table.headers)).toBe(0);
  expect(table.rows).toHaveLength(3);
  expect(table.rows[1][0].some(part => part.type === 'stamp')).toBe(showTimes);
  expect(table.rows[1].map(prose)).toEqual(['พี่โนจะแจ้งทีม', 'ไม่ระบุ', 'ไม่ระบุ']);
});
