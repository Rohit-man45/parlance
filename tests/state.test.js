/**
 * Tests for shared/state.js: the one shape a learner's state is kept in, and
 * the join that puts two copies of it together.
 *
 * The first half checks each function on examples. The second half checks
 * the promises the file makes with random cases: cleaning takes anything and
 * is the same done twice; the join gives the same result whichever copy comes
 * first, however the copies are grouped and however often it is repeated.
 *
 * The random cases come from a small generator with a seed, written here, so
 * the same cases run every time and a failure names the seed that shows it.
 * Nothing reads the clock: every call is given the time.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PROFILE, LANGUAGES, SPOKEN } from '../shared/languages.js';
import { AHEAD, LIMITS, STATE_BYTES, cleanCards, cleanGone, cleanProfile, cleanProgress, cleanState, emptyState, joinStates, sameState, validLearns, validLevel, validSpeaks } from '../shared/state.js';

/* ---------- Helpers ---------- */

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 0, 15, 12);

const STATE_KEYS = ['epoch', 'profile', 'profileAt', 'progress', 'cards', 'gone'];
const PROFILE_KEYS = ['speaks', 'learns', 'level'];
const CARD_KEYS = ['id', 'lang', 'locale', 'text', 'roman', 'meaning', 'from', 'ease', 'interval', 'reps', 'due', 'at'];
/** Keys that reach the prototype of an object when they are set carelessly. */
const UNSAFE = ['__proto__', 'constructor', 'prototype'];
/** Names every object already answers to, because Object.prototype has them. */
const INHERITED = ['toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__'];

/** Sets a key the way JSON.parse does: as a property of the object itself, also when the key is __proto__. */
const put = (object, key, value) => Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true });

/** A saved phrase with every field in range. */
const card = (text, at, more = {}) => ({ lang: 'es', locale: 'es-ES', text, roman: '', meaning: `(${text})`, from: 'Café', ease: 2.5, interval: 0, reps: 0, due: at, at, ...more });

/** The same card as cleanCards gives it back under this id. */
const cleanCard = (id, text, at, more = {}) => ({ id, ...card(text, at, more) });

/** A clean state made from the parts that are named; the rest is empty. */
const stateOf = (parts, now = NOW) => cleanState(parts, now);

/** How large an entry counts against the two size limits: its length as JSON, key and value together. */
const sizeOf = (entry) => JSON.stringify(entry).length;
const sizeOfAll = (object) => Object.entries(object).reduce((sum, entry) => sum + sizeOf(entry), 0);

/** The order in which an object lists these keys when they are put into it in sorted order. */
const inOrder = (keys) => Object.keys(Object.fromEntries([...keys].sort().map((key) => [key, 0])));

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/**
 * Everything a clean state promises, checked field by field: every field is
 * there and in range, keys are in order, nothing is over a limit, and no key
 * could reach a prototype. `latest` is the latest time anything may carry.
 */
function assertClean(state, latest = NOW + AHEAD) {
  const plain = (value, what) => assert.equal(Object.getPrototypeOf(value), Object.prototype, `${what} is a plain object`);
  const safe = (key, what) => assert.ok(typeof key === 'string' && key.length > 0 && !UNSAFE.includes(key), `${what}: ${JSON.stringify(key)}`);
  const time = (value, what) => assert.ok(Number.isInteger(value) && value >= 0 && value <= latest, `${what}: ${value}`);

  plain(state, 'the state');
  assert.deepEqual(Object.keys(state), STATE_KEYS);
  assert.ok(Number.isInteger(state.epoch) && state.epoch >= 0 && state.epoch <= 1_000_000, `epoch: ${state.epoch}`);

  plain(state.profile, 'the profile');
  assert.deepEqual(Object.keys(state.profile), PROFILE_KEYS);
  assert.ok(validSpeaks(state.profile.speaks) && validLearns(state.profile.learns) && validLevel(state.profile.level), `profile: ${JSON.stringify(state.profile)}`);
  assert.notEqual(state.profile.speaks.split('-')[0], state.profile.learns, 'the language learned is not the one spoken');
  time(state.profileAt, 'profileAt');

  plain(state.progress, 'progress');
  const keys = Object.keys(state.progress);
  assert.ok(keys.length <= LIMITS.progress, `${keys.length} progress keys`);
  assert.deepEqual(keys, inOrder(keys));
  for (const key of keys) {
    safe(key, 'a progress key');
    plain(state.progress[key], 'a progress entry');
    const flags = Object.keys(state.progress[key]);
    assert.ok(flags.length >= 1 && flags.length <= 8, `${flags.length} steps under ${key}`);
    assert.deepEqual(flags, [...flags].sort());
    for (const flag of flags) {
      assert.match(flag, /^[a-zA-Z]{1,16}$/);
      safe(flag, 'a step');
      assert.equal(state.progress[key][flag], true);
    }
  }

  plain(state.cards, 'cards');
  const ids = Object.keys(state.cards);
  assert.ok(ids.length <= LIMITS.cards, `${ids.length} cards`);
  assert.ok(sizeOfAll(state.cards) <= LIMITS.cardChars, `${sizeOfAll(state.cards)} characters of cards`);
  assert.deepEqual(ids, inOrder(ids));
  for (const id of ids) {
    const c = state.cards[id];
    safe(id, 'a card id');
    assert.ok(id.length <= LIMITS.id);
    plain(c, 'a card');
    assert.deepEqual(Object.keys(c), CARD_KEYS);
    assert.equal(c.id, id);
    assert.ok(validLearns(c.lang), `lang: ${c.lang}`);
    assert.ok(typeof c.locale === 'string' && c.locale.length >= 1 && c.locale.length <= 20, `locale: ${c.locale}`);
    assert.ok(typeof c.text === 'string' && c.text.length <= LIMITS.text);
    assert.notEqual(c.text.trim(), '', `the card ${JSON.stringify(id)} has no text`);
    assert.ok(typeof c.roman === 'string' && c.roman.length <= LIMITS.roman);
    assert.ok(typeof c.meaning === 'string' && c.meaning.length <= LIMITS.meaning);
    assert.ok(typeof c.from === 'string' && c.from.length <= LIMITS.from);
    assert.ok(typeof c.ease === 'number' && c.ease >= 1.3 && c.ease <= 3.5, `ease: ${c.ease}`);
    assert.ok(typeof c.interval === 'number' && c.interval >= 0 && c.interval <= 3650, `interval: ${c.interval}`);
    assert.ok(Number.isInteger(c.reps) && c.reps >= 0, `reps: ${c.reps}`);
    assert.ok(Number.isFinite(c.due), `due: ${c.due}`);
    time(c.at, 'at');
  }

  plain(state.gone, 'gone');
  const removed = Object.keys(state.gone);
  assert.ok(removed.length <= LIMITS.gone, `${removed.length} removals`);
  assert.ok(sizeOfAll(state.gone) <= LIMITS.goneChars, `${sizeOfAll(state.gone)} characters of removals`);
  assert.deepEqual(removed, inOrder(removed));
  for (const id of removed) {
    safe(id, 'a removed id');
    assert.ok(id.length <= LIMITS.id);
    time(state.gone[id], 'a removal');
    assert.ok(state.gone[id] > 0);
    assert.ok(!Object.hasOwn(state.cards, id), `${JSON.stringify(id)} is both kept and removed`);
  }
}

/* ---------- A random generator with a seed ---------- */

/** mulberry32: small, quick, and the same numbers for the same seed on every machine. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The draws that the generators below are made of. */
function dice(seed) {
  const rand = seeded(seed);
  const int = (n) => Math.floor(rand() * n);
  return { int, chance: (p) => rand() < p, pick: (list) => list[int(list.length)] };
}

const CASES = 300;

/** Runs `check(d, seed)` for CASES seeds in a row. A failure names its seed, which is all it takes to see the case again. */
function forAll(firstSeed, check, cases = CASES) {
  for (let i = 0; i < cases; i += 1) {
    const seed = firstSeed + i;
    try {
      check(dice(seed), seed);
    } catch (err) {
      err.message = `seed ${seed}: ${err.message}`;
      throw err;
    }
  }
}

/* ---------- Generators: anything at all ---------- */

const NUMBERS = [0, -0, 1, -1, 2, 0.5, 2.5, 1e21, -1e21, Number.MAX_SAFE_INTEGER, Number.MAX_VALUE, Number.MIN_VALUE, NaN, Infinity, -Infinity, NOW - DAY, NOW, NOW + AHEAD, NOW + AHEAD + 1, NOW + 400 * DAY];
const TEXTS = ['', ' ', 'x', 'Hola.', '  padded  ', '\n\t', 'es', 'en', 'ja', 'hi-Latn', 'xx', 'A1', 'A2', 'B1', 'C1', 'es-ES', 'true', '0', 'null', '\u0000', '\ud83d', 'e\u0301', '"quoted" \\ text', 'x'.repeat(5_000), '\u8a9e'.repeat(3_000), ' '.repeat(5_000)];
/** Values JSON does not have. */
const ODD = [() => undefined, () => 10n, () => Symbol('s'), () => () => 1, () => new Date(NOW), () => new Map([['text', 'x']]), () => new Set([1]), () => new String('text'), () => new Number(5), () => /x/, () => Object.create(null), () => Object.create({ text: 'inherited', at: 5, done: true })];
const IDS = ['es:cafe', 'es:cafe:1', 'ja:foundation:sounds', 'x', '7', '10', '9', '-1', '1.5', 'a b', '\u043a\u043b\u044e\u0447', '\u9375', '\u{1F600}', '', 'k'.repeat(80), 'k'.repeat(81), 'k'.repeat(LIMITS.id), 'k'.repeat(LIMITS.id + 1), ...UNSAFE, ...INHERITED];
const STEPS = ['listen', 'speak', 'roleplay', 'done', 'a', 'B', 'toString', 'valueOf', 'constructor', '__proto__', 'prototype', 'with space', 'x'.repeat(16), 'x'.repeat(17), 'no1', ''];
const NAMES = [...STATE_KEYS, ...PROFILE_KEYS, ...CARD_KEYS, 'listen', 'roleplay', ...IDS];

/** Anything at all: every kind of value JSON has, nested a few levels, and some values it does not have. */
function junk(d, depth) {
  const kind = d.int(10);
  if (kind < 2) return d.pick(NUMBERS);
  if (kind < 4) return d.pick(TEXTS);
  if (kind === 4) return d.pick(ODD)();
  if (kind === 5) return d.chance(0.5) ? null : d.chance(0.5);
  if (depth <= 0) return d.pick(TEXTS);
  if (kind === 6) return Array.from({ length: d.int(4) }, () => junk(d, depth - 1));
  const object = {};
  for (let i = d.int(6); i > 0; i -= 1) put(object, d.pick(NAMES), junk(d, depth - 1));
  return object;
}

function looseCard(d) {
  const c = {
    id: d.pick(IDS),
    lang: d.pick(['es', 'ja', 'en', 'hi-Latn', 'xx', 5]),
    locale: d.pick(['es-ES', 'ja-JP', '', 'x'.repeat(20), 'x'.repeat(21), 7]),
    text: d.pick(['Hola.', 'Un caf\u00e9, por favor.', '\u3053\u3093\u306b\u3061\u306f', ...TEXTS, 5]),
    roman: d.pick([...TEXTS, 5]),
    meaning: d.pick([...TEXTS, null]),
    from: d.pick([...TEXTS, []]),
    ease: d.pick([...NUMBERS, 1.3, 3.5, '2.5']),
    interval: d.pick([...NUMBERS, 6, 3650, 3651]),
    reps: d.pick([...NUMBERS, 3, 2.9]),
    due: d.pick([...NUMBERS, 'soon']),
    at: d.pick([...NUMBERS, 'now']),
  };
  if (d.chance(0.3)) delete c[d.pick(CARD_KEYS)];
  if (d.chance(0.2)) put(c, d.pick(NAMES), junk(d, 1));
  return c;
}

/** Something with the outline of a state, in which each part is either roughly right or anything at all. */
function looseState(d) {
  const part = (make, depth) => (d.chance(0.75) ? make() : junk(d, depth));
  const raw = {};
  raw.epoch = part(() => d.pick([0, 0, 1, 2, 7.9, -1, 2_000_000]), 1);
  raw.profile = part(
    () => ({
      speaks: d.pick([...SPOKEN.map((l) => l.code), 'xx', 5, null]),
      learns: d.pick([...LANGUAGES.map((l) => l.code), 'hi-Latn', 'xx', undefined]),
      level: d.pick(['A1', 'A2', 'B1', 'C1', 'Z9', 1]),
    }),
    2,
  );
  raw.profileAt = part(() => d.pick(NUMBERS), 1);
  raw.progress = part(() => {
    const progress = {};
    for (let i = d.int(7); i > 0; i -= 1) {
      const flags = {};
      for (let j = d.chance(0.1) ? 12 : d.int(6); j > 0; j -= 1) put(flags, j > 6 ? String.fromCharCode(96 + j) : d.pick(STEPS), d.pick([true, true, true, false, 1, 'true', null]));
      put(progress, d.pick(IDS), d.chance(0.9) ? flags : junk(d, 1));
    }
    return progress;
  }, 3);
  raw.cards = part(() => {
    const cards = {};
    for (let i = d.int(7); i > 0; i -= 1) put(cards, d.pick(IDS), d.chance(0.85) ? looseCard(d) : junk(d, 2));
    return cards;
  }, 3);
  raw.gone = part(() => {
    const gone = {};
    for (let i = d.int(7); i > 0; i -= 1) put(gone, d.pick(IDS), d.pick([...NUMBERS, '5', null]));
    return gone;
  }, 2);
  if (d.chance(0.2)) put(raw, d.pick(NAMES), junk(d, 2));
  if (d.chance(0.1)) delete raw[d.pick(STATE_KEYS)];
  return raw;
}

/** The same value with the keys of every plain object in another order. */
function shuffled(d, value) {
  if (Array.isArray(value)) return value.map((item) => shuffled(d, item));
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const keys = Object.keys(value);
  for (let i = keys.length - 1; i > 0; i -= 1) {
    const j = d.int(i + 1);
    [keys[i], keys[j]] = [keys[j], keys[i]];
  }
  const out = {};
  for (const key of keys) put(out, key, shuffled(d, value[key]));
  return out;
}

/* ---------- Generators: clean states that have much in common ---------- */

/** Few ids, few steps and few times, so that two states often hold the same thing and often at the same time. */
const POOL = {
  ids: ['es:cafe:1', 'es:cafe:2', 'es:hotel:1', 'ja:cafe:1', 'custom:\u00bfD\u00f3nde est\u00e1?', '7', '10', 'x'],
  keys: ['es:cafe', 'es:hotel', 'ja:cafe', 'es:foundation:sounds', '7', '10'],
  steps: ['listen', 'speak', 'roleplay', 'done'],
  times: [NOW - 3_000, NOW - 2_000, NOW - 1_000, NOW],
};

/** The same, with ids, keys and steps that are also names of what every object inherits. */
const INHERITED_POOL = {
  ids: INHERITED,
  keys: ['toString', 'valueOf', 'hasOwnProperty', '__defineGetter__', 'es:cafe'],
  steps: ['toString', 'valueOf', 'hasOwnProperty', 'listen'],
  times: POOL.times,
};

const someProfile = (d) => ({ speaks: d.pick(SPOKEN).code, learns: d.pick(LANGUAGES).code, level: d.pick(['A1', 'B1', 'C1']) });

const someCard = (d, pool) => ({
  lang: d.pick(['es', 'ja']),
  locale: d.pick(['es-ES', 'ja-JP']),
  text: d.pick(['Hola.', 'Un caf\u00e9, por favor.', '\u3053\u3093\u306b\u3061\u306f']),
  roman: d.pick(['', 'konnichiwa']),
  meaning: d.pick(['Hello.', 'A coffee, please.']),
  from: 'Caf\u00e9',
  ease: d.pick([1.3, 2.5, 2.6]),
  interval: d.pick([0, 1, 6]),
  reps: d.int(3),
  due: d.pick(pool.times) + d.pick([0, DAY]),
  at: d.pick(pool.times),
});

/** A clean state drawn from a pool. `epochs` are the reset counts it may have. */
function someState(d, pool = POOL, epochs = [0]) {
  const raw = { epoch: d.pick(epochs), profile: someProfile(d), profileAt: d.pick([0, ...pool.times]), progress: {}, cards: {}, gone: {} };
  for (const key of pool.keys) {
    if (d.chance(0.45)) raw.progress[key] = Object.fromEntries(pool.steps.filter(() => d.chance(0.5)).map((flag) => [flag, true]));
  }
  for (const id of pool.ids) {
    const fate = d.int(5);
    if (fate === 1 || fate === 2) raw.cards[id] = someCard(d, pool);
    // Now and then both a phrase and its removal: cleaning decides between them.
    if (fate === 3 || (fate === 2 && d.chance(0.2))) raw.gone[id] = d.pick(pool.times);
  }
  return cleanState(raw, NOW);
}

/** What a state says about one id: a card, a removal, or nothing. */
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);

/** In a few words, the first thing two states differ in: for the message of a failure. */
function difference(x, y) {
  const shown = (value) => String(JSON.stringify(value)).slice(0, 90);
  for (const part of STATE_KEYS) {
    if (JSON.stringify(x[part]) === JSON.stringify(y[part])) continue;
    if (!['progress', 'cards', 'gone'].includes(part)) return `${part}: ${shown(x[part])} and ${shown(y[part])}`;
    const key = [...Object.keys(x[part]), ...Object.keys(y[part])].find((k) => JSON.stringify(own(x[part], k)) !== JSON.stringify(own(y[part], k)));
    if (key === undefined) return `${part}: the same entries in another order`;
    return `${part}[${JSON.stringify(key)}]: ${shown(own(x[part], key))} and ${shown(own(y[part], key))}`;
  }
  return 'nothing';
}

/** Fails, saying what differs, unless two states are the same. */
const assertSame = (x, y, what) => assert.ok(sameState(x, y), `${what}; they differ in ${difference(x, y)}`);

/* ---------- validSpeaks, validLearns, validLevel ---------- */

test('validSpeaks, validLearns and validLevel know the languages and levels of the course and nothing else', () => {
  for (const { code } of LANGUAGES) {
    assert.equal(validLearns(code), true, code);
    assert.equal(validSpeaks(code), true, code);
  }
  // Hinglish can be spoken and cannot be learned.
  assert.equal(validSpeaks('hi-Latn'), true);
  assert.equal(validLearns('hi-Latn'), false);
  for (const level of ['A1', 'B1', 'C1']) assert.equal(validLevel(level), true);

  for (const not of ['', 'xx', 'EN', 'en ', 'en-US', 'english', 'A2', 'a1', 'toString', '__proto__', undefined, null, 0, 1, true, ['en'], { code: 'en' }]) {
    assert.equal(validSpeaks(not), false, String(not));
    assert.equal(validLearns(not), false, String(not));
    assert.equal(validLevel(not), false, String(not));
  }
});

/* ---------- cleanProfile ---------- */

test('cleanProfile keeps a profile that is right and puts right one that is not', () => {
  assert.deepEqual(cleanProfile({ speaks: 'ja', learns: 'fr', level: 'C1' }), { speaks: 'ja', learns: 'fr', level: 'C1' });
  assert.deepEqual(cleanProfile({ speaks: 'hi-Latn', learns: 'de', level: 'B1' }), { speaks: 'hi-Latn', learns: 'de', level: 'B1' });

  // What is missing or unknown comes from the fallback, field by field.
  assert.deepEqual(cleanProfile({}), DEFAULT_PROFILE);
  assert.deepEqual(cleanProfile({ speaks: 'xx', learns: 'yy', level: 'Z9' }), DEFAULT_PROFILE);
  assert.deepEqual(cleanProfile({ speaks: 'de' }), { ...DEFAULT_PROFILE, speaks: 'de' });
  assert.deepEqual(cleanProfile({ level: 'C1', speaks: 5, learns: ['fr'] }), { ...DEFAULT_PROFILE, level: 'C1' });
  const fallback = { speaks: 'ja', learns: 'fr', level: 'C1' };
  assert.deepEqual(cleanProfile({}, fallback), fallback);
  assert.deepEqual(cleanProfile({ speaks: 'de' }, fallback), { speaks: 'de', learns: 'fr', level: 'C1' });
  assert.deepEqual(cleanProfile({ learns: 'it', level: 'nonsense' }, fallback), { speaks: 'ja', learns: 'it', level: 'C1' });

  // A level from before there were three of them.
  assert.equal(cleanProfile({ level: 'A2' }).level, 'B1');
  assert.equal(cleanProfile({ level: 'A2' }, fallback).level, 'B1');

  // Nobody learns the language they speak: the language learned gives way.
  assert.deepEqual(cleanProfile({ speaks: 'es', learns: 'es', level: 'A1' }), { speaks: 'es', learns: 'en', level: 'A1' });
  assert.deepEqual(cleanProfile({ speaks: 'en', learns: 'en', level: 'A1' }), { speaks: 'en', learns: 'es', level: 'A1' });
  assert.deepEqual(cleanProfile({ speaks: 'hi-Latn', learns: 'hi', level: 'A1' }), { speaks: 'hi-Latn', learns: 'en', level: 'A1' });
  assert.deepEqual(cleanProfile({ speaks: 'es' }), { speaks: 'es', learns: 'en', level: 'A1' }, 'also when the clash comes from the fallback');

  // Only the three fields come back, in their order, whatever else was there.
  assert.deepEqual(Object.keys(cleanProfile({ level: 'B1', extra: 1, learns: 'fr', speaks: 'de', __proto__: { polluted: true } })), PROFILE_KEYS);
  for (const not of [null, undefined, 'en', 5, true, [], ['en', 'es', 'A1'], () => ({})]) assert.deepEqual(cleanProfile(not), DEFAULT_PROFILE, String(not));
});

/* ---------- cleanProgress ---------- */

test('cleanProgress keeps the steps that are done, under keys that look like keys', () => {
  const kept = cleanProgress({
    'es:cafe': { roleplay: true, listen: true, speak: false, later: 'true', count: 1, nothing: null },
    'ja:foundation:sounds': { done: true },
    'es:hotel': {}, // nothing done: no entry
    'es:taxi': { roleplay: false },
    'es:shop': 'roleplay',
    'es:bank': ['roleplay'],
    'es:park': null,
  });
  assert.deepEqual(kept, { 'es:cafe': { listen: true, roleplay: true }, 'ja:foundation:sounds': { done: true } });

  // Keys and steps come back in order, whatever order they arrived in.
  const ordered = cleanProgress({ 'es:b': { z: true, a: true, m: true }, 'es:a': { done: true }, 10: { done: true }, 9: { done: true } });
  assert.deepEqual(Object.keys(ordered), ['9', '10', 'es:a', 'es:b']);
  assert.deepEqual(Object.keys(ordered['es:b']), ['a', 'm', 'z']);

  // A step is a short word of letters.
  const steps = cleanProgress({ k: { ok: true, OK: true, ['x'.repeat(16)]: true, ['x'.repeat(17)]: true, 'two words': true, no1: true, 'a-b': true, '': true, 'caf\u00e9': true } });
  assert.deepEqual(Object.keys(steps.k), ['OK', 'ok', 'x'.repeat(16)]);

  // At most eight steps under one key.
  const many = cleanProgress({ k: Object.fromEntries([...'abcdefghijkl'].map((flag) => [flag, true])) });
  assert.deepEqual(Object.keys(many.k), [...'abcdefgh']);

  // A key is letters, digits and : _ . - and not too long; anything else is not a key of the course.
  const keys = cleanProgress({ 'es:cafe': { done: true }, 'ja:foundation:sounds_1.2-b': { done: true }, 'two words': { done: true }, '': { done: true }, 'caf\u00e9': { done: true }, 'a/b': { done: true }, ['k'.repeat(400)]: { done: true } });
  assert.deepEqual(Object.keys(keys), ['es:cafe', 'ja:foundation:sounds_1.2-b']);

  for (const not of [null, undefined, 'text', 5, true, [], [{ done: true }]]) assert.deepEqual(cleanProgress(not), {}, String(not));
});

test('cleanProgress drops keys and steps that could reach a prototype', () => {
  const hostile = JSON.parse('{"__proto__":{"done":true},"constructor":{"done":true},"prototype":{"done":true},"es:cafe":{"__proto__":true,"constructor":true,"prototype":true,"roleplay":true}}');
  const kept = cleanProgress(hostile);
  assert.deepEqual(Object.keys(kept), ['es:cafe']);
  assert.deepEqual(Object.keys(kept['es:cafe']), ['roleplay']);
  assert.equal(Object.getPrototypeOf(kept), Object.prototype);
  assert.equal(Object.getPrototypeOf(kept['es:cafe']), Object.prototype);
});

/* ---------- cleanCards ---------- */

test('cleanCards keeps a phrase as it is when every field is in range, and names it by its key', () => {
  const kept = cleanCards({ 'es:cafe:1': card('Un caf\u00e9, por favor.', NOW - 5_000, { reps: 3, interval: 6, ease: 2.6, due: NOW + 6 * DAY }) }, NOW);
  assert.deepEqual(kept, { 'es:cafe:1': cleanCard('es:cafe:1', 'Un caf\u00e9, por favor.', NOW - 5_000, { reps: 3, interval: 6, ease: 2.6, due: NOW + 6 * DAY }) });
  assert.deepEqual(Object.keys(kept['es:cafe:1']), CARD_KEYS);

  // The id inside a card is its key, whatever it said, and what a card does not have is not kept.
  const renamed = cleanCards({ real: { ...card('Hola.', NOW), id: 'other', extra: 'x', __proto__: { polluted: true } } }, NOW);
  assert.equal(renamed.real.id, 'real');
  assert.deepEqual(Object.keys(renamed.real), CARD_KEYS);

  // Keys come back in order.
  assert.deepEqual(Object.keys(cleanCards({ b: card('b', NOW), a: card('a', NOW), 10: card('ten', NOW), 9: card('nine', NOW) }, NOW)), ['9', '10', 'a', 'b']);
});

test('cleanCards leaves out what is not a phrase and brings every field of a phrase into its range', () => {
  // No text, no card.
  const none = cleanCards({ a: {}, b: { text: '' }, c: { text: '   \n\t' }, d: { text: 5 }, e: { text: ['Hola.'] }, f: null, g: 'Hola.', h: ['Hola.'], i: 5 }, NOW);
  assert.deepEqual(none, {});

  // With nothing but its text a phrase gets the values of a new card, due now.
  assert.deepEqual(cleanCards({ a: { text: 'Hola.' } }, NOW), { a: { id: 'a', lang: 'es', locale: 'es-ES', text: 'Hola.', roman: '', meaning: '', from: '', ease: 2.5, interval: 0, reps: 0, due: NOW, at: 0 } });

  const bent = (field, value) => cleanCards({ a: { ...card('Hola.', NOW), [field]: value } }, NOW).a[field];
  // The language is one the course teaches; the locale is a short text.
  assert.deepEqual([bent('lang', 'ja'), bent('lang', 'hi-Latn'), bent('lang', 'xx'), bent('lang', 5)], ['ja', 'es', 'es', 'es']);
  assert.deepEqual([bent('locale', 'ja-JP'), bent('locale', ''), bent('locale', 'x'.repeat(20)), bent('locale', 'x'.repeat(21)), bent('locale', 7)], ['ja-JP', 'es-ES', 'x'.repeat(20), 'es-ES', 'es-ES']);
  // Texts are cut at their limits; what is not a text is no text.
  assert.equal(bent('text', 'x'.repeat(LIMITS.text + 500)), 'x'.repeat(LIMITS.text));
  assert.equal(bent('roman', 'x'.repeat(LIMITS.roman + 500)), 'x'.repeat(LIMITS.roman));
  assert.equal(bent('meaning', 'x'.repeat(LIMITS.meaning + 500)), 'x'.repeat(LIMITS.meaning));
  assert.equal(bent('from', 'x'.repeat(LIMITS.from + 500)), 'x'.repeat(LIMITS.from));
  assert.deepEqual([bent('roman', 5), bent('meaning', null), bent('from', ['x'])], ['', '', '']);
  // Ease between 1.3 and 3.5, otherwise that of a new card.
  assert.deepEqual([bent('ease', 2), bent('ease', 0), bent('ease', 99), bent('ease', NaN), bent('ease', Infinity), bent('ease', '2')], [2, 1.3, 3.5, 2.5, 2.5, 2.5]);
  // An interval of 0 to 3650 days.
  assert.deepEqual([bent('interval', 6), bent('interval', 2.5), bent('interval', 5_000), bent('interval', -1), bent('interval', NaN), bent('interval', '6')], [6, 2.5, 3650, 0, 0, 0]);
  // Repetitions are a whole number from 0.
  assert.deepEqual([bent('reps', 3), bent('reps', 2.9), bent('reps', -2), bent('reps', NaN), bent('reps', Infinity), bent('reps', '3')], [3, 2, 0, 0, 0, 0]);
  // Any finite time may be the day a card is due, far ahead too; anything else is now.
  assert.deepEqual([bent('due', NOW + 3650 * DAY), bent('due', 0), bent('due', -5), bent('due', NaN), bent('due', Infinity), bent('due', 'soon')], [NOW + 3650 * DAY, 0, -5, NOW, NOW, NOW]);
  // When it last changed is a whole number of milliseconds from 0.
  assert.deepEqual([bent('at', NOW - 1), bent('at', 1234.9), bent('at', -5), bent('at', NaN), bent('at', Infinity), bent('at', 'now')], [NOW - 1, 1234, 0, 0, 0, 0]);
});

test('cleanCards leaves out ids that are empty, too long, or could reach a prototype', () => {
  const hostile = JSON.parse(`{"__proto__":{"text":"a","at":5},"constructor":{"text":"b"},"prototype":{"text":"c"},"":{"text":"d"},"ok":{"text":"e"}}`);
  hostile['k'.repeat(LIMITS.id)] = { text: 'as long as an id may be' };
  hostile['k'.repeat(LIMITS.id + 1)] = { text: 'one character longer' };
  const kept = cleanCards(hostile, NOW);
  assert.deepEqual(Object.keys(kept), ['k'.repeat(LIMITS.id), 'ok']);
  assert.equal(Object.getPrototypeOf(kept), Object.prototype);

  for (const not of [null, undefined, 'text', 5, true, [], [card('Hola.', NOW)]]) assert.deepEqual(cleanCards(not, NOW), {}, String(not));
});

/* ---------- cleanGone ---------- */

test('cleanGone keeps when each phrase was removed, as whole milliseconds, under ids that are safe', () => {
  const kept = cleanGone({ b: NOW - 1, a: 1234.9, 10: 5, 9: 6, zero: 0, minus: -5, nan: NaN, inf: Infinity, text: '5', nothing: null, object: { at: 5 }, list: [5] }, NOW);
  assert.deepEqual(kept, { 9: 6, 10: 5, a: 1234, b: NOW - 1 });
  assert.deepEqual(Object.keys(kept), ['9', '10', 'a', 'b']);

  const hostile = JSON.parse('{"__proto__":5,"constructor":6,"prototype":7,"":8,"ok":9}');
  hostile['k'.repeat(LIMITS.id)] = 10;
  hostile['k'.repeat(LIMITS.id + 1)] = 11;
  assert.deepEqual(cleanGone(hostile, NOW), { ['k'.repeat(LIMITS.id)]: 10, ok: 9 });

  for (const not of [null, undefined, 'text', 5, true, [], [5]]) assert.deepEqual(cleanGone(not, NOW), {}, String(not));
});

/* ---------- emptyState, cleanState, sameState ---------- */

test('emptyState is a clean state with nothing in it', () => {
  assert.deepEqual(emptyState(), { epoch: 0, profile: DEFAULT_PROFILE, profileAt: 0, progress: {}, cards: {}, gone: {} });
  assertClean(emptyState());
  assert.ok(sameState(emptyState(), cleanState({}, NOW)));
  assert.ok(sameState(cleanState(emptyState(), NOW), emptyState()));

  // It can start from a profile, which is put right like any other.
  assert.deepEqual(emptyState({ speaks: 'ja', learns: 'fr', level: 'C1' }).profile, { speaks: 'ja', learns: 'fr', level: 'C1' });
  assert.deepEqual(emptyState({ speaks: 'es', learns: 'es', level: 'A2' }).profile, { speaks: 'es', learns: 'en', level: 'B1' });
  assert.deepEqual(emptyState(null).profile, DEFAULT_PROFILE);

  // Every call gives a new object: changing one does not change the next.
  emptyState().progress.changed = { done: true };
  assert.deepEqual(emptyState().progress, {});
});

test('cleanState gives every field, in one order, whatever it is given', () => {
  const state = cleanState(
    {
      gone: { 'es:old:1': NOW - 9_000 },
      cards: { 'es:cafe:1': card('Un caf\u00e9, por favor.', NOW - 5_000) },
      progress: { 'es:cafe': { roleplay: true } },
      profileAt: NOW - 60_000,
      profile: { level: 'B1', learns: 'fr', speaks: 'de' },
      epoch: 2,
      custom: { title: 'not part of the state' },
      owner: 'someone',
    },
    NOW,
  );
  assert.deepEqual(Object.keys(state), STATE_KEYS);
  assert.deepEqual(state, {
    epoch: 2,
    profile: { speaks: 'de', learns: 'fr', level: 'B1' },
    profileAt: NOW - 60_000,
    progress: { 'es:cafe': { roleplay: true } },
    cards: { 'es:cafe:1': cleanCard('es:cafe:1', 'Un caf\u00e9, por favor.', NOW - 5_000) },
    gone: { 'es:old:1': NOW - 9_000 },
  });
  assertClean(state);

  // The reset count is a whole number from 0 to a million.
  const epochOf = (epoch) => cleanState({ epoch }, NOW).epoch;
  assert.deepEqual([epochOf(3), epochOf(2.9), epochOf(-1), epochOf(NaN), epochOf(Infinity), epochOf('3'), epochOf(5e9), epochOf(1_000_000)], [3, 2, 0, 0, 0, 0, 1_000_000, 1_000_000]);

  // A profile that is missing or wrong comes from the fallback that is named.
  const fallback = { speaks: 'ja', learns: 'fr', level: 'C1' };
  assert.deepEqual(cleanState({}, NOW, fallback).profile, fallback);
  assert.deepEqual(cleanState({ profile: { speaks: 'de' } }, NOW, fallback).profile, { speaks: 'de', learns: 'fr', level: 'C1' });
  assert.deepEqual(cleanState({ profile: { speaks: 'de' } }, NOW).profile, { ...DEFAULT_PROFILE, speaks: 'de' });
});

test('cleanState settles a phrase against its removal: the later of the two stays, and a tie goes to the removal', () => {
  const settle = (at, removed) => {
    const state = cleanState({ cards: { a: card('Hola.', at) }, gone: { a: removed } }, NOW);
    return { kept: Object.hasOwn(state.cards, 'a'), gone: own(state.gone, 'a') };
  };
  assert.deepEqual(settle(NOW - 5_000, NOW - 1_000), { kept: false, gone: NOW - 1_000 }, 'removed after it last changed');
  assert.deepEqual(settle(NOW - 5_000, NOW - 5_000), { kept: false, gone: NOW - 5_000 }, 'removed at the moment it last changed');
  assert.deepEqual(settle(NOW - 1_000, NOW - 5_000), { kept: true, gone: undefined }, 'saved again after the removal: the removal is forgotten');

  // Other phrases and removals are not touched by it.
  const state = cleanState({ cards: { a: card('a', NOW - 9), b: card('b', NOW - 9) }, gone: { a: NOW, c: NOW } }, NOW);
  assert.deepEqual([Object.keys(state.cards), state.gone], [['b'], { a: NOW, c: NOW }]);
});

test('cleanState is given anything that is not a state and answers with an empty one', () => {
  const deep = {};
  let inner = deep;
  for (let i = 0; i < 50_000; i += 1) inner = inner.next = {};

  const notStates = [null, undefined, 0, 1, -1, NaN, Infinity, '', 'state', '{"epoch":1}', true, false, [], [[]], [{ epoch: 3 }], () => ({ epoch: 3 }), Symbol('state'), 10n, new Map([['epoch', 3]]), new Date(NOW), deep];
  notStates.forEach((not, i) => assert.ok(sameState(cleanState(not, NOW), emptyState()), `value ${i} of the list`));

  // The outline of a state with the wrong thing in every place.
  const wrong = [
    { epoch: {}, profile: 'en', profileAt: '5', progress: [], cards: [], gone: 'none' },
    { epoch: [1], profile: [], profileAt: {}, progress: 'done', cards: 'Hola.', gone: 5 },
    { progress: { 'es:cafe': { roleplay: { really: true } } }, cards: { a: { text: { value: 'Hola.' } } }, gone: { a: { at: 5 } } },
    { progress: { 'es:cafe': [true] }, cards: { a: [], b: 'Hola.' }, gone: { a: [5] } },
    // Fifty thousand objects inside one another, in every place: nothing here walks down into them.
    { progress: deep, cards: deep, gone: deep, profile: deep, epoch: deep, profileAt: deep },
    { cards: { a: { text: deep } }, progress: { 'es:cafe': deep } },
  ];
  wrong.forEach((raw, i) => assert.ok(sameState(cleanState(raw, NOW), emptyState()), `state ${i} of the list`));
});

test('sameState is true when two clean states say the same thing, and false when anything differs', () => {
  const a = stateOf({ progress: { 'es:cafe': { listen: true } }, cards: { x: card('Hola.', NOW - 5) }, gone: { y: NOW - 9 }, profileAt: NOW - 100 });
  assert.equal(sameState(a, a), true);
  assert.equal(sameState(a, structuredClone(a)), true);
  // The order things were written in does not matter once they are clean.
  assert.equal(sameState(a, stateOf({ profileAt: NOW - 100, gone: { y: NOW - 9 }, cards: { x: card('Hola.', NOW - 5) }, progress: { 'es:cafe': { listen: true } } })), true);

  const different = [
    { ...a, epoch: 1 },
    { ...a, profile: { ...a.profile, level: 'B1' } },
    { ...a, profileAt: NOW - 99 },
    { ...a, progress: { 'es:cafe': { listen: true, roleplay: true } } },
    { ...a, progress: {} },
    { ...a, cards: { x: { ...a.cards.x, reps: 1 } } },
    { ...a, cards: {} },
    { ...a, gone: { y: NOW - 8 } },
    { ...a, gone: {} },
    emptyState(),
  ];
  for (const b of different) {
    assert.equal(sameState(a, b), false);
    assert.equal(sameState(b, a), false);
  }
});

/* ---------- Times ---------- */

test('a time more than a day ahead of the clock that judges it is pulled back to a day ahead', () => {
  assert.equal(AHEAD, DAY);
  const raw = { profileAt: NOW + 400 * DAY, cards: { a: card('a', NOW + 10 * DAY), b: card('b', NOW + AHEAD), c: card('c', NOW - 5) }, gone: { x: NOW + 3 * DAY, y: NOW + AHEAD + 1, z: NOW } };
  const state = cleanState(raw, NOW);
  assert.equal(state.profileAt, NOW + AHEAD);
  assert.deepEqual([state.cards.a.at, state.cards.b.at, state.cards.c.at], [NOW + AHEAD, NOW + AHEAD, NOW - 5]);
  assert.deepEqual(state.gone, { x: NOW + AHEAD, y: NOW + AHEAD, z: NOW });
  // When a card is due is a plan and not a record of what happened: it may be years ahead.
  assert.equal(state.cards.a.due, NOW + 10 * DAY);

  // The same on their own.
  assert.equal(cleanCards({ a: card('a', NOW + 10 * DAY) }, NOW).a.at, NOW + AHEAD);
  assert.deepEqual(cleanGone({ x: NOW + 10 * DAY }, NOW), { x: NOW + AHEAD });

  // A phrase and its removal that are both pulled back land on the same moment, and the removal wins.
  const both = cleanState({ cards: { a: card('a', NOW + 9 * DAY) }, gone: { a: NOW + 5 * DAY } }, NOW);
  assert.deepEqual([both.cards, both.gone], [{}, { a: NOW + AHEAD }]);

  // Judged a year later, nothing of it is ahead any more and nothing is pulled anywhere.
  assert.ok(sameState(cleanState(state, NOW + 365 * DAY), state));
});

test('the latest time allowed can be named: a browser passes the time of the server, or Infinity to leave times alone', () => {
  const raw = { profileAt: NOW + 5 * DAY, cards: { a: card('a', NOW + 3 * DAY), b: card('b', NOW - 5_000) }, gone: { x: NOW + 2 * DAY } };

  // Unless it is named, it is a day after `now`.
  assert.ok(sameState(cleanState(raw, NOW), cleanState(raw, NOW, undefined, NOW + AHEAD)));

  const later = cleanState(raw, NOW, undefined, NOW + 2.5 * DAY);
  assert.deepEqual([later.profileAt, later.cards.a.at, later.cards.b.at, later.gone.x], [NOW + 2.5 * DAY, NOW + 2.5 * DAY, NOW - 5_000, NOW + 2 * DAY]);

  const untouched = cleanState(raw, NOW, undefined, Infinity);
  assert.deepEqual([untouched.profileAt, untouched.cards.a.at, untouched.gone.x], [NOW + 5 * DAY, NOW + 3 * DAY, NOW + 2 * DAY]);

  // A server whose clock is behind this device's judges by its own clock: what is ahead of it is pulled back.
  const behind = cleanState(raw, NOW, undefined, NOW - DAY);
  assert.deepEqual([behind.profileAt, behind.cards.a.at, behind.cards.b.at, behind.gone.x], [NOW - DAY, NOW - DAY, NOW - DAY, NOW - DAY]);

  // `now` is still when a card without a date is due, whatever `latest` is.
  assert.equal(cleanState({ cards: { a: { text: 'a' } } }, NOW, undefined, NOW - 9 * DAY).cards.a.due, NOW);
  assert.equal(cleanCards({ a: { text: 'a', at: NOW + 9 * DAY } }, NOW, NOW + 2 * DAY).a.at, NOW + 2 * DAY);
  assert.deepEqual(cleanGone({ x: NOW + 9 * DAY }, NOW, Infinity), { x: NOW + 9 * DAY });
});

test('nothing reads the clock when it is given the time, and the clock is read when the time is left out', () => {
  const realNow = Date.now;
  try {
    Date.now = () => {
      throw new Error('the clock was read');
    };
    const raw = { cards: { a: { text: 'a' } }, gone: { b: 5 }, progress: { k: { done: true } } };
    const state = cleanState(raw, NOW);
    cleanCards(raw.cards, NOW);
    cleanGone(raw.gone, NOW);
    cleanProgress(raw.progress);
    cleanProfile(raw.profile);
    emptyState();
    joinStates(state, cleanState({}, NOW));
    sameState(state, state);
    assert.throws(() => cleanState(raw), /the clock was read/);
  } finally {
    Date.now = realNow;
  }
  const before = Date.now();
  const due = cleanState({ cards: { a: { text: 'a' } } }).cards.a.due;
  assert.ok(due >= before && due <= Date.now());
});

/* ---------- Limits ---------- */

/**
 * That what is over a limit is left out, oldest first, is checked with more than four hundred
 * random cases in all, shared out by what a case costs. A case for a limit on a number needs
 * thousands of entries, and one for the size of the phrases most of a megabyte of them, so
 * those get few cases; the size of the removals is reached with a hundred entries and gets
 * the full three hundred.
 */
const LARGE_CASES = 8;
const HEAVY_CASES = 100;

test('more phrases than a state may hold: the ones that changed longest ago are left out', () => {
  forAll(
    50_000,
    (d) => {
      const extra = 1 + d.int(40);
      const span = d.pick([3, 50, 100_000]); // few different times, so that many are equal, or many
      const raw = {};
      for (let i = 0; i < LIMITS.cards + extra; i += 1) raw[`c${i}`] = { text: 'x', at: NOW - d.int(span) };

      const kept = cleanCards(raw, NOW);
      const ids = Object.keys(kept);
      assert.equal(ids.length, LIMITS.cards);
      let oldestKept = Infinity;
      for (const id of ids) oldestKept = Math.min(oldestKept, kept[id].at);
      for (const id of Object.keys(raw)) {
        if (!Object.hasOwn(kept, id)) assert.ok(raw[id].at <= oldestKept, `${id} was left out and is newer than a phrase that was kept`);
      }
      assert.deepEqual(Object.keys(cleanCards(kept, NOW)), ids, 'what was kept stays when it is cleaned again');
    },
    LARGE_CASES,
  );
});

test('more removals than a state may hold: the oldest are left out', () => {
  forAll(
    51_000,
    (d) => {
      const extra = 1 + d.int(40);
      const span = d.pick([3, 50, 100_000]);
      const raw = {};
      for (let i = 0; i < LIMITS.gone + extra; i += 1) raw[`g${i}`] = NOW - d.int(span);

      const kept = cleanGone(raw, NOW);
      const ids = Object.keys(kept);
      assert.equal(ids.length, LIMITS.gone);
      let oldestKept = Infinity;
      for (const id of ids) oldestKept = Math.min(oldestKept, kept[id]);
      for (const id of Object.keys(raw)) {
        if (!Object.hasOwn(kept, id)) assert.ok(raw[id] <= oldestKept, `${id} was left out and is newer than a removal that was kept`);
      }
      assert.deepEqual(cleanGone(kept, NOW), kept, 'what was kept stays when it is cleaned again');
    },
    LARGE_CASES,
  );
});

test('more progress keys than a state may hold: the number is cut, and what is kept is kept whole', () => {
  forAll(
    52_000,
    (d) => {
      const extra = 1 + d.int(40);
      const raw = {};
      for (let i = 0; i < LIMITS.progress + extra; i += 1) raw[`es:scene-${d.int(1_000_000)}-${i}`] = { roleplay: true, ...(d.chance(0.5) && { listen: true }) };

      const kept = cleanProgress(raw);
      const keys = Object.keys(kept);
      assert.equal(keys.length, LIMITS.progress);
      for (const key of keys) assert.deepEqual(kept[key], raw[key].listen ? { listen: true, roleplay: true } : { roleplay: true });
      // The same keys are kept when they arrive the other way round, and when what was kept is cleaned again.
      assert.deepEqual(Object.keys(cleanProgress(Object.fromEntries(Object.entries(raw).reverse()))), keys);
      assert.deepEqual(cleanProgress(kept), kept);
    },
    LARGE_CASES,
  );
});

test('phrases over the limit on size: one is left out only when it does not fit after the newer ones that are kept', () => {
  // Three sizes of phrase: as large as a phrase can be, one long text, and one letter. Each id has four places for a number.
  const number = (i) => String(i).padStart(4, '0');
  const tail = 'k'.repeat(LIMITS.id - 4);
  const full = { text: 'x'.repeat(LIMITS.text), roman: 'r'.repeat(LIMITS.roman), meaning: 'm'.repeat(LIMITS.meaning), from: 'f'.repeat(LIMITS.from) };
  const kinds = [
    { id: (i) => `${number(i)}${tail}`, phrase: (at) => ({ ...full, at }) },
    { id: (i) => `${number(i)}${tail}`, phrase: (at) => ({ text: full.text, at }) },
    { id: (i) => `c${number(i)}`, phrase: (at) => ({ text: 'x', at }) },
  ];
  // What each kind counts for: its length as JSON once it is clean. The same for every phrase of the kind.
  const sizes = kinds.map((kind) => sizeOfAll(cleanCards({ [kind.id(0)]: kind.phrase(NOW) }, NOW)));

  forAll(53_000, (d, seed) => {
    // Phrases of the three sizes, each changed at another moment, until together they are over the limit.
    const raw = {};
    const size = {};
    let total = 0;
    for (let i = 0; total < LIMITS.cardChars * 1.05; i += 1) {
      const which = d.pick([0, 0, 1, 2]);
      const id = kinds[which].id(i);
      raw[id] = kinds[which].phrase(NOW - 1_000_000 + d.int(1_000) * 1_000 + i);
      size[id] = sizes[which];
      total += sizes[which];
    }

    const kept = cleanCards(raw, NOW);

    // From the newest to the oldest: whatever is left out did not fit in the room the newer ones had left.
    let used = 0;
    for (const id of Object.keys(raw).sort((a, b) => raw[b].at - raw[a].at)) {
      if (Object.hasOwn(kept, id)) used += size[id];
      else assert.ok(used + size[id] > LIMITS.cardChars, `${id.slice(0, 8)} was left out, and there was room for it after the newer phrases`);
    }
    assert.ok(used <= LIMITS.cardChars);
    assert.ok(Object.keys(kept).length < Object.keys(raw).length, 'something had to be left out');

    // Now and then, because it is as much work again: the sizes above are the real ones, cleaning what
    // was kept changes nothing, and neither does offering everything a second time.
    if (seed % 10 === 0) {
      assert.equal(sizeOfAll(kept), used);
      assert.deepEqual(Object.keys(cleanCards(kept, NOW)), Object.keys(kept));
      assert.deepEqual(Object.keys(cleanCards({ ...raw, ...kept }, NOW)), Object.keys(kept));
    }
  }, HEAVY_CASES);
});

test('removals over the limit on size: one is left out only when it does not fit after the newer ones that are kept', () => {
  // A removal counts for the length of its id and a little more. Ids of three lengths, with four places for a number.
  const number = (i) => String(i).padStart(4, '0');
  const tails = ['k'.repeat(LIMITS.id - 4), 'k'.repeat(700), 'g'];
  const sizes = tails.map((tail) => sizeOf([`${number(0)}${tail}`, NOW]));

  forAll(54_000, (d, seed) => {
    const raw = {};
    const size = {};
    let total = 0;
    for (let i = 0; total < LIMITS.goneChars * 1.2; i += 1) {
      const which = d.int(3);
      const id = `${number(i)}${tails[which]}`;
      raw[id] = NOW - 1_000_000 + d.int(1_000) * 1_000 + i;
      size[id] = sizes[which];
      total += sizes[which];
    }

    const kept = cleanGone(raw, NOW);
    let used = 0;
    for (const id of Object.keys(raw).sort((a, b) => raw[b] - raw[a])) {
      if (Object.hasOwn(kept, id)) used += size[id];
      else assert.ok(used + size[id] > LIMITS.goneChars, `${id.slice(0, 8)} was left out, and there was room for it after the newer removals`);
    }
    assert.ok(used <= LIMITS.goneChars);
    assert.ok(Object.keys(kept).length < Object.keys(raw).length, 'something had to be left out');

    if (seed % 10 === 0) {
      assert.equal(sizeOfAll(kept), used);
      assert.deepEqual(cleanGone(kept, NOW), kept);
      assert.deepEqual(cleanGone({ ...raw, ...kept }, NOW), kept);
    }
  });
});

test('phrases are also counted by their size: over LIMITS.cardChars the newest that fit are kept', () => {
  const pad = (i) => String(i).padStart(3, '0');
  // Six hundred phrases with the longest text there is, the first the newest: together far more than the limit.
  const raw = {};
  for (let i = 0; i < 600; i += 1) raw[`c${pad(i)}`] = { text: 'x'.repeat(LIMITS.text), at: NOW - i * 1_000 };
  const one = sizeOf(Object.entries(cleanCards({ c000: raw.c000 }, NOW))[0]);
  assert.ok(600 * one > LIMITS.cardChars);

  const kept = cleanCards(raw, NOW);
  const count = Object.keys(kept).length;
  assert.equal(count, Math.floor(LIMITS.cardChars / one), 'as many as fit');
  assert.ok(count < LIMITS.cards);
  assert.ok(sizeOfAll(kept) <= LIMITS.cardChars);
  assert.deepEqual(
    Object.keys(kept),
    Array.from({ length: count }, (_, i) => `c${pad(i)}`),
    'and they are the newest',
  );

  // Cleaning what was kept leaves it alone, and so does offering the left-out phrases again.
  assert.deepEqual(cleanCards(kept, NOW), kept);
  assert.deepEqual(cleanCards({ ...raw, ...kept }, NOW), kept);
});

test('a phrase that no longer fits is passed over, and an older, shorter one behind it is still kept', () => {
  const pad = (i) => String(i).padStart(3, '0');
  const long = { text: 'x'.repeat(LIMITS.text) };
  const big = sizeOf(Object.entries(cleanCards({ c000: { ...long, at: NOW } }, NOW))[0]);
  const small = sizeOf(Object.entries(cleanCards({ tiny: { text: 'x', at: NOW } }, NOW))[0]);
  assert.ok(2 * small < big);

  // As many long phrases as fit, newest first. If the room they leave is too little for a short phrase, one of them is made shorter.
  const fits = Math.floor(LIMITS.cardChars / big);
  const raw = {};
  for (let i = 0; i < fits; i += 1) raw[`c${pad(i)}`] = { ...long, at: NOW - i * 1_000 };
  if (LIMITS.cardChars - fits * big < small) raw.c000 = { text: 'x'.repeat(LIMITS.text - small), at: NOW };
  // Then one more long phrase, which does not fit, and behind it an older short one, which does.
  raw.late = { ...long, at: NOW - 900_000 };
  raw.tiny = { text: 'x', at: NOW - 950_000 };

  const kept = cleanCards(raw, NOW);
  assert.equal(Object.hasOwn(kept, 'late'), false);
  assert.equal(Object.hasOwn(kept, 'tiny'), true);
  assert.equal(Object.keys(kept).length, fits + 1);
  assert.ok(sizeOfAll(kept) <= LIMITS.cardChars);
});

test('removals are also counted by their size: over LIMITS.goneChars the newest that fit are kept', () => {
  const pad = (i) => String(i).padStart(3, '0');
  // Removals of phrases whose ids are as long as an id may be, the first the newest.
  const id = (i) => `${pad(i)}${'k'.repeat(LIMITS.id - 3)}`;
  const raw = {};
  for (let i = 0; i < 200; i += 1) raw[id(i)] = NOW - i * 1_000;
  const one = sizeOf([id(0), NOW]);
  assert.ok(200 * one > LIMITS.goneChars);

  const kept = cleanGone(raw, NOW);
  const count = Object.keys(kept).length;
  assert.equal(count, Math.floor(LIMITS.goneChars / one));
  assert.ok(sizeOfAll(kept) <= LIMITS.goneChars);
  assert.deepEqual(
    Object.keys(kept),
    Array.from({ length: count }, (_, i) => id(i)),
  );
  assert.deepEqual(cleanGone(kept, NOW), kept);
});

test('the largest state that cleaning lets through fits in the request the server accepts', () => {
  // Every part as full as it can be made, in characters that take three bytes each where the part allows them.
  const wide = '\u8a9e';
  const raw = { epoch: 1_000_000, profile: { speaks: 'hi-Latn', learns: 'ja', level: 'C1' }, profileAt: NOW, progress: {}, cards: {}, gone: {} };
  for (let i = 0; i < LIMITS.cards + 200; i += 1) {
    raw.cards[`${wide.repeat(60)}${i}`] = { lang: 'ja', locale: wide.repeat(20), text: wide.repeat(LIMITS.text), roman: wide.repeat(LIMITS.roman), meaning: wide.repeat(LIMITS.meaning), from: wide.repeat(LIMITS.from), ease: 2.5, interval: 3650, reps: 99, due: NOW, at: NOW - i };
  }
  for (let i = 0; i < LIMITS.gone + 200; i += 1) raw.gone[`${wide.repeat(20)}${i}`] = NOW - i;
  for (let i = 0; i < LIMITS.progress + 200; i += 1) {
    raw.progress[`${String(i).padStart(5, '0')}${'k'.repeat(75)}`] = Object.fromEntries([...'abcdefgh'].map((letter) => [letter.repeat(16), true]));
  }

  const state = cleanState(raw, NOW);
  assertClean(state);
  assert.equal(Object.keys(state.progress).length, LIMITS.progress);
  assert.ok(sizeOfAll(state.cards) > LIMITS.cardChars * 0.98, 'the phrases fill their share');
  assert.ok(sizeOfAll(state.gone) > LIMITS.goneChars * 0.98, 'and so do the removals');

  const bytes = Buffer.byteLength(JSON.stringify({ state }));
  assert.ok(bytes <= STATE_BYTES, `${bytes} bytes`);
  assert.ok(sameState(cleanState(state, NOW), state));
});

/* ---------- The join, on examples ---------- */

test('joining: a step finished on either device is finished', () => {
  const phone = stateOf({ progress: { 'es:cafe': { listen: true }, 'es:hotel': { roleplay: true } } });
  const laptop = stateOf({ progress: { 'es:cafe': { roleplay: true }, 'ja:cafe': { done: true } } });
  const expected = { 'es:cafe': { listen: true, roleplay: true }, 'es:hotel': { roleplay: true }, 'ja:cafe': { done: true } };
  assert.deepEqual(joinStates(phone, laptop).progress, expected);
  assert.deepEqual(joinStates(laptop, phone).progress, expected);
  assert.deepEqual(Object.keys(joinStates(laptop, phone).progress), ['es:cafe', 'es:hotel', 'ja:cafe']);
});

test('joining: of two copies of a phrase the one that changed last is kept whole', () => {
  const older = stateOf({ cards: { a: card('Hola.', NOW - 5_000, { reps: 9, interval: 30, due: NOW + 30 * DAY }) } });
  const newer = stateOf({ cards: { a: card('Hola!', NOW - 1_000, { reps: 1, interval: 1, due: NOW + DAY }) } });
  for (const joined of [joinStates(older, newer), joinStates(newer, older)]) {
    assert.deepEqual(joined.cards.a, newer.cards.a, 'the later copy, with its own schedule: nothing is mixed in from the other');
  }

  // A phrase only one device has is simply there.
  const other = stateOf({ cards: { b: card('Adi\u00f3s.', NOW - 9_000) } });
  assert.deepEqual(Object.keys(joinStates(older, other).cards), ['a', 'b']);
  assert.deepEqual(Object.keys(joinStates(other, older).cards), ['a', 'b']);

  // Changed at the same millisecond: the one reviewed more often, then the one due later, then always the same one.
  const at = NOW - 1_000;
  const base = { ...card('Hola.', at), due: NOW };
  const pairs = [
    [{ ...base, reps: 2 }, { ...base, reps: 3 }],
    [{ ...base, due: NOW }, { ...base, due: NOW + DAY }],
    [{ ...base, text: 'Hola.' }, { ...base, text: 'Hola!' }],
    [{ ...base, ease: 2.5 }, { ...base, ease: 2.6 }],
  ];
  for (const [one, two] of pairs) {
    const [a, b] = [stateOf({ cards: { a: one } }), stateOf({ cards: { a: two } })];
    assert.deepEqual(joinStates(a, b).cards.a, joinStates(b, a).cards.a);
  }
  assert.equal(joinStates(stateOf({ cards: { a: pairs[0][0] } }), stateOf({ cards: { a: pairs[0][1] } })).cards.a.reps, 3);
  assert.equal(joinStates(stateOf({ cards: { a: pairs[1][0] } }), stateOf({ cards: { a: pairs[1][1] } })).cards.a.due, NOW + DAY);
});

test('joining: the profile that was chosen last is the profile', () => {
  const earlier = stateOf({ profile: { speaks: 'de', learns: 'fr', level: 'A1' }, profileAt: NOW - 5_000 });
  const later = stateOf({ profile: { speaks: 'ja', learns: 'it', level: 'C1' }, profileAt: NOW - 1_000 });
  for (const joined of [joinStates(earlier, later), joinStates(later, earlier)]) {
    assert.deepEqual(joined.profile, { speaks: 'ja', learns: 'it', level: 'C1' });
    assert.equal(joined.profileAt, NOW - 1_000);
  }

  // Chosen at the same millisecond: one of the two, whole, and the same one whichever comes first.
  const same = stateOf({ profile: { speaks: 'ja', learns: 'it', level: 'C1' }, profileAt: NOW - 5_000 });
  const [one, two] = [joinStates(earlier, same), joinStates(same, earlier)];
  assert.deepEqual(one.profile, two.profile);
  assert.ok([earlier.profile, same.profile].some((profile) => sameState(profile, one.profile)));
});

test('joining: a removal takes the phrase away on both sides, and saving it again later brings it back', () => {
  const saved = NOW - 60_000;
  const phone = stateOf({ cards: { a: card('Hola.', saved), b: card('Adi\u00f3s.', saved) } });

  // The laptop removed the phrase a moment after it was last changed.
  const laptop = stateOf({ cards: { b: card('Adi\u00f3s.', saved) }, gone: { a: saved + 1 } });
  for (const joined of [joinStates(phone, laptop), joinStates(laptop, phone)]) {
    assert.deepEqual(Object.keys(joined.cards), ['b']);
    assert.deepEqual(joined.gone, { a: saved + 1 });
  }
  // Removed in the same millisecond: the removal still wins.
  for (const joined of [joinStates(phone, stateOf({ gone: { a: saved } })), joinStates(stateOf({ gone: { a: saved } }), phone)]) {
    assert.equal(Object.hasOwn(joined.cards, 'a'), false);
    assert.deepEqual(joined.gone, { a: saved });
  }
  // A removal from before the phrase last changed does nothing, and is forgotten.
  for (const joined of [joinStates(phone, stateOf({ gone: { a: saved - 1 } })), joinStates(stateOf({ gone: { a: saved - 1 } }), phone)]) {
    assert.deepEqual(joined.cards.a, phone.cards.a);
    assert.deepEqual(joined.gone, {});
  }

  // Saved again after the removal, on the phone that still thinks it has the old copy.
  const removed = joinStates(phone, laptop);
  const again = stateOf({ cards: { a: card('Hola.', saved + 2, { reps: 0 }), b: card('Adi\u00f3s.', saved) } });
  for (const joined of [joinStates(removed, again), joinStates(again, removed), joinStates(laptop, again)]) {
    assert.deepEqual(joined.cards.a, again.cards.a);
    assert.deepEqual(joined.gone, {}, 'the removal is forgotten, so it cannot take the phrase away once more');
  }
  // Two removals of one phrase: the later one is remembered.
  assert.deepEqual(joinStates(stateOf({ gone: { a: saved + 5 } }), stateOf({ gone: { a: saved + 9 } })).gone, { a: saved + 9 });
});

test('joining: a copy from after a reset replaces one from before it whole', () => {
  const before = stateOf({ epoch: 1, profile: { speaks: 'de', learns: 'fr', level: 'C1' }, profileAt: NOW, progress: { 'es:cafe': { roleplay: true } }, cards: { a: card('Hola.', NOW) }, gone: { b: NOW } });
  const after = stateOf({ epoch: 2, profileAt: NOW - 9 * DAY, progress: { 'ja:cafe': { listen: true } } });

  for (const joined of [joinStates(before, after), joinStates(after, before)]) {
    assert.ok(sameState(joined, after));
    assert.deepEqual([joined.cards, joined.gone, Object.keys(joined.progress)], [{}, {}, ['ja:cafe']], 'nothing of the copy from before is carried over, however new it says it is');
    assert.deepEqual(joined.profile, after.profile);
  }
  // At the same reset count the two are joined as usual.
  const sameEpoch = joinStates(before, stateOf({ epoch: 1, progress: { 'ja:cafe': { listen: true } } }));
  assert.equal(sameEpoch.epoch, 1);
  assert.deepEqual(Object.keys(sameEpoch.progress), ['es:cafe', 'ja:cafe']);
  assert.deepEqual(Object.keys(sameEpoch.cards), ['a']);
});

test('joining leaves the two copies as they were', () => {
  const a = deepFreeze(stateOf({ progress: { 'es:cafe': { listen: true } }, cards: { x: card('Hola.', NOW - 5), y: card('Adi\u00f3s.', NOW - 5) }, gone: { z: NOW - 9 }, profileAt: NOW - 100 }));
  const b = deepFreeze(stateOf({ progress: { 'es:cafe': { roleplay: true } }, cards: { x: card('Hola!', NOW - 1) }, gone: { y: NOW }, profileAt: NOW - 50 }));
  const [textA, textB] = [JSON.stringify(a), JSON.stringify(b)];

  // Frozen through and through: writing to either would throw here.
  const joined = joinStates(a, b);
  joinStates(b, a);
  joinStates(a, a);
  assert.deepEqual([JSON.stringify(a), JSON.stringify(b)], [textA, textB]);
  assertClean(joined);
});

test('two clean states can be more together than one state may hold, and cleaning the join brings it back under the limits', () => {
  // Two devices with a full set of phrases each, and not one in common.
  const side = (prefix, start) => {
    const cards = {};
    for (let i = 0; i < LIMITS.cards; i += 1) cards[`${prefix}${i}`] = { text: 'x', at: start + i };
    return stateOf({ cards });
  };
  const [older, newer] = [side('a', NOW - 9_000_000), side('b', NOW - 4_000_000)];
  assert.equal(Object.keys(older.cards).length, LIMITS.cards);

  const joined = joinStates(older, newer);
  assert.equal(Object.keys(joined.cards).length, 2 * LIMITS.cards);

  // This is why the account store and the browser clean a join before they keep it.
  const kept = cleanState(joined, NOW);
  assertClean(kept);
  assert.deepEqual(Object.keys(kept.cards), Object.keys(newer.cards), 'the phrases that changed last are the ones that stay');
  assert.ok(sameState(cleanState(joinStates(newer, older), NOW), kept));
});

/* ---------- Cleaning, with random cases ---------- */

test('cleanState takes anything at all and gives a clean state; cleaning that state again changes nothing', () => {
  forAll(10_000, (d) => {
    const raw = d.chance(0.3) ? junk(d, 4) : looseState(d);
    const once = cleanState(raw, NOW);
    assertClean(once);

    const twice = cleanState(once, NOW);
    assert.deepEqual(twice, once);
    assert.ok(sameState(twice, once), 'the second cleaning put the keys in another order');
    // A state is stored and sent as JSON: read back and cleaned, it is the same state.
    assert.ok(sameState(cleanState(JSON.parse(JSON.stringify(once)), NOW), once), 'the state changed on its way through JSON');
  }, 600);
});

test('cleanState gives the same state when the same things arrive in another order', () => {
  forAll(20_000, (d) => {
    const raw = looseState(d);
    assert.ok(sameState(cleanState(shuffled(d, raw), NOW), cleanState(raw, NOW)));
  });
});

test('a state with far more in it than the limits allow comes out clean, and cleaning it again changes nothing', () => {
  forAll(
    30_000,
    (d) => {
      const raw = looseState(d);
      raw.cards = {};
      raw.gone = {};
      raw.progress = {};
      for (let i = LIMITS.cards + d.int(300); i > 0; i -= 1) raw.cards[`card-${i}`] = { text: d.pick(['x', 'Hola.', 'x'.repeat(LIMITS.text + 9)]), at: NOW - d.int(50) };
      // Some of the removals are of phrases that are there, earlier or later than the phrase changed.
      for (let i = LIMITS.gone + d.int(300); i > 0; i -= 1) raw.gone[d.chance(0.2) ? `card-${i}` : `gone-${i}`] = NOW - d.int(50);
      for (let i = LIMITS.progress + d.int(300); i > 0; i -= 1) raw.progress[`es:scene-${i}`] = { roleplay: true };

      const once = cleanState(raw, NOW);
      assertClean(once);
      assert.ok(sameState(cleanState(once, NOW), once));
    },
    3,
  );
});

test('cleaning twice changes nothing when the text of a phrase is blank up to the place where it is cut', () => {
  const blanks = [' ', '\t', '\n', '\u00a0', '\u3000'];
  forAll(40_000, (d) => {
    // More white space than a text may be long, and only then something to read.
    let text = '';
    for (let i = LIMITS.text + d.int(40); i > 0; i -= 1) text += d.pick(blanks);
    text += d.pick(['x', 'Hola.', 'こんにちは']);
    const id = d.pick(POOL.ids);
    const at = NOW - d.int(5_000);
    // Sometimes the phrase was removed before it last changed: a removal that is forgotten only while the phrase is there.
    const raw = { cards: { [id]: { text, at }, other: { text: 'Adiós.', at } }, gone: d.chance(0.5) ? { [id]: at - 1 - d.int(5_000) } : {} };

    const once = cleanState(raw, NOW);
    const twice = cleanState(once, NOW);
    assert.deepEqual(Object.keys(twice.cards), Object.keys(once.cards), 'the phrases the first cleaning kept are not the ones the second keeps');
    assert.deepEqual(twice.gone, once.gone);
    assert.ok(sameState(twice, once));
    assertClean(once);
  });
});

test('times that are ahead are pulled back to the latest time allowed, and no other time is changed', () => {
  forAll(60_000, (d) => {
    const when = () => NOW + (d.int(41) - 20) * (DAY / 2) + d.int(1_000);
    const raw = { profileAt: when(), cards: {}, gone: {} };
    for (let i = 0; i < 6; i += 1) raw.cards[`c${i}`] = { text: 'x', at: when(), due: when() + d.int(400) * DAY };
    for (let i = 0; i < 6; i += 1) raw.gone[`g${i}`] = when();
    const latest = d.pick([undefined, NOW + AHEAD, NOW, NOW - 3 * DAY, NOW + 7 * DAY, Infinity]);
    const limit = latest ?? NOW + AHEAD;

    const state = cleanState(raw, NOW, undefined, latest);
    assertClean(state, limit);
    assert.equal(state.profileAt, Math.min(raw.profileAt, limit));
    for (const [id, c] of Object.entries(state.cards)) {
      assert.equal(c.at, Math.min(raw.cards[id].at, limit));
      assert.equal(c.due, raw.cards[id].due, 'the day a card is due is never moved');
    }
    for (const [id, removed] of Object.entries(state.gone)) assert.equal(removed, Math.min(raw.gone[id], limit));
    assert.equal(Object.keys(state.cards).length, 6);
    assert.equal(Object.keys(state.gone).length, 6);
  });
});

test('hostile input changes nothing outside the state that comes back', () => {
  const snapshot = () => [Object.prototype, Array.prototype, Function.prototype, String.prototype].map((proto) => JSON.stringify(Object.getOwnPropertyNames(proto).sort()));
  const before = snapshot();

  // Written as text, the way a request body arrives: here __proto__ is an ordinary key of the object that holds it.
  const payload = '{"polluted":"yes","toString":"yes","constructor":{"prototype":{"polluted":"yes"}},"__proto__":{"polluted":"yes","toString":"yes"}}';
  const text = `{"__proto__":${payload},"constructor":${payload},"prototype":${payload},
    "epoch":${payload},"profileAt":${payload},
    "profile":{"__proto__":${payload},"speaks":"fr","constructor":${payload}},
    "progress":{"__proto__":${payload},"constructor":${payload},"prototype":${payload},"es:cafe":{"__proto__":true,"constructor":true,"prototype":true,"roleplay":true}},
    "cards":{"__proto__":{"text":"a","at":5,"__proto__":${payload}},"constructor":{"text":"b"},"prototype":{"text":"c"},"ok":{"text":"d","__proto__":${payload},"constructor":${payload}}},
    "gone":{"__proto__":5,"constructor":6,"prototype":7,"fine":8}}`;
  const hostile = JSON.parse(text);
  const state = cleanState(hostile, NOW);
  assertClean(state);
  assert.deepEqual([Object.keys(state.progress), Object.keys(state.cards), Object.keys(state.gone)], [['es:cafe'], ['ok'], ['fine']]);
  assert.deepEqual(state.progress['es:cafe'], { roleplay: true });
  assert.equal(state.profile.speaks, 'fr');

  // The parts on their own, the join of what came out, and three hundred random values with the same keys in them.
  cleanProfile(hostile.profile);
  cleanProgress(hostile.progress);
  cleanCards(hostile.cards, NOW);
  cleanGone(hostile.gone, NOW);
  joinStates(state, cleanState(JSON.parse(text), NOW));
  forAll(70_000, (d) => {
    const raw = junk(d, 4);
    const loose = looseState(d);
    put(loose, '__proto__', JSON.parse(payload));
    for (const value of [raw, loose]) {
      const clean = cleanState(value, NOW);
      cleanProfile(value);
      cleanProgress(value);
      cleanCards(value, NOW);
      cleanGone(value, NOW);
      joinStates(clean, state);
    }
  });

  assert.equal({}.polluted, undefined);
  assert.equal([].polluted, undefined);
  assert.equal((() => {}).polluted, undefined);
  assert.equal(typeof {}.toString, 'function');
  assert.equal(String({}), '[object Object]');
  assert.deepEqual(snapshot(), before, 'Object.prototype and its neighbours have the properties they had');
});

/* ---------- The join, with random cases ---------- */

test('the join gives the same state whichever copy comes first, however the copies are grouped, and however often it is repeated', () => {
  forAll(100_000, (d) => {
    // Half the cases at one reset count, where everything is joined; half with a reset somewhere among the three.
    const epochs = d.chance(0.5) ? [0] : [0, 0, 1];
    const [a, b, c] = [someState(d, POOL, epochs), someState(d, POOL, epochs), someState(d, POOL, epochs)];
    const ab = joinStates(a, b);

    assertSame(ab, joinStates(b, a), 'a with b is not b with a');
    assertSame(joinStates(ab, c), joinStates(a, joinStates(b, c)), 'a with b, then c, is not a with the join of b and c');
    assertSame(joinStates(a, a), a, 'a with itself is not a');
    assertSame(joinStates(ab, a), ab, 'joining a in a second time changed the join');
    assertSame(joinStates(b, ab), ab, 'joining b in a second time changed the join');

    // The result is itself a clean state.
    assertClean(ab);
    assertSame(cleanState(ab, NOW), ab, 'the join is not in the canonical form');
  }, 600);
});

test('the join keeps these promises for ids and keys that every object already has a property for, such as toString', () => {
  forAll(110_000, (d) => {
    const [a, b, c] = [someState(d, INHERITED_POOL), someState(d, INHERITED_POOL), someState(d, INHERITED_POOL)];
    const ab = joinStates(a, b);

    assertSame(ab, joinStates(b, a), 'a with b is not b with a');
    assertSame(joinStates(ab, c), joinStates(a, joinStates(b, c)), 'a with b, then c, is not a with the join of b and c');
    assertSame(joinStates(a, a), a, 'a with itself is not a');
    assertClean(ab);
    assertSame(cleanState(ab, NOW), ab, 'the join is not in the canonical form');
  });
});

test('the join never loses a finished step, and never makes one up', () => {
  forAll(120_000, (d) => {
    const epochs = d.chance(0.7) ? [0] : [0, 1];
    const [a, b] = [someState(d, POOL, epochs), someState(d, POOL, epochs)];
    const joined = joinStates(a, b);
    const steps = (state) => Object.entries(state.progress).flatMap(([key, flags]) => Object.keys(flags).map((flag) => `${key} ${flag}`));

    // A copy from before a reset has nothing to add; otherwise both copies count.
    const sources = a.epoch === b.epoch ? [a, b] : [a.epoch > b.epoch ? a : b];
    const expected = [...new Set(sources.flatMap(steps))].sort();
    assert.deepEqual(steps(joined).sort(), expected);
  });
});

test('for every phrase the join keeps the later of its last change and its last removal, and a tie goes to the removal', () => {
  forAll(130_000, (d) => {
    const [a, b] = [someState(d), someState(d)];
    for (const joined of [joinStates(a, b), joinStates(b, a)]) {
      for (const id of POOL.ids) {
        const copies = [own(a.cards, id), own(b.cards, id)].filter(Boolean);
        const changed = Math.max(-1, ...copies.map((c) => c.at));
        const removed = Math.max(0, own(a.gone, id) ?? 0, own(b.gone, id) ?? 0);
        const kept = own(joined.cards, id);
        const gone = own(joined.gone, id);

        if (copies.length && changed > removed) {
          assert.ok(kept, `${id} should be kept`);
          assert.equal(kept.at, changed);
          assert.ok(copies.some((c) => sameState(c, kept)), 'the card that is kept is one of the two copies, whole');
          assert.equal(gone, undefined, 'and its removal is forgotten');
        } else if (removed > 0) {
          assert.equal(kept, undefined, `${id} should be gone`);
          assert.equal(gone, removed);
        } else {
          assert.deepEqual([kept, gone], [undefined, undefined]);
        }
      }
    }
  });
});

test('a removal at or after the last change removes the phrase on both sides; a later save brings it back', () => {
  forAll(140_000, (d) => {
    const id = d.pick(POOL.ids);
    const without = (state) => {
      const raw = structuredClone(state);
      delete raw.cards[id];
      delete raw.gone[id];
      return raw;
    };
    const saved = NOW - 1_000_000 + d.int(500_000);
    const removed = saved + d.pick([0, 0, 1, 2, 5_000]);
    const savedAgain = removed + 1 + d.int(5_000);

    // One device has the phrase, the other has removed it; around it each has whatever else.
    const [around1, around2] = [without(someState(d)), without(someState(d))];
    const has = cleanState({ ...around1, cards: { ...around1.cards, [id]: someCard(d, { times: [saved] }) } }, NOW);
    const removedIt = cleanState({ ...around2, gone: { ...around2.gone, [id]: removed } }, NOW);
    for (const joined of [joinStates(has, removedIt), joinStates(removedIt, has)]) {
      assert.equal(own(joined.cards, id), undefined);
      assert.equal(own(joined.gone, id), removed);
    }

    // The phrase is saved once more, after the removal, by a device that has seen the removal or by one that has not.
    const again = someCard(d, { times: [savedAgain] });
    for (const base of [has, joinStates(has, removedIt)]) {
      const resaved = cleanState({ ...base, cards: { ...base.cards, [id]: again }, gone: without(base).gone }, NOW);
      for (const joined of [joinStates(resaved, removedIt), joinStates(removedIt, resaved), joinStates(joinStates(has, removedIt), resaved)]) {
        assert.equal(own(joined.cards, id)?.at, savedAgain);
        assert.equal(own(joined.gone, id), undefined);
      }
    }
  });
});

test('a higher reset count replaces a lower one whole', () => {
  forAll(150_000, (d) => {
    const low = d.int(3);
    const [before, after] = [someState(d, POOL, [low]), someState(d, POOL, [low + 1 + d.int(3)])];
    assert.ok(sameState(joinStates(before, after), after));
    assert.ok(sameState(joinStates(after, before), after));
  });
});

test('the profile with the later time wins, and with equal times the same one wins whichever copy comes first', () => {
  forAll(160_000, (d) => {
    const [a, b] = [someState(d), someState(d)];
    const [one, two] = [joinStates(a, b), joinStates(b, a)];
    assert.deepEqual(one.profile, two.profile);
    assert.equal(one.profileAt, Math.max(a.profileAt, b.profileAt));
    if (a.profileAt !== b.profileAt) {
      assert.deepEqual(one.profile, (a.profileAt > b.profileAt ? a : b).profile);
    } else {
      assert.ok([a.profile, b.profile].some((profile) => sameState(profile, one.profile)), 'one of the two, whole');
    }
  });
});

test('the join does not change the copies it is given', () => {
  forAll(170_000, (d) => {
    const epochs = d.chance(0.5) ? [0] : [0, 1];
    const [a, b] = [deepFreeze(someState(d, POOL, epochs)), deepFreeze(someState(d, POOL, epochs))];
    const [textA, textB] = [JSON.stringify(a), JSON.stringify(b)];
    joinStates(a, b);
    joinStates(b, a);
    assert.deepEqual([JSON.stringify(a), JSON.stringify(b)], [textA, textB]);
  });
});
