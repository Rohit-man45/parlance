import { LOCALES } from '../../../src/i18n/index.js';
import { emphasisParts } from '../../../src/lib/emphasis.js';

/**
 * emphasisParts() (src/lib/emphasis.js, rendered by Rich.jsx): no part is ever empty, emphasized
 * parts never contain asterisks, re-wrapping emphasized parts in *...* reconstructs the original
 * string identically, and every string in all 9 locale dictionaries parses cleanly with matched
 * non-empty emphasis spans.
 */
export default {
  id: 50,
  kind: 'logic',
  name: 'emphasisParts reconstructs any random string with asterisks and validates every locale entry',
  async run({ rng, check, equal, note }) {
    for (let i = 0; i < 400; i += 1) {
      const len = rng.int(0, 60);
      let s = '';
      for (let j = 0; j < len; j += 1) s += rng.bool(0.22) ? '*' : rng.pick([...'abc 123éあन']);
      const parts = emphasisParts(s);
      for (const p of parts) {
        check(p.text.length > 0, `empty part in emphasisParts(${JSON.stringify(s)})`);
        if (p.em) check(!p.text.includes('*'), `asterisk inside em part for ${JSON.stringify(s)}`);
      }
      const rebuilt = parts.map((p) => (p.em ? `*${p.text}*` : p.text)).join('');
      equal(rebuilt, s, `rebuilt text differed for ${JSON.stringify(s)}`);
    }

    // Check every key across all 9 locales.
    let localeStrings = 0;
    for (const [code, dict] of Object.entries(LOCALES)) {
      for (const [key, text] of Object.entries(dict)) {
        const parts = emphasisParts(text);
        const rebuilt = parts.map((p) => (p.em ? `*${p.text}*` : p.text)).join('');
        equal(rebuilt, text, `${code}:${key} did not round-trip through emphasisParts`);
        if (text.includes('*')) {
          check(parts.some((p) => p.em), `${code}:${key} has * but produced no emphasis span`);
          check(!parts.some((p) => !p.em && p.text.includes('*')), `${code}:${key} has unmatched *`);
        }
        localeStrings += 1;
      }
    }
    note(`400 random asterisk strings + ${localeStrings} locale entries verified`);
  },
};
