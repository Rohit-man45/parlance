import { AHEAD, cleanState } from '../../../shared/state.js';
import { BASE_NOW } from '../kit-31-45.js';

/**
 * The `latest` timestamp bound in cleanState: no card.at, gone timestamp, or profileAt may exceed
 * `latest`; `latest = Infinity` leaves all finite timestamps untouched; cleaning again with a
 * looser bound t2 >= t1 changes nothing; and settle() removes a card iff its removal time >= card.at.
 */
export default {
  id: 35,
  kind: 'logic',
  name: 'cleanState enforces latest timestamp bounds, Infinity preserves times, and settle applies exact >= rule',
  async run({ rng, check, equal, note }) {
    for (let i = 0; i < 250; i += 1) {
      const latest = rng.pick([BASE_NOW - 10_000, BASE_NOW, BASE_NOW + AHEAD, BASE_NOW + 5 * AHEAD, Infinity]);
      const cards = {};
      const gone = {};
      const ids = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5'];
      for (const id of ids) {
        if (rng.bool(0.75)) cards[id] = { text: `word ${id}`, at: BASE_NOW + rng.int(-5, 10) * AHEAD, due: BASE_NOW };
        if (rng.bool(0.6)) gone[id] = BASE_NOW + rng.int(-5, 10) * AHEAD;
      }
      const raw = { profileAt: BASE_NOW + rng.int(-2, 10) * AHEAD, cards, gone };
      const cleaned = cleanState(raw, BASE_NOW, undefined, latest);

      check(cleaned.profileAt <= latest, 'profileAt exceeded latest');
      for (const c of Object.values(cleaned.cards)) check(c.at <= latest, 'card.at exceeded latest');
      for (const when of Object.values(cleaned.gone)) check(when <= latest, 'gone time exceeded latest');

      if (latest === Infinity) {
        equal(cleaned.profileAt, Math.max(0, raw.profileAt), 'Infinity altered profileAt');
      }

      // Monotonicity: cleaning again with a looser bound t2 >= latest changes nothing.
      if (Number.isFinite(latest)) {
        const looser = latest + rng.int(0, 5 * AHEAD);
        equal(cleanState(cleaned, BASE_NOW, undefined, looser), cleaned, 're-cleaning with looser latest changed state');
      }

      // Exact settle() rule on each id.
      for (const id of ids) {
        const cardAt = cards[id] ? Math.min(Math.max(0, Math.floor(cards[id].at)), latest) : null;
        const goneAt = gone[id] ? Math.min(Math.max(0, Math.floor(gone[id])), latest) : 0;
        if (cardAt === null) {
          equal(Object.hasOwn(cleaned.cards, id), false, 'phantom card appeared');
          equal(Object.hasOwn(cleaned.gone, id), goneAt > 0, 'gone presence mismatch when no card');
        } else if (goneAt > 0 && goneAt >= cardAt) {
          equal(Object.hasOwn(cleaned.cards, id), false, 'card survived removal dated >= card.at');
          equal(cleaned.gone[id], goneAt, 'removal timestamp mismatch');
        } else {
          equal(Object.hasOwn(cleaned.cards, id), true, 'card dropped when removal was older than card.at');
          equal(Object.hasOwn(cleaned.gone, id), false, 'older removal tombstone was not pruned');
        }
      }
    }
    note('250 randomized latest-bound and settle() checks passed');
  },
};
