import { dueCards, GRADES, newCard, preview, schedule } from '../../../src/lib/srs.js';

const MINUTE = 60_000;

/**
 * dueCards returns exactly cards with finite due <= now sorted most-overdue first (ignoring
 * garbage entries); preview agrees with schedule on unit ('min', 'd', 'mo') and count >= 1.
 */
export default {
  id: 37,
  kind: 'logic',
  name: 'dueCards filters and orders overdue cards accurately, and preview matches schedule',
  async run({ rng, check, equal, note }) {
    const now = Date.UTC(2026, 3, 10, 12);
    for (let i = 0; i < 150; i += 1) {
      const list = Array.from({ length: rng.int(0, 20) }, (_, idx) => {
        if (rng.bool(0.2)) return rng.pick([null, undefined, {}, { due: NaN }, { due: Infinity }, { due: '100' }]);
        return { id: `c${idx}`, due: now + rng.int(-100_000, 100_000) };
      });
      const due = dueCards(list, now);
      const expectedIds = list
        .filter((c) => Number.isFinite(c?.due) && c.due <= now)
        .sort((a, b) => a.due - b.due)
        .map((c) => c.id);
      equal(
        due.map((c) => c.id),
        expectedIds,
        `dueCards mismatch on list ${i}`,
      );
      for (let j = 1; j < due.length; j += 1) check(due[j - 1].due <= due[j].due, 'dueCards not sorted');
    }

    for (let i = 0; i < 200; i += 1) {
      let card = newCard(now);
      for (let r = 0; r < rng.int(0, 12); r += 1) card = schedule(card, rng.pick(GRADES), now);
      for (const grade of GRADES) {
        const next = schedule(card, grade, now);
        const shown = preview(card, grade, now);
        check(shown.count >= 1 && Number.isInteger(shown.count), 'preview count invalid');
        if (next.interval === 0) equal(shown, { count: Math.max(1, Math.round((next.due - now) / MINUTE)), unit: 'min' }, 'min preview mismatch');
        else if (next.interval < 30) equal(shown, { count: next.interval, unit: 'd' }, 'day preview mismatch');
        else equal(shown, { count: Math.max(1, Math.round(next.interval / 30)), unit: 'mo' }, 'month preview mismatch');
      }
    }
    note('150 random decks for dueCards + 600 preview/schedule checks passed');
  },
};
