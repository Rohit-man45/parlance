/**
 * What every test layer is built from.
 *
 * A layer is one randomized test with a seed. The same seed draws the same
 * choices, so a failure is reproduced by running the layer again with the seed
 * the ledger printed. A layer exports:
 *
 *   export default {
 *     id: 31,                         // 1 to 100, also the file's number
 *     kind: 'logic',                  // 'server' | 'sync' | 'logic' | 'browser'
 *     name: 'joining two states gives the same result in either order',
 *     async run({ rng, check, equal, note, seed }) { ... },
 *   };
 *
 * `check(condition, message)` and `equal(actual, expected, message)` count what
 * was verified and throw when it does not hold. `note(text)` puts a line into
 * the ledger entry (a number worth knowing, never a result). A layer that
 * returns without throwing has passed.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

/** The project folder. */
export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A 32-bit hash of a string (FNV-1a): turns "master seed + layer number" into that layer's seed. */
export function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export const seedFor = (master, id) => hash32(`${master}:${id}`);

const LATIN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
/** Characters that have broken programs before: other scripts, marks that combine, emoji, quotes, markup, control characters. */
const ODD = [
  ...'áéíóúüñçßøåÆŒ',
  ...'नमस्तेकखगघ',
  ...'こんにちはカタカナ漢字',
  ...'مرحبا',
  ...'Ωπλ',
  '\u0301',
  '\u200d',
  '\u200b',
  '\ufeff',
  '😀',
  '👩‍👩‍👧',
  '🇮🇳',
  ' ',
  '\u00a0',
  '\t',
  '\n',
  '"',
  "'",
  '\\',
  '/',
  '<',
  '>',
  '&',
  '*',
  '{',
  '}',
  '%',
  '\u0000',
  '\u001f',
  '\u2028',
];

/**
 * A seeded generator (mulberry32). Everything a layer draws comes from here, never from
 * Math.random, so that the seed alone decides what the layer does.
 */
export function createRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  const pick = (list) => list[Math.floor(next() * list.length)];
  const bool = (chance = 0.5) => next() < chance;
  const shuffle = (list) => {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = int(0, i);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  /** `length` characters from an alphabet (a string or a list of strings). */
  const string = (length, alphabet = LATIN) => {
    const letters = typeof alphabet === 'string' ? [...alphabet] : alphabet;
    let out = '';
    for (let i = 0; i < length; i += 1) out += pick(letters);
    return out;
  };
  /** Text a person might type: mostly letters and spaces, now and then something odd. */
  const text = (max = 40, odd = 0.2) => {
    const length = int(0, max);
    let out = '';
    for (let i = 0; i < length; i += 1) out += bool(odd) ? pick(ODD) : bool(0.15) ? ' ' : pick([...LATIN]);
    return out;
  };
  /** A word of plain letters, for ids and names. */
  const word = (min = 3, max = 10) => string(int(min, max), 'abcdefghijklmnopqrstuvwxyz');
  /** Any value JSON can carry, including the keys and shapes that have broken programs before. */
  const json = (depth = 3) => {
    const kind = int(0, depth > 0 ? 9 : 6);
    if (kind === 0) return null;
    if (kind === 1) return bool();
    if (kind === 2) return pick([0, -1, 1, 2 ** 31, -(2 ** 31), 2 ** 53, 1e308, -1e308, 0.1, int(-1000, 1000), Date.now(), 1e21]);
    if (kind === 3) return text(30);
    if (kind === 4) return '';
    if (kind === 5) return string(int(1, 3000), 'x');
    if (kind === 6) return pick(['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'length', '0', '-1', 'null', 'undefined', 'NaN', 'true']);
    if (kind === 7 || kind === 8) {
      const size = int(0, 5);
      const object = {};
      for (let i = 0; i < size; i += 1) {
        const key = bool(0.2) ? pick(['__proto__', 'constructor', 'prototype', '', 'toString', 'id', 'state', 'cards', 'progress', 'gone', 'profile', 'epoch']) : bool(0.2) ? text(8) : word(1, 6);
        // Defined as an own property, so that "__proto__" is a key like any other, as it is when JSON is parsed.
        Object.defineProperty(object, key, { value: json(depth - 1), enumerable: true, writable: true, configurable: true });
      }
      return object;
    }
    return Array.from({ length: int(0, 5) }, () => json(depth - 1));
  };
  return { next, int, pick, bool, shuffle, string, text, word, json, sample: (list, count) => shuffle(list).slice(0, count), fork: (label) => createRng(hash32(`${seed}:${label}`)) };
}

/** Runs one layer with one seed and returns its ledger entry. Never throws: a failure is an entry too. */
export async function runLayer(layer, seed, extra = {}) {
  let checks = 0;
  const notes = [];
  const fail = (message) => {
    throw new Error(message);
  };
  const context = {
    seed,
    rng: createRng(seed),
    check(condition, message = 'check failed') {
      checks += 1;
      if (!condition) fail(typeof message === 'function' ? message() : message);
    },
    equal(actual, expected, message = 'values differ') {
      checks += 1;
      if (!isDeepStrictEqual(actual, expected)) {
        const show = (value) => {
          const textOf = JSON.stringify(value);
          return textOf === undefined ? String(value) : textOf.length > 600 ? `${textOf.slice(0, 600)}…` : textOf;
        };
        fail(`${message}\n    actual:   ${show(actual)}\n    expected: ${show(expected)}`);
      }
    },
    note: (text) => notes.push(String(text)),
    ...extra,
  };
  const started = performance.now();
  let error = '';
  try {
    await layer.run(context);
  } catch (err) {
    error = String(err?.stack || err).split('\n').slice(0, 12).join('\n');
  }
  return {
    layer: layer.id,
    kind: layer.kind,
    name: layer.name,
    seed,
    checks,
    ms: Math.round(performance.now() - started),
    result: error ? 'fail' : 'pass',
    ...(notes.length ? { notes } : {}),
    ...(error ? { error } : {}),
  };
}

/**
 * A short name for the code that was tested: a hash of every source file. Two ledger entries with
 * the same `tree` were run against the same code.
 */
export function treeHash() {
  const hash = createHash('sha256');
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else hash.update(path.relative(ROOT, full)).update('\0').update(readFileSync(full)).update('\0');
    }
  };
  for (const dir of ['server', 'shared', 'src']) walk(path.join(ROOT, dir));
  for (const file of ['index.html', 'package.json', 'vite.config.js']) hash.update(file).update('\0').update(readFileSync(path.join(ROOT, file))).update('\0');
  return hash.digest('hex').slice(0, 12);
}

/** Waits until `probe()` is true, looking every few milliseconds. Throws with `what` when it never is. */
export async function until(probe, { timeout = 5000, every = 5, what = 'the condition' } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (await probe()) return;
    if (Date.now() > deadline) throw new Error(`timed out after ${timeout} ms waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, every));
  }
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
