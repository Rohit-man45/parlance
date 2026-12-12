import { test } from 'node:test';
import assert from 'node:assert/strict';

import { FOUNDATIONS, foundationFor } from '../shared/foundations.js';
import { SCENARIOS, scenarioById } from '../shared/scenarios.js';
import { LANGUAGES, LEVELS, lineIn } from '../shared/languages.js';

const IDS = ['cafe', 'directions', 'doctor', 'hotel', 'shopping', 'help', 'work', 'friends', 'interview', 'pitch'];
/** Scenes the learner opens have 8 lines; scenes the other person opens have 9. Both end with the other person. */
const LEARNER_OPENS = ['directions', 'help', 'pitch'];
const CODES = LANGUAGES.map((l) => l.code);
const LATIN = ['en', 'es', 'fr', 'de', 'it', 'pt'];
const PAIRED = ['hi', 'ja'];

const DEVANAGARI = /[\u0900-\u097F]/;
const KANA_OR_KANJI = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF]/;

const filled = (value) => typeof value === 'string' && value.trim().length > 0;

/** Every line of every scenario, with a readable label for failure messages. */
const allLines = () =>
  SCENARIOS.flatMap((scenario) =>
    scenario.lines.map((line, i) => ({ line, where: `${scenario.id} line ${i + 1}` })),
  );

test('the content file covers exactly the languages Parlance teaches', () => {
  assert.deepEqual([...CODES].sort(), [...LATIN, ...PAIRED].sort());
});

test('there are 10 scenarios with the expected ids, in order', () => {
  assert.equal(SCENARIOS.length, 10);
  assert.deepEqual(SCENARIOS.map((s) => s.id), IDS);
  assert.equal(new Set(SCENARIOS.map((s) => s.id)).size, SCENARIOS.length);
});

test('every beginner foundation module resolves cleanly for all 8 languages', () => {
  assert.deepEqual(
    FOUNDATIONS.map((f) => f.id),
    ['sounds', 'words', 'sentences', 'paragraphs'],
  );
  for (const mod of FOUNDATIONS) {
    for (const learns of CODES) {
      const speaks = learns === 'en' ? 'es' : 'en';
      const data = foundationFor(mod.id, { learns, speaks });
      assert.ok(data && data.items.length >= 3, `${mod.id}/${learns} has items`);
      if (mod.id === 'sentences') {
        for (const item of data.items) {
          assert.ok(item.tiles.length >= 2, `${learns} sentence ${item.id} has word tiles`);
          assert.equal(item.shuffled.length, item.tiles.length);
        }
      }
      if (mod.id === 'paragraphs') {
        for (const item of data.items) {
          assert.equal(item.sentences.length, 3, `${learns} paragraph ${item.id} has 3 sentences`);
        }
      }
    }
  }
});

test('every scenario has complete metadata and a known level', () => {
  const levels = LEVELS.map((l) => l.id);
  for (const scenario of SCENARIOS) {
    for (const key of ['title', 'role', 'goal']) {
      assert.ok(filled(scenario[key]), `${scenario.id}: ${key} is empty`);
    }
    assert.ok(levels.includes(scenario.level), `${scenario.id}: unknown level ${scenario.level}`);
  }
});

test('every scenario alternates speakers, ends with the other person, and has 4 learner lines', () => {
  for (const scenario of SCENARIOS) {
    assert.ok(Array.isArray(scenario.lines), `${scenario.id}: lines is not an array`);
    const learnerOpens = LEARNER_OPENS.includes(scenario.id);
    assert.equal(scenario.lines.length, learnerOpens ? 8 : 9, `${scenario.id}: line count`);
    assert.equal(scenario.lines[0].who, learnerOpens ? 'you' : 'them', `${scenario.id}: who opens`);
    assert.equal(scenario.lines.at(-1).who, 'them', `${scenario.id}: the last line must be the other person`);
    scenario.lines.forEach((line, i) => {
      assert.ok(['them', 'you'].includes(line.who), `${scenario.id} line ${i + 1}: who is ${line.who}`);
      if (i > 0) {
        assert.notEqual(line.who, scenario.lines[i - 1].who, `${scenario.id} line ${i + 1}: who does not alternate`);
      }
    });
    assert.equal(scenario.lines.filter((line) => line.who === 'you').length, 4, `${scenario.id}: learner lines`);
  }
});

test('every line is written in every language', () => {
  for (const { line, where } of allLines()) {
    for (const code of CODES) {
      assert.ok(code in line, `${where}: missing ${code}`);
    }
    for (const code of LATIN) {
      assert.ok(filled(line[code]), `${where}: ${code} is not a non-empty string`);
    }
    for (const code of PAIRED) {
      const value = line[code];
      assert.ok(Array.isArray(value) && value.length === 2, `${where}: ${code} is not a [text, roman] pair`);
      assert.ok(filled(value[0]), `${where}: ${code} text is empty`);
      assert.ok(filled(value[1]), `${where}: ${code} romanization is empty`);
    }
  }
});

test('Hindi and Japanese use their own script, and romanizations do not', () => {
  for (const { line, where } of allLines()) {
    const [hiText, hiRoman] = line.hi;
    const [jaText, jaRoman] = line.ja;
    assert.match(hiText, DEVANAGARI, `${where}: hi text has no Devanagari`);
    assert.match(jaText, KANA_OR_KANJI, `${where}: ja text has no kana or kanji`);
    for (const [code, roman] of [['hi', hiRoman], ['ja', jaRoman]]) {
      assert.doesNotMatch(roman, DEVANAGARI, `${where}: ${code} romanization contains Devanagari`);
      assert.doesNotMatch(roman, KANA_OR_KANJI, `${where}: ${code} romanization contains kana or kanji`);
    }
  }
});

test('lineIn returns text for every language and for Hinglish', () => {
  for (const { line, where } of allLines()) {
    for (const code of CODES) {
      assert.ok(filled(lineIn(line, code).text), `${where}: lineIn(${code}) has no text`);
    }
    for (const code of PAIRED) {
      assert.equal(lineIn(line, code).roman, line[code][1], `${where}: lineIn(${code}) roman`);
    }
    const hinglish = lineIn(line, 'hi-Latn');
    assert.ok(filled(hinglish.text), `${where}: lineIn(hi-Latn) has no text`);
    assert.equal(hinglish.text, line.hi[1], `${where}: lineIn(hi-Latn) is not the Hindi romanization`);
  }
});

/** The kinds of usage note the interface knows how to phrase ("tip.<kind>" in src/i18n). */
const TIP_KINDS = { womenSay: true, toWoman: true, womenWrite: true, cafeCreme: false }; // true = needs a quoted phrase

test('tips, when present, are [kind, text] for a known language and a known kind', () => {
  for (const { line, where } of allLines()) {
    if (!('tips' in line)) continue;
    assert.ok(line.tips && typeof line.tips === 'object' && !Array.isArray(line.tips), `${where}: tips is not an object`);
    const entries = Object.entries(line.tips);
    assert.ok(entries.length > 0, `${where}: tips is empty`);
    for (const [code, tip] of entries) {
      assert.ok(CODES.includes(code), `${where}: tip for unknown language ${code}`);
      assert.ok(Array.isArray(tip), `${where}: tip for ${code} is not [kind, text]`);
      const [kind, text] = tip;
      assert.ok(kind in TIP_KINDS, `${where}: unknown tip kind ${kind}`);
      if (TIP_KINDS[kind]) assert.ok(filled(text), `${where}: tip ${kind} for ${code} needs its phrase`);
    }
  }
});

test('Spanish questions and exclamations open with ¿ and ¡', () => {
  for (const { line, where } of allLines()) {
    if (line.es.includes('?')) assert.ok(line.es.includes('¿'), `${where}: es has ? without ¿`);
    if (line.es.includes('!')) assert.ok(line.es.includes('¡'), `${where}: es has ! without ¡`);
    if (line.es.includes('¿')) assert.ok(line.es.includes('?'), `${where}: es has ¿ without ?`);
    if (line.es.includes('¡')) assert.ok(line.es.includes('!'), `${where}: es has ¡ without !`);
  }
});

test('French puts a no-break space before ? and !, so the mark never drops onto a line of its own', () => {
  for (const { line, where } of allLines()) {
    assert.doesNotMatch(line.fr, /[^\u00A0\u202F][?!]/, `${where}: fr has ? or ! without a no-break space before it`);
  }
});

test('scenarioById finds a scenario by id', () => {
  const cafe = scenarioById('cafe');
  assert.equal(cafe, SCENARIOS[0]);
  assert.equal(cafe.id, 'cafe');
  assert.equal(cafe.title, 'Ordering at a café');
  assert.equal(scenarioById('nope'), undefined);
});
