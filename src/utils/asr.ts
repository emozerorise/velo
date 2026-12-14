import support from '../../scripts/asr/support-keywords.txt?raw';

export interface Term {
  text: string;
  spoken: string[];
}
export interface AsrOptions {
  mode?: import('./asrProfile').Mode;
  model: 'whisper' | 'typhoon' | 'auto';
  threads: null | 2 | 4;
  vad: boolean;
  enabled: boolean;
  dictionary: Term[];
}
export function defaults(): AsrOptions {
  return {
    model: 'whisper',
    threads: null,
    vad: false,
    enabled: false,
    dictionary: [],
  };
}
function word(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    [...value.trim()].length > 80 ||
    /[=|,]/.test(value) ||
    [...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    throw new Error('Invalid term');
  return value.trim();
}
export function dictionary(input: unknown): Term[] {
  if (!Array.isArray(input) || input.length > 100)
    throw new Error('Invalid dictionary');
  const seen = new Set<string>();
  const result = input.map((entry: unknown) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      !('text' in entry) ||
      !('spoken' in entry) ||
      !Array.isArray(entry.spoken) ||
      entry.spoken.length > 8
    )
      throw new Error('Invalid dictionary entry');
    const text = word(entry.text);
    if (seen.has(text.toLowerCase())) throw new Error('Duplicate term');
    seen.add(text.toLowerCase());
    return { text, spoken: entry.spoken.map(word) };
  });
  if (new TextEncoder().encode(JSON.stringify(result)).length > 24000)
    throw new Error('Dictionary too large');
  return result;
}
export function parseTerms(input = support) {
  return dictionary(
    input
      .split(/\r?\n/)
      .filter((s) => s.trim())
      .map((line) => {
        const [text, spoken, ...rest] = line.split('=');
        if (rest.length) throw new Error('Invalid pronunciation');
        return { text, spoken: spoken === undefined ? [] : spoken.split('|') };
      }),
  );
}
export function formatTerms(terms: Term[]) {
  return terms
    .map(({ text, spoken }) =>
      spoken.length ? text + ' = ' + spoken.join(' | ') : text,
    )
    .join('\n');
}
