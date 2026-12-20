import { describe, expect, it } from 'vitest';
import { correctSpeaker, parseMeetingVtt, speakerAt, type MeetingLine } from '@/types/meeting';

describe('meeting speaker labels', () => {
  it('uses recorded time and keeps unlabelled audio unassigned', () => {
    const marks = [{ time: 5, person: 'a' }, { time: 11, person: 'b' }];
    expect(speakerAt(2, marks)).toBeNull();
    expect(speakerAt(5, marks)).toBe('a');
    expect(speakerAt(10, marks)).toBe('a');
    expect(speakerAt(11, marks)).toBe('b');
  });

  it('edits a source group without overwriting a previously corrected line', () => {
    const lines: MeetingLine[] = ['a', 'b', 'c', 'd'].map((id, index) => ({
      id, start: index, end: index + 1, text: id, group: id === 'd' ? null : 'source-1',
      person: null,
    }));
    const single = correctSpeaker(lines, 'b', 'other', false);
    const all = correctSpeaker(single, 'a', 'new', true);
    expect(all.map(line => line.person)).toEqual(['new', 'other', 'new', null]);
    expect(correctSpeaker(lines, 'd', 'new', true).map(line => line.person)).toEqual([null, null, null, 'new']);
  });

  it('imports VTT speakers and adjusts the clock while ignoring matching metadata blocks', () => {
    const { lines, people } = parseMeetingVtt(
      'WEBVTT\r\n\r\nNOTE meta\r\n00:00.000 --> 00:03.000\r\nIgnore\r\n\r\n1\r\n00:02.500 --> 00:05.000\r\n<v Ann>Hello &amp; hi</v>\r\n\r\n00:06.000 --> 00:07.000\r\nSomchai: OK', 1,
    );
    expect(people.map(person => person.name)).toEqual(['Ann', 'Somchai']);
    expect(lines.map(({ start, end, text }) => [start, end, text])).toEqual([[3.5, 6, 'Hello & hi'], [7, 8, 'OK']]);
    expect(parseMeetingVtt('random file', 0).lines).toEqual([]);
  });
});
