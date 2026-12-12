import { GRADES, newCard, schedule } from '../../../src/lib/srs.js';

const MINUTE = 60_000;
const DAY = 86_400_000;

/**
 * Spaced-repetition scheduler properties across random review histories and hostile card inputs:
 * bounded ease [1.3, 3.5] and interval [0, 3650], exact 'again' reset to 10 minutes, 'easy' never
 * earlier than 'good', monotonic growth across consecutive passes, garbage inputs never throw,
 * and unknown grades throw.
 */
export default {
  id: 36,
  kind: 'logic',
  name: 'SRS schedule keeps ease and interval bounded, grows monotonically on passes, and survives garbage inputs',
  async run({ rng, check, equal, note }) {
    let reviews = 0;
    for (let deck = 0; deck < 80; deck += 1) {
      let now = Date.UTC(2026, 0, 1) + rng.int(0, 1e9);
      let card = newCard(now);
      const len = rng.int(5, 25);
      for (let step = 0; step < len; step += 1) {
        const good = schedule(card, 'good', now);
        const easy = schedule(card, 'easy', now);
        check(easy.interval >= good.interval, 'easy scheduled sooner than good');
        check(easy.due >= good.due, 'easy due earlier than good');

        const grade = rng.pick(GRADES);
        const next = schedule(card, grade, now);
        check(Number.isInteger(next.interval) && next.interval >= 0 && next.interval <= 3650, `interval out of bounds: ${next.interval}`);
        check(next.ease >= 1.3 && next.ease <= 3.5, `ease out of bounds: ${next.ease}`);
        if (grade === 'again') {
          equal([next.interval, next.reps, next.due], [0, 0, now + 10 * MINUTE], 'again did not reset to 10 min');
        } else {
          equal(next.reps, card.reps + 1, `${grade} did not increment reps`);
          equal(next.due, now + next.interval * DAY, `${grade} due mismatch`);
          check(next.interval >= card.interval, `${grade} shortened interval from ${card.interval} to ${next.interval}`);
        }
        card = next;
        now = next.due + rng.int(0, 3 * DAY);
        reviews += 1;
      }
    }

    // Garbage inputs never throw and come out in valid ranges.
    for (let i = 0; i < 150; i += 1) {
      const bad = rng.json(2);
      const next = schedule(bad, rng.pick(GRADES), rng.pick([Date.now(), NaN, Infinity, 'bad']));
      check(next.ease >= 1.3 && next.ease <= 3.5, 'garbage card produced invalid ease');
      check(next.interval >= 0 && next.interval <= 3650, 'garbage card produced invalid interval');
      check(Number.isFinite(next.due), 'garbage card produced non-finite due');
    }

    let threw = false;
    try {
      schedule(newCard(0), 'invalid');
    } catch {
      threw = true;
    }
    check(threw, 'unknown grade did not throw');
    note(`${reviews} random reviews across 80 cards + 150 garbage cards checked`);
  },
};
