import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dueCards, newCard, preview, schedule } from '../src/lib/srs.js';

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

test('newCard is due immediately with standard ease', () => {
  const c = newCard(NOW);
  assert.equal(c.reps, 0);
  assert.equal(c.ease, 2.5);
  assert.equal(c.due, NOW);
});

test('good reviews grow the interval from 1d to 3d and then by ease', () => {
  const c1 = schedule(newCard(NOW), 'good', NOW);
  assert.equal(c1.interval, 1);
  assert.equal(c1.reps, 1);

  const c2 = schedule(c1, 'good', NOW + DAY);
  assert.equal(c2.interval, 3);
  assert.equal(c2.reps, 2);

  const c3 = schedule(c2, 'good', NOW + 4 * DAY);
  assert.equal(c3.interval, 8); // round(3 * 2.5)
  assert.equal(c3.reps, 3);
});

test('again resets reps and schedules a 10-minute relearn while clamping ease', () => {
  let card = newCard(NOW);
  for (let i = 0; i < 12; i++) card = schedule(card, 'again', NOW);
  assert.equal(card.reps, 0);
  assert.equal(card.interval, 0);
  assert.equal(card.ease, 1.3);
  assert.deepEqual(preview(card, 'again', NOW), { count: 10, unit: 'min' });
});

test('easy grows interval faster and raises ease', () => {
  const c = schedule(newCard(NOW), 'easy', NOW);
  assert.equal(c.interval, 4);
  assert.equal(c.ease, 2.65);
  assert.deepEqual(preview(newCard(NOW), 'easy', NOW), { count: 4, unit: 'd' });
  assert.deepEqual(preview({ ease: 2.5, interval: 30, reps: 5, due: NOW }, 'good', NOW), { count: 3, unit: 'mo' }); // 75 days
});

test('dueCards filters and sorts most overdue first', () => {
  const cards = [
    { id: 'future', due: NOW + DAY },
    { id: 'now', due: NOW },
    { id: 'oldest', due: NOW - 5000 },
  ];
  assert.deepEqual(
    dueCards(cards, NOW).map((c) => c.id),
    ['oldest', 'now'],
  );
});

test('schedule caps long intervals and recovers from non-finite or negative fields', () => {
  let c = newCard(NOW);
  for (let i = 0; i < 50; i++) c = schedule(c, 'easy', c.due);
  assert.ok(Number.isFinite(c.interval) && c.interval <= 3650);
  assert.ok(c.ease <= 3.5);

  const recovered = schedule({ ease: NaN, interval: -5, reps: -2, due: NaN }, 'good', NOW);
  assert.ok(Number.isFinite(recovered.ease) && recovered.interval === 1 && recovered.due > NOW);
});

test('grading good after an easy first review grows the interval instead of shrinking it from 4d to 3d', () => {
  const afterEasy = schedule(newCard(NOW), 'easy', NOW);
  assert.equal(afterEasy.interval, 4);
  const afterGood = schedule(afterEasy, 'good', afterEasy.due);
  assert.ok(afterGood.interval > afterEasy.interval, `expected > 4d, got ${afterGood.interval}d`);
});
