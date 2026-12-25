import { describe, expect, it } from 'vitest';
import { speakerMatcher, speakerRoster } from '@/utils/speakerHighlights';

describe('summary speaker colours', () => {
  it('keeps the same colours for polite forms and names next to Thai verbs', () => {
    const roster = speakerRoster({ names: ['มายด์', 'พี่ต้น', 'Unused'], groups: [1, 0], revision: 1 });
    const text = 'คุณมายด์เสนอให้พี่ต้นตรวจ และคุณมายด์ยืนยัน';
    const parts = speakerMatcher(roster)(text);
    expect(parts.map(p => p.text).join('')).toBe(text);
    expect(parts.filter(p => p.tone !== undefined).map(p => p.tone)).toEqual([0, 1, 0]);
    expect(speakerRoster({ names: ['', 'พี่ต้น'], groups: [1], revision: 2 })).toEqual([roster[1]]);
  });

  it('avoids partial bare nicknames and treats punctuation as literal text', () => {
    const match = speakerMatcher([{ name: 'งาน', tone: 0 }, { name: 'A+B', tone: 1 }]);
    expect(match('รายงาน A+B AAB').filter(p => p.tone !== undefined))
      .toEqual([{ text: 'A+B', tone: 1 }]);
  });
});
