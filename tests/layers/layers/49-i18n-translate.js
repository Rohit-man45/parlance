import { cap, duration, figure, LOCALES, translate } from '../../../src/i18n/index.js';

/**
 * Internationalization helpers (translate, duration, figure, cap) across all 9 locales, unknown
 * locales, unknown keys, and hostile replacement values (containing $&, $1, {braces}): never
 * empty, placeholders always filled verbatim without JS String.replace $-token corruption, and
 * duration/figure never throw.
 */
export default {
  id: 49,
  kind: 'logic',
  name: 'translate fills placeholders verbatim (including $& and braces), falls back safely, and duration/figure never throw',
  async run({ rng, check, equal, note }) {
    const locales = Object.keys(LOCALES);
    const keys = Object.keys(LOCALES.en);
    const paramKeys = keys.filter((k) => /\{\w+\}/.test(LOCALES.en[k]));

    // 1) Random keys x locales, including unknown locale and unknown key.
    for (let i = 0; i < 300; i += 1) {
      const lang = rng.bool(0.15) ? 'zz-unknown' : rng.pick(locales);
      const key = rng.pick(keys);
      const text = translate(lang, key);
      check(typeof text === 'string' && text.length > 0, `empty translation for ${lang}:${key}`);
      if (lang === 'zz-unknown') equal(text, LOCALES.en[key], 'unknown locale did not fall back to English');
    }
    for (let i = 0; i < 50; i += 1) {
      const missing = `missing.${rng.word()}.${i}`;
      equal(translate(rng.pick(locales), missing), missing, 'unknown key did not return key');
    }

    // 2) Placeholder substitution with tricky values ($&, $$, $', {other}).
    for (let i = 0; i < 200; i += 1) {
      const lang = rng.pick(locales);
      const key = rng.pick(paramKeys);
      const names = [...new Set((LOCALES.en[key].match(/\{(\w+)\}/g) ?? []).map((m) => m.slice(1, -1)))];
      const vals = {};
      for (const name of names) vals[name] = rng.pick(['$&', '$$100', "$'", '{x}', 'Ana', '42', rng.word()]);
      const out = translate(lang, key, vals);
      for (const name of names) {
        check(!out.includes(`{${name}}`), `placeholder {${name}} left unfilled in ${lang}:${key}`);
        check(out.includes(vals[name]), `value ${vals[name]} was mangled in ${lang}:${key}: ${out}`);
      }
    }

    // 3) duration(), figure(), cap().
    for (let i = 0; i < 150; i += 1) {
      const lang = rng.pick([...locales, 'xx']);
      const d = duration(lang, rng.int(1, 500), rng.pick(['min', 'd', 'mo']));
      check(typeof d === 'string' && d.length > 0, 'empty duration');
      const f = figure(lang, rng.pick(['560M+', '1.4B', '21', '12.5K', '0', 'not-a-num']));
      check(typeof f === 'string' && f.length > 0, 'empty figure');
      const w = rng.word(2, 10);
      equal(cap(w), w[0].toUpperCase() + w.slice(1), 'cap changed more than first char');
    }
    note('300 translations + 200 $-token placeholder checks + 150 duration/figure/cap checks passed');
  },
};
