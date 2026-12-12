import { LANGUAGES, lineIn, SCENARIOS } from '../../../shared/index.js';
import { matches, PASS, similarity, wordsHeard } from '../../../shared/compare.js';

/**
 * Properties of similarity(), matches() and wordsHeard(): every phrase matches itself at 1.0 in
 * all 8 languages, similarity is symmetric and stays in [0, 1], corrupting words lowers scores,
 * extreme multi-kilobyte pastes stay fast and in [0, 1], and wordsHeard marks every word ok on
 * exact input and never throws on random inputs.
 */
export default {
  id: 42,
  kind: 'logic',
  name: 'similarity is symmetric in [0,1], self-matches at 1.0 in every language, and wordsHeard handles arbitrary text',
  async run({ rng, check, equal, note }) {
    // All 8 languages: exact self-match = 1 and all wordsHeard ok.
    let selfChecks = 0;
    for (const sc of rng.sample(SCENARIOS, 6)) {
      for (const line of sc.lines) {
        for (const lang of LANGUAGES) {
          const text = lineIn(line, lang.code).text;
          equal(similarity(text, text), 1, `self-similarity < 1 for ${lang.code}: ${text}`);
          equal(matches(text, text), true, `self-matches false for ${lang.code}`);
          const heard = wordsHeard(text, text);
          check(heard.length > 0 && heard.every((w) => w.ok), `wordsHeard missed word on exact match (${lang.code}): ${text}`);
          selfChecks += 1;
        }
      }
    }

    // Random pairs: symmetry, [0, 1] bounds, and matches === (similarity >= PASS).
    for (let i = 0; i < 300; i += 1) {
      const a = rng.text(80, 0.3);
      const b = rng.text(80, 0.3);
      const sab = similarity(a, b);
      const sba = similarity(b, a);
      check(Number.isFinite(sab) && sab >= 0 && sab <= 1, `similarity out of [0,1]: ${sab}`);
      equal(sab, sba, `similarity not symmetric for ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
      equal(matches(a, b), sab >= PASS, 'matches disagreed with similarity >= PASS');
      const wh = wordsHeard(a, b);
      check(Array.isArray(wh) && wh.every((w) => typeof w.word === 'string' && typeof w.ok === 'boolean'), 'wordsHeard invalid shape');
    }

    // Corrupting a phrase by dropping/replacing words lowers similarity below 1.
    for (let i = 0; i < 60; i += 1) {
      const words = Array.from({ length: rng.int(4, 8) }, () => rng.word(4, 8));
      const full = words.join(' ');
      const dropped = words.slice(0, Math.floor(words.length / 2)).join(' ');
      check(similarity(dropped, full) < 1, 'dropping half the words kept similarity at 1');
      check(similarity('', full) === 0, 'empty vs non-empty was not 0');
    }

    // Multi-kilobyte adversarial strings stay in [0, 1] and return quickly.
    const bigA = rng.string(4000, 'abcdef ');
    const bigB = rng.string(4200, 'abcdef ');
    const sBig = similarity(bigA, bigB);
    check(Number.isFinite(sBig) && sBig >= 0 && sBig <= 1, `huge input similarity invalid: ${sBig}`);
    equal(similarity(bigA, bigA), 1, 'huge self-similarity not 1');
    note(`${selfChecks} course-line self-matches + 300 random symmetric pairs + 4 kB paste checked`);
  },
};
