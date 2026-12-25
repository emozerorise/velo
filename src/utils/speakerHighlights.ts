import type { ComputedRef, InjectionKey } from 'vue';
import type { Speakers } from './speakers';

// Keep a speaker's colour when a different speaker is renamed or left unnamed.
export function speakerRoster(data?: Speakers) {
  const used = new Set(data?.groups);
  return data?.names.flatMap((name, id) =>
    name && used.has(id) ? [{ name, tone: id % 8 }] : [],
  ) ?? [];
}

export function speakerMatcher(roster: ReturnType<typeof speakerRoster>) {
  const tones = new Map(roster.map(({ name, tone }) => [name, tone]));
  for (const { name, tone } of roster) {
    const polite = 'คุณ' + name;
    if (/^[ก-ฮ]/u.test(name) && !/^(คุณ|พี่|น้อง)/u.test(name) && !tones.has(polite)) {
      tones.set(polite, tone);
    }
  }
  const alternatives = [...tones.keys()].sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = alternatives.length ? new RegExp('(' + alternatives.join('|') + ')', 'gu') : null;
  return (text: string) => {
    if (!pattern) return [{ text, tone: undefined }];
    const pieces = text.split(pattern);
    return pieces.map((part, i) => {
      let tone = i % 2 ? tones.get(part) : undefined;
      // Thai verbs can immediately follow a titled name. Bare nicknames
      // can be ordinary words, so only colour standalone occurrences.
      if (tone !== undefined && !/^(คุณ|พี่|น้อง|ดร\.|อาจารย์)/u.test(part)
          && (/[\p{L}\p{N}\p{M}]$/u.test(pieces[i - 1]) || /^[\p{L}\p{N}\p{M}]/u.test(pieces[i + 1]))) {
        tone = undefined;
      }
      return { text: part, tone };
    }).filter(piece => piece.text);
  };
}

export const speakerHighlights: InjectionKey<ComputedRef<ReturnType<typeof speakerMatcher>>> =
  Symbol('speakerHighlights');
