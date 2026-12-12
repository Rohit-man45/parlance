import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { FOUNDATIONS, LEVELS, SCENARIOS, SPOKEN } from '../shared/index.js';
import { WORLD_LANGUAGES } from '../shared/world.js';
import { LOCALES, duration, errorKey, figure, translate } from '../src/i18n/index.js';

const en = LOCALES.en;
const CODES = Object.keys(LOCALES);
const OTHERS = CODES.filter((code) => code !== 'en');
const HEADLINES = ['home.title', 'home.about', 'home.statement', 'home.howTitle'];

const DEVANAGARI = /[\u0900-\u097F]/;
const JAPANESE = /[\u3040-\u30FF\u4E00-\u9FFF]/;

const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join(' ');

/* ---------- Every language is complete ---------- */

test('there is one dictionary for every language offered under "I speak"', () => {
  assert.deepEqual([...CODES].sort(), SPOKEN.map((l) => l.code).sort());
});

test('every language has exactly the keys of English, in the same order', () => {
  for (const code of OTHERS) {
    assert.deepEqual(Object.keys(LOCALES[code]), Object.keys(en), `${code}: keys differ from en.js`);
  }
});

test('no text is empty or padded with spaces', () => {
  for (const code of CODES) {
    for (const [key, text] of Object.entries(LOCALES[code])) {
      assert.equal(typeof text, 'string', `${code} ${key}: not a string`);
      assert.ok(text.trim().length > 0, `${code} ${key}: empty`);
      assert.equal(text, text.trim(), `${code} ${key}: leading or trailing space`);
    }
  }
});

test('placeholders, emphasis marks and line breaks match English', () => {
  for (const code of OTHERS) {
    for (const key of Object.keys(en)) {
      const text = LOCALES[code][key];
      assert.equal(placeholders(text), placeholders(en[key]), `${code} ${key}: placeholders differ`);
      assert.equal((text.match(/\*/g) ?? []).length % 2, 0, `${code} ${key}: unmatched *`);
      assert.equal(text.includes('*'), en[key].includes('*'), `${code} ${key}: emphasis present in one language only`);
      assert.equal(text.includes('\n'), HEADLINES.includes(key), `${code} ${key}: line breaks belong in the four headlines only`);
    }
  }
});

test('each language is written in its own script', () => {
  const share = (code, pattern) => {
    const texts = Object.values(LOCALES[code]);
    return texts.filter((text) => pattern.test(text)).length / texts.length;
  };
  assert.ok(share('hi', DEVANAGARI) > 0.9, 'hi: most texts should be in Devanagari');
  assert.ok(share('ja', JAPANESE) > 0.9, 'ja: most texts should be in Japanese script');
  for (const code of CODES.filter((c) => c !== 'hi')) {
    assert.equal(share(code, DEVANAGARI), 0, `${code}: contains Devanagari`);
  }
  for (const code of CODES.filter((c) => c !== 'ja')) {
    assert.equal(share(code, JAPANESE), 0, `${code}: contains Japanese script`);
  }
});

/* ---------- The code and the dictionaries agree ---------- */

/** Keys built at run time, such as t(`scene.${id}.title`). */
const DYNAMIC = [
  ...SPOKEN.map((l) => `lang.${l.code}`),
  ...LEVELS.flatMap((l) => [`level.${l.id}`, `track.${l.id}.desc`]),
  ...FOUNDATIONS.flatMap((f) => [`found.${f.id}.short`, `found.${f.id}.tag`, `found.${f.id}.title`, `found.${f.id}.blurb`]),
  ...['pass', 'cover', 'stay'].map((status) => `draw.${status}`),
  ...SCENARIOS.flatMap((s) => [`scene.${s.id}.title`, `scene.${s.id}.blurb`]),
  ...['listen', 'speak', 'roleplay', 'review'].flatMap((step) => [`step.${step}`, `home.how.${step}`]),
  ...['again', 'good', 'easy'].map((grade) => `grade.${grade}`),
  ...['neural', 'natural', 'standard', 'basic', 'none'].map((kind) => `voice.${kind}`),
  ...['blocked', 'none', 'network', 'language', 'unsupported', 'busy', 'unclear'].map((code) => `mic.${code}`),
  ...[0, 429, 502, 503, 500].map((status) => errorKey({ status })),
  errorKey({ status: 502, code: 'bad_key' }),
  ...Object.values(WORLD_LANGUAGES).filter((language) => !language.countries).map((language) => `world.reach.${language.code}`),
  ...Object.values(WORLD_LANGUAGES).flatMap((language) => [
    ...language.helpful.slice(0, 2).map((_, index) => `world.why.${language.code}.${index + 1}`),
    ...language.hubs.map((_, index) => `world.hub.${language.code}.${index + 1}`),
  ]),
  ...SCENARIOS.flatMap((s) => s.lines.flatMap((line) => Object.values(line.tips ?? {}).map(([kind]) => `tip.${kind}`))),
];

/** Every 'name.space' string literal in src/ that could be a dictionary key. */
function keysInSource() {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
  const namespaces = new Set(Object.keys(en).map((key) => key.split('.')[0]));
  const found = new Set();
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'i18n') walk(full);
      } else if (/\.jsx?$/.test(entry.name)) {
        for (const [, key] of readFileSync(full, 'utf8').matchAll(/'([a-z]+(?:\.[A-Za-z0-9-]+)+)'/g)) {
          if (namespaces.has(key.split('.')[0])) found.add(key);
        }
      }
    }
  };
  walk(root);
  return found;
}

test('every key the interface asks for exists', () => {
  for (const key of [...keysInSource(), ...DYNAMIC]) {
    assert.ok(key in en, `the code uses "${key}", which is not in en.js`);
  }
});

test('every key in the dictionaries is used by the interface', () => {
  const used = new Set([...keysInSource(), ...DYNAMIC]);
  for (const key of Object.keys(en)) {
    assert.ok(used.has(key), `"${key}" is translated nine times but never shown`);
  }
});

test('the English titles of the situations match the ones the AI partner is given', () => {
  for (const scenario of SCENARIOS) {
    assert.equal(en[`scene.${scenario.id}.title`].replace(/’/g, "'"), scenario.title, scenario.id);
  }
});

test('what Explore says about a language and its cities in English is what its search reads', () => {
  const plain = (text) => text.replace(/’/g, "'");
  for (const language of Object.values(WORLD_LANGUAGES)) {
    language.helpful.slice(0, 2).forEach((text, index) => {
      assert.equal(plain(en[`world.why.${language.code}.${index + 1}`]), plain(text), `${language.code}: reason ${index + 1}`);
    });
    language.hubs.forEach((hub, index) => {
      assert.equal(plain(en[`world.hub.${language.code}.${index + 1}`]), plain(hub.note), `${language.code}: ${hub.name}`);
    });
  }
});

/* ---------- The helpers ---------- */

test('translate fills placeholders and falls back to English, then to the key', () => {
  assert.equal(translate('es', 'nav.home'), LOCALES.es['nav.home']);
  assert.equal(translate('en', 'learn.lines', { n: 9 }), '9 lines');
  assert.equal(translate('en', 'learn.lines', {}), '{n} lines', 'an unknown placeholder is left as it is');
  assert.equal(translate('xx', 'nav.home'), en['nav.home'], 'an unknown language shows English');
  assert.equal(translate('en', 'no.such.key'), 'no.such.key');
});

test('errorKey maps a failed request to a message every language has', () => {
  assert.equal(errorKey({ status: 0 }), 'error.offline');
  assert.equal(errorKey({ status: 429 }), 'error.busy');
  assert.equal(errorKey({ status: 503 }), 'error.needsModel');
  assert.equal(errorKey({ status: 502 }), 'error.model');
  assert.equal(errorKey({ status: 504 }), 'error.model');
  assert.equal(errorKey({ status: 400 }), 'error.generic');
  assert.equal(errorKey(new Error('anything')), 'error.generic');
  // A refused key and a model that answered badly are both 502: the server's code tells them apart.
  assert.equal(errorKey({ status: 502, code: 'bad_key' }), 'error.badKey');
  assert.equal(errorKey({ status: 502, code: 'bad_format' }), 'error.model');
});

test('duration writes a number with a unit in every language', () => {
  for (const code of CODES) {
    for (const unit of ['min', 'd', 'mo']) {
      const text = duration(code, 3, unit);
      assert.match(text, /3/, `${code} ${unit}: ${text}`);
      assert.ok(text.length > 1, `${code} ${unit}: no unit`);
    }
  }
  assert.doesNotMatch(duration('hi-Latn', 2, 'd'), DEVANAGARI, 'Hinglish units are not written in Devanagari');
});

test('figure writes a rounded number the way each language does', () => {
  assert.equal(figure('en', '560M+'), '560M+');
  assert.equal(figure('en', '1.5B+'), '1.5B+');
  assert.equal(figure('en', '21'), '21');
  assert.equal(figure('en', '67+'), '67+');
  // A thousand million is not "B" outside English.
  assert.match(figure('de', '1.5B+'), /^1,5\sMrd\.\+$/);
  assert.match(figure('fr', '1.5B+'), /^1,5\sMd\+$/);
  assert.match(figure('ja', '125M+'), /億\+$/);
  assert.match(figure('hi', '600M+'), DEVANAGARI);
  assert.doesNotMatch(figure('hi-Latn', '600M+'), DEVANAGARI, 'Hinglish figures are not written in Devanagari');
  for (const code of CODES) {
    for (const text of ['560M+', '1.4B', '34M', '560K', '21']) {
      const written = figure(code, text);
      assert.ok(written.length > 0 && /\d|[०-९]/.test(written), `${code} ${text}: ${written}`);
      assert.equal(written.endsWith('+'), text.endsWith('+'), `${code} ${text}: the "or more" sign must survive`);
    }
  }
  // Anything that is not such a figure is shown as it stands.
  assert.equal(figure('de', 'about 5'), 'about 5');
  assert.equal(figure('de', ''), '');
});
