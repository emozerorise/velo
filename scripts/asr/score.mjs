// Keep the original synthetic comparison's number table frozen across models.
const numbers = new Map([
  ['ยี่สิบสาม', '23'],
  ['สิบห้า', '15'],
  ['เก้า', '9'],
]);
// Match the whole numeral first so สิบเก้า cannot count as a hit for 9.
const numeral =
  /(?:ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|ร้อย|พัน|หมื่น|แสน|ล้าน)+/gu;
function normalize(text) {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(numeral, (word) => numbers.get(word) ?? word);
}

function characters(text) {
  return Array.from(normalize(text).replace(/[\s\p{P}]/gu, ''));
}

function distance(a, b) {
  const costs = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = costs[0];
    costs[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = costs[j];
      costs[j] = Math.min(
        above + 1,
        costs[j - 1] + 1,
        diagonal + Number(a[i - 1] !== b[j - 1]),
      );
      diagonal = above;
    }
  }
  return costs[b.length];
}

const aliases = new Map([
  ['api', ['เอพีไอ']],
  ['support', ['ซัพพอร์ต', 'ซัพพอร์ท']],
]);
function occurrences(text, term) {
  const source = normalize(text);
  return [term, ...(aliases.get(term) ?? [])].reduce((count, word) => {
    const literal = word.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    const pattern = /^\d+$/.test(word)
      ? '(?<!\\d)' + literal + '(?!\\d)'
      : /^[a-z]/.test(word)
        ? '(?<![a-z0-9])' + literal + '(?![a-z0-9])'
        : literal;
    return count + (source.match(new RegExp(pattern, 'gu'))?.length ?? 0);
  }, 0);
}

const ratio = (n, d) => (d ? n / d : null);

export function score(rows) {
  let edits = 0,
    chars = 0,
    mixedEdits = 0,
    mixedChars = 0,
    expected = 0,
    hits = 0,
    falseTerms = 0,
    audio = 0,
    elapsed = 0;
  for (const {
    group,
    reference,
    hypothesis,
    terms,
    audioMs,
    elapsedMs,
  } of rows) {
    if (
      !Number.isFinite(audioMs) ||
      audioMs <= 0 ||
      !Number.isFinite(elapsedMs) ||
      elapsedMs < 0 ||
      !['thai', 'mixed', 'silence'].includes(group) ||
      !Array.isArray(terms)
    )
      throw new Error('Invalid ASR row');
    const ref = characters(reference);
    const errors = distance(ref, characters(hypothesis));
    edits += errors;
    chars += ref.length;
    if (group === 'mixed') {
      mixedEdits += errors;
      mixedChars += ref.length;
    }
    for (const term of new Set(terms.map((t) => normalize(t.trim())))) {
      if (!term) throw new Error('Empty term');
      const wanted = occurrences(reference, term);
      const found = occurrences(hypothesis, term);
      expected += wanted;
      hits += Math.min(wanted, found);
      falseTerms += Math.max(0, found - wanted);
    }
    audio += audioMs;
    elapsed += elapsedMs;
  }
  return {
    cer: ratio(edits, chars),
    mixedCer: ratio(mixedEdits, mixedChars),
    termRecall: ratio(hits, expected),
    falseTerms,
    rtf: ratio(elapsed, audio),
  };
}
