import { idOf, NAME_MAX, tidyEmail, tidyName } from '../../../server/accounts.js';

// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/**
 * Pure account helpers (tidyEmail, idOf, tidyName): tidyEmail is idempotent even on tricky
 * Unicode combining sequences; idOf produces collision-free 32-hex ids invariant under tidyEmail;
 * tidyName trims, collapses lines/control characters, slices by code points up to NAME_MAX
 * without splitting surrogate pairs (always isWellFormed), and is idempotent.
 */
export default {
  id: 54,
  kind: 'logic',
  name: 'tidyEmail, idOf and tidyName are idempotent, Unicode-safe, collision-free, and never split surrogate pairs',
  async run({ rng, check, equal, note }) {
    const ids = new Set();
    const trickyEmails = ['J\u030cana@example.com', 'T\u0308om@example.org', '\u03aa\u0301@example.gr', '  \uff21na@EXAMPLE.com '];
    for (const raw of trickyEmails) {
      const t = tidyEmail(raw);
      equal(tidyEmail(t), t, `tidyEmail not idempotent on ${JSON.stringify(raw)}`);
      equal(idOf(raw), idOf(t), `idOf disagreed with idOf(tidyEmail) on ${JSON.stringify(raw)}`);
    }

    for (let i = 0; i < 600; i += 1) {
      const addr = `${rng.word(3, 8)}.${i}@${rng.word(3, 6)}.com`;
      const t = tidyEmail(`  ${addr.toUpperCase()}  `);
      equal(t, addr, 'tidyEmail mismatch');
      equal(tidyEmail(t), t, 'tidyEmail not idempotent');
      const id = idOf(addr);
      check(/^[0-9a-f]{32}$/.test(id), `bad id format: ${id}`);
      check(!ids.has(id), 'idOf collision');
      ids.add(id);
    }

    // tidyName with emoji, surrogate pairs right on the 60-code-point boundary, control chars, newlines.
    for (let i = 0; i < 300; i += 1) {
      const pieces = [];
      const count = rng.int(0, 90);
      for (let j = 0; j < count; j += 1) {
        pieces.push(rng.pick(['a', 'é', 'न', 'あ', '😀', '👩‍👩‍👧', '🇮🇳', ' ', '\t', '\n', '\r', '\u0000', '\u001f', '\u2028', '\u0301']));
      }
      const raw = pieces.join('');
      const clean = tidyName(raw);
      check([...clean].length <= NAME_MAX, `tidyName exceeded ${NAME_MAX} code points: ${[...clean].length}`);
      check(!CTRL.test(clean), `tidyName left control char in ${JSON.stringify(clean)}`);
      check(!/\s{2,}/.test(clean), 'tidyName left consecutive whitespace');
      equal(clean, clean.trim(), 'tidyName left outer whitespace');
      check(clean.isWellFormed(), 'tidyName split a surrogate pair');
      equal(tidyName(clean), clean, 'tidyName not idempotent');
    }
    note(`600 distinct email ids + 300 hostile Unicode names around the ${NAME_MAX}-char boundary verified`);
  },
};
