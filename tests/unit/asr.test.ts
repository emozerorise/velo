import { choose } from '@/utils/asrProfile';
import { it, expect } from 'vitest';
import { defaults, dictionary, parseTerms, formatTerms } from '@/utils/asr';
it('preserves the legacy automatic setting when no benchmark is available', () => {
  const options = { ...defaults(), model: 'auto' as const };
  const pick = (lang: string, ready: boolean) =>
    choose(options, lang, 'auto', { ready: true, typhoon_ready: ready }, null)
      .model;
  expect(pick('th', false)).toBe('whisper');
  expect(pick('auto', true)).toBe('whisper');
  expect(pick('th', true)).toBe('typhoon');
});
it('round trips pronunciations and plain entries through JSON', () => {
  const terms = parseTerms('API = เอพีไอ | เอ พี ไอ\nDatabase');
  expect(dictionary(JSON.parse(JSON.stringify(terms)))).toEqual(terms);
  expect(parseTerms(formatTerms(terms))).toEqual(terms);
  expect(parseTerms().find((t) => t.text === 'Workflow')?.spoken).toContain(
    'เวิร์คโฟลว์',
  );
});
it('rejects duplicate, malformed and oversized imports', () => {
  expect(() => parseTerms('api\nAPI')).toThrow();
  expect(() => parseTerms('a = | b')).toThrow();
  expect(() => dictionary([{ text: 'oops', spoken: 'text' }])).toThrow();
  expect(() => parseTerms('a'.repeat(81))).toThrow();
});
