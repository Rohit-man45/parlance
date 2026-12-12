import { LANGUAGES } from '../../../shared/index.js';
import { NOTES } from '../../../server/notes.js';
import { noteById, retrieveNotes } from '../../../server/retrieve.js';

/**
 * Lexical note retrieval (server/retrieve.js): never throws on arbitrary text, obeys limit,
 * returns only notes for the requested language with real ids from server/notes.js, is
 * deterministic, sorts by descending score, and finds each note when asked directly using its
 * own keys.
 */
export default {
  id: 43,
  kind: 'logic',
  name: 'retrieveNotes obeys language, limit, determinism and score order, and retrieves notes by their own keys',
  async run({ rng, check, equal, note }) {
    const langs = LANGUAGES.map((l) => l.code);

    // 1) Random queries across all languages, odd scripts, empty and huge inputs.
    for (let i = 0; i < 300; i += 1) {
      const learns = rng.pick([...langs, 'xx', '']);
      const limit = rng.pick([0, 1, 2, 4, 10]);
      const question = rng.bool(0.15) ? rng.string(2000, 'abc あ न ') : rng.text(80, 0.35);
      const about = rng.text(40, 0.35);
      const res = retrieveNotes({ learns, question, about, limit });
      check(Array.isArray(res) && res.length <= limit, `exceeded limit ${limit}`);
      equal(retrieveNotes({ learns, question, about, limit }), res, 'retrieveNotes not deterministic');
      for (let j = 0; j < res.length; j += 1) {
        const item = res[j];
        const source = noteById(item.id);
        check(Boolean(source), `returned unknown note id: ${item.id}`);
        equal(source.lang, learns, `returned note from wrong language ${source.lang} for ${learns}`);
        check(item.score >= 1, `returned note below MIN_SCORE: ${item.score}`);
        if (j > 0) check(res[j - 1].score >= item.score, 'results not sorted descending by score');
      }
    }

    // 2) Asking a question containing all of a note's own keys always retrieves that note (within generous limit).
    let directHits = 0;
    for (const item of NOTES) {
      const question = `Explain ${item.keys.join(' ')} please`;
      const found = retrieveNotes({ learns: item.lang, question, limit: 10 });
      check(
        found.some((n) => n.id === item.id),
        `note ${item.id} (${item.lang}) was not retrieved by its own keys`,
      );
      directHits += 1;
    }
    note(`300 random queries + all ${directHits} course notes verified`);
  },
};
