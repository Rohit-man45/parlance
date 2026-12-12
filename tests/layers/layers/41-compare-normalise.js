import { LANGUAGES, lineIn, SCENARIOS } from '../../../shared/index.js';
import { normalise } from '../../../shared/compare.js';

/**
 * Properties of normalise() (shared/compare.js): idempotent on any input including odd scripts
 * and symbols, ignores case, punctuation, extra whitespace and Latin accents (folding German ß
 * to ss), keeps Devanagari vowel signs and Japanese voicing marks, and never throws.
 */
export default {
  id: 41,
  kind: 'logic',
  name: 'normalise is idempotent, ignores case/punctuation/Latin accents, preserves non-Latin marks, and never throws',
  async run({ rng, check, equal, note }) {
    for (let i = 0; i < 400; i += 1) {
      const s = rng.text(60, 0.35);
      const once = normalise(s);
      equal(normalise(once), once, `normalise not idempotent on ${JSON.stringify(s)}`);
      check(once === once.trim(), 'normalise left outer whitespace');
      check(!once.includes('ß'), 'normalise left ß unexpanded');
      check(!/\s{2,}/.test(once), 'normalise left repeated spaces');
    }

    // Case, punctuation, whitespace, and Latin accents collapse to the same normalized form.
    const accents = [
      ['Café, ¡por favor!', 'cafe por favor'],
      ['¿Dónde está el baño?', 'donde esta el bano'],
      ['Straße — groß!', 'strasse gross'],
      ['Où est l’hôtel ?', 'ou est l hotel'],
      ['À bientôt…', 'a bientot'],
    ];
    for (const [a, b] of accents) equal(normalise(a), normalise(b), `accent/punct folding mismatch: ${a}`);

    // Every scenario line in every language normalises idempotently and non-empty.
    let linesChecked = 0;
    for (const sc of SCENARIOS) {
      for (const line of sc.lines) {
        for (const lang of LANGUAGES) {
          const text = lineIn(line, lang.code).text;
          const n = normalise(text);
          check(n.length > 0, `empty normalise for ${sc.id} ${lang.code}`);
          equal(normalise(n), n, 'scenario line normalise not idempotent');
          linesChecked += 1;
        }
      }
    }

    // Non-Latin marks preserved: Devanagari vowel signs and Japanese dakuten stay distinct.
    check(normalise('नमस्ते') !== normalise('नमस्त'), 'Devanagari vowel sign was wrongly stripped');
    check(normalise('が') !== normalise('か'), 'Japanese dakuten was wrongly stripped');
    for (const odd of [null, undefined, 0, {}, []]) check(typeof normalise(odd) === 'string', 'normalise threw or returned non-string');

    note(`400 random texts + ${linesChecked} course lines across 8 languages verified`);
  },
};
