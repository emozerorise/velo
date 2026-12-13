import { expect, it } from 'vitest';
import { meetSpeaker, type MeetCue } from '@/types/meetingCaptions';

it('uses text and nearby time when captions arrive late in Thai or English', () => {
  const cues: MeetCue[] = [
    { id: 'old', speaker: 'Ann', text: 'นัดตรวจเอกสารวันจันทร์', start: 4, end: 5 },
    { id: 'a', speaker: 'Somchai', text: 'พรุ่งนี้เรานัดตรวจเอกสารวันจันทร์นะครับ', start: 23, end: 25 },
    { id: 'b', speaker: 'Ann', text: 'We will send the report on Friday.', start: 29, end: 31 },
  ];
  expect(meetSpeaker({ start: 19, end: 21, text: 'นัดตรวจเอกสาร วันจันทร์' }, cues)).toBe('Somchai');
  expect(meetSpeaker({ start: 27, end: 29, text: 'We will send the report on Friday' }, cues)).toBe('Ann');
});

it('leaves nearby unrelated, tiny or ambiguous phrases unnamed', () => {
  const cues: MeetCue[] = [
    { id: 'a', speaker: 'Ann', text: 'Check the inventory list today', start: 16, end: 18 },
    { id: 'b', speaker: 'Bo', text: 'Check the inventory list today', start: 16, end: 18 },
    { id: 'c', speaker: 'Bo', text: 'ครับ', start: 18, end: 19 },
  ];
  expect(meetSpeaker({ start: 14, end: 16, text: 'Check the inventory list today' }, cues)).toBeNull();
  expect(meetSpeaker({ start: 18, end: 19, text: 'ครับ' }, cues)).toBeNull();
  expect(meetSpeaker({ start: 14, end: 16, text: 'Update the customer tomorrow' }, cues)).toBeNull();
});
