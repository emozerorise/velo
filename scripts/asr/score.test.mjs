import test from 'node:test';
import assert from 'node:assert/strict';
import { score } from './score.mjs';

function row(reference, hypothesis, terms = []) {
  return {
    group: 'thai',
    reference,
    hypothesis,
    terms,
    audioMs: 100,
    elapsedMs: 25,
  };
}
test('weighted_cer', () => {
  const result = score([
    row('ab', 'a'),
    { ...row('12345678', '12345678'), group: 'mixed', audioMs: 400 },
  ]);
  assert.equal(result.cer, 0.1);
  assert.equal(result.mixedCer, 0);
  assert.equal(result.rtf, 0.1);
});
test('critical_terms', () => {
  const result = score([
    row('ไม่ปิด ticket 123', 'ปิด TICKET 124', ['ไม่', 'ticket', '123']),
  ]);
  assert.equal(result.termRecall, 1 / 3);
  assert.equal(score([row('123', '1234', ['123'])]).termRecall, 0);
});
test('silence', () => {
  const result = score([row('', 'IGENCO', ['IGENCO'])]);
  assert.equal(result.falseTerms, 1);
  assert.equal(result.cer, null);
  assert.equal(result.termRecall, null);
});
test('aliases affect only recall', () => {
  const result = score([row('API', 'เอพีไอ', ['API'])]);
  assert.equal(result.termRecall, 1);
  assert.ok(result.cer > 0);
});
test('normalization and repeated words', () => {
  const result = score([
    row('เก้า, สิบห้า ยี่สิบสาม API API', '9 15 23 api', ['API']),
  ]);
  assert.equal(result.termRecall, 0.5);
  assert.equal(result.cer, 3 / 11);
  assert.equal(score([row('API', 'rapid', ['API'])]).termRecall, 0);
});
test('reject invalid duration', () => {
  assert.throws(() => score([{ ...row('a', 'b'), audioMs: 0 }]));
});
test('do not count part of a longer Thai number', () => {
  assert.equal(score([row('เก้า', 'สิบเก้า', ['9'])]).termRecall, 0);
  assert.equal(score([row('สิบห้า', 'ยี่สิบห้า', ['15'])]).termRecall, 0);
  assert.equal(score([row('เก้า', 'เก้าสิบ', ['9'])]).termRecall, 0);
});
test('negation in the wrong utterance counts as a miss and an insertion', () => {
  const result = score([
    row('ไม่ปิด', 'ปิด', ['ไม่']),
    row('เปิด', 'ไม่เปิด', ['ไม่']),
  ]);
  assert.equal(result.termRecall, 0);
  assert.equal(result.falseTerms, 1);
});
