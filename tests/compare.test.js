import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matches, normalise, similarity, wordsHeard } from '../shared/compare.js';

test('normalise strips case, punctuation and Latin accents', () => {
  assert.equal(normalise('¡Un café con leche, por favor!'), 'un cafe con leche por favor');
  assert.equal(normalise("Excusez-moi, où est la gare ?"), 'excusez moi ou est la gare');
});

test('normalise keeps Devanagari vowel signs and Japanese voicing marks', () => {
  assert.notEqual(normalise('कल'), normalise('कील'));
  assert.notEqual(normalise('は'), normalise('ば'));
  assert.equal(normalise('すみません、駅はどこですか？'), 'すみません 駅はどこですか');
});

test('similarity and matches accept close speech transcripts and reject wrong phrases', () => {
  assert.equal(similarity('hola', 'hola'), 1);
  assert.equal(matches('un cafe con leche por favor', 'Un café con leche, por favor.'), true);
  assert.equal(matches('un cafe con leche', 'Un café con leche, por favor.'), false);
  assert.equal(matches('すみません 駅はどこですか', 'すみません、駅はどこですか？'), true);
});

test('wordsHeard marks matched and missed words in order', () => {
  const result = wordsHeard('Un cafe por favor', 'Un café con leche, por favor.');
  assert.deepEqual(
    result.map((w) => w.ok),
    [true, true, false, false, true, true],
  );
});

test('wordsHeard keeps French punctuation with its word (a no-break space does not split)', () => {
  const phrase = 'Je peux payer par carte\u00A0?';
  const result = wordsHeard('je peux payer par carte', phrase);
  assert.deepEqual(
    result.map((w) => w.word),
    ['Je', 'peux', 'payer', 'par', 'carte\u00A0?'],
  );
  assert.ok(result.every((w) => w.ok));
  assert.equal(matches('je peux payer par carte', phrase), true);
});

test('wordsHeard matches apostrophe and hyphenated words cleanly', () => {
  const french = wordsHeard("Un café crème, s'il vous plaît.", "Un café crème, s'il vous plaît.");
  assert.ok(french.every((w) => w.ok), `Expected every chip ok, got ${JSON.stringify(french)}`);

  const hyphen = wordsHeard("Excusez-moi, qu'est-ce que c'est ?", "Excusez-moi, qu'est-ce que c'est ?");
  assert.ok(hyphen.every((w) => w.ok), `Expected every hyphen/elision chip ok, got ${JSON.stringify(hyphen)}`);

  const fused = wordsHeard('I dont know', "I don't know");
  assert.ok(fused.every((w) => w.ok), `Expected fused contraction ok, got ${JSON.stringify(fused)}`);
});

test('normalise folds German ß to ss and stays fast on long inputs', () => {
  assert.equal(matches('Ich heisse Alex, Strasse', 'Ich heiße Alex, Straße'), true);
  const longA = 'abcdefghij'.repeat(400);
  const longB = 'abcdefgkij'.repeat(400);
  const t0 = performance.now();
  const s = similarity(longA, longB);
  assert.ok(Number.isFinite(s) && performance.now() - t0 < 50);
});
