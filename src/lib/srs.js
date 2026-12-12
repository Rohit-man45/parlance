/**
 * Spaced repetition: when to show a phrase again.
 *
 * Each time you recall a phrase, the gap before the next review grows; when
 * you forget it, the gap resets. This is the SM-2 idea used by Anki, cut down
 * to three answers. Pure functions with no I/O, so they are easy to test.
 */
export const GRADES = ['again', 'good', 'easy'];

const MINUTE = 60_000;
const DAY = 86_400_000;
const MIN_EASE = 1.3;
const MAX_EASE = 3.5;
const MAX_INTERVAL = 3650; // 10 years cap prevents exponential overflow

const clampEase = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(MAX_EASE, Math.max(MIN_EASE, v)) : 2.5);
const clampInterval = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(MAX_INTERVAL, Math.round(v)) : 0);
const clampReps = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** A new card is due immediately. `interval` is in days, `ease` is how fast the gap grows. */
export const newCard = (now = Date.now()) => ({ ease: 2.5, interval: 0, reps: 0, due: now });

/** The card's schedule after one review. */
export function schedule(card, grade, now = Date.now()) {
  const ease = clampEase(card?.ease);
  const interval = clampInterval(card?.interval);
  const reps = clampReps(card?.reps);
  const ts = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();

  if (grade === 'again') {
    return { ease: Math.max(MIN_EASE, Number((ease - 0.2).toFixed(4))), interval: 0, reps: 0, due: ts + 10 * MINUTE };
  }
  if (grade === 'good') {
    const raw = reps === 0 ? 1 : Math.max(reps === 1 ? 3 : interval + 1, interval + 1, Math.round(interval * ease));
    const next = Math.min(MAX_INTERVAL, raw);
    return { ease, interval: next, reps: reps + 1, due: ts + next * DAY };
  }
  if (grade === 'easy') {
    const raw = reps === 0 ? 4 : Math.max(reps === 1 ? 4 : interval + 2, interval + 2, Math.round(interval * ease * 1.3));
    const next = Math.min(MAX_INTERVAL, raw);
    return { ease: Math.min(MAX_EASE, Number((ease + 0.15).toFixed(4))), interval: next, reps: reps + 1, due: ts + next * DAY };
  }
  throw new Error(`Unknown grade: ${grade}`);
}

/** Cards due now, the most overdue first. */
export const dueCards = (cards, now = Date.now()) => cards.filter((card) => Number.isFinite(card?.due) && card.due <= now).sort((a, b) => a.due - b.due);

/**
 * What an answer would do: how long until the phrase comes back, as
 * { count, unit } with unit 'min' | 'd' | 'mo'. The page writes it out in the
 * learner's language (duration() in src/i18n).
 */
export function preview(card, grade, now = Date.now()) {
  const ts = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  const next = schedule(card, grade, ts);
  if (next.interval === 0) return { count: Math.max(1, Math.round((next.due - ts) / MINUTE)), unit: 'min' };
  if (next.interval < 30) return { count: next.interval, unit: 'd' };
  return { count: Math.max(1, Math.round(next.interval / 30)), unit: 'mo' };
}
