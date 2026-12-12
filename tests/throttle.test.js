/**
 * Tests for the two brakes in server/throttle.js: the limiter (so many
 * requests per key in a window of time) and the backoff (a wait that doubles
 * with every failure after the first few).
 *
 * Time does not pass by itself here. Each test has a clock that stands still
 * until the test moves it, so every number below is exact.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackoff, createLimiter } from '../server/throttle.js';

/* ---------- Helpers ---------- */

/** A clock that stands still until a test moves it. */
function standingClock(start = Date.UTC(2026, 0, 15, 12)) {
  let t = start;
  return {
    now: () => t,
    pass: (ms) => {
      t += ms;
    },
  };
}

/** The wait after each of `times` failures in a row, with the clock standing still. */
function waitsAfterFailures(backoff, key, times) {
  const waits = [];
  for (let i = 0; i < times; i += 1) {
    backoff.fail(key);
    waits.push(backoff.wait(key));
  }
  return waits;
}

/* ---------- The limiter ---------- */

test('the limiter lets `max` requests of one key through in a window and refuses the ones after them', () => {
  const clock = standingClock();
  const limiter = createLimiter({ max: 3, windowMs: 60_000, now: clock.now });

  assert.deepEqual([limiter.take('a'), limiter.take('a'), limiter.take('a')], [0, 0, 0]);
  assert.equal(limiter.take('a'), 60);

  // A refusal is not a request: it is not counted and it does not make the window longer.
  for (let i = 0; i < 50; i += 1) limiter.take('a');
  clock.pass(20_000);
  assert.equal(limiter.take('a'), 40);
});

test('a refusal says how many seconds of the window are left, rounded up and never less than one', () => {
  const clock = standingClock();
  const limiter = createLimiter({ max: 1, windowMs: 10_000, now: clock.now });
  assert.equal(limiter.take('a'), 0);

  assert.equal(limiter.take('a'), 10);
  clock.pass(1);
  assert.equal(limiter.take('a'), 10, '9.999 seconds are left');
  clock.pass(999);
  assert.equal(limiter.take('a'), 9);
  clock.pass(8_000);
  assert.equal(limiter.take('a'), 1);
  clock.pass(999);
  assert.equal(limiter.take('a'), 1, 'one millisecond is left');

  // A window shorter than a second still asks for a whole one.
  const short = createLimiter({ max: 1, windowMs: 200, now: clock.now });
  short.take('a');
  assert.equal(short.take('a'), 1);
});

test('a window begins with the first request and ends for good: after it the count starts again', () => {
  const clock = standingClock();
  const limiter = createLimiter({ max: 2, windowMs: 60_000, now: clock.now });

  assert.equal(limiter.take('a'), 0);
  clock.pass(59_000);
  assert.equal(limiter.take('a'), 0);
  assert.equal(limiter.take('a'), 1, 'the window began with the first request, not with the second');

  clock.pass(999);
  assert.equal(limiter.take('a'), 1, 'one millisecond before the end');
  clock.pass(1);
  assert.equal(limiter.take('a'), 0, 'the window has ended');
  assert.equal(limiter.take('a'), 0);
  assert.equal(limiter.take('a'), 60, 'the new window began when the old one ended, and is counted from nothing');

  // Long after the last request the key starts from nothing as well.
  clock.pass(10 * 60_000);
  assert.deepEqual([limiter.take('a'), limiter.take('a'), limiter.take('a')], [0, 0, 60]);
});

test('every key has a count and a window of its own', () => {
  const clock = standingClock();
  const limiter = createLimiter({ max: 2, windowMs: 60_000, now: clock.now });

  assert.deepEqual([limiter.take('10.0.0.1'), limiter.take('10.0.0.1'), limiter.take('10.0.0.1')], [0, 0, 60]);
  assert.equal(limiter.take('10.0.0.2'), 0, 'another key is not held back');
  assert.equal(limiter.take('10.0.0.10'), 0, 'nor is one that begins with the same characters');

  // The windows are apart too: this key's began half a minute after the first one's.
  clock.pass(30_000);
  assert.deepEqual([limiter.take('late'), limiter.take('late'), limiter.take('late')], [0, 0, 60]);
  assert.equal(limiter.take('10.0.0.1'), 30);
  clock.pass(30_000);
  assert.equal(limiter.take('10.0.0.1'), 0);
  assert.equal(limiter.take('late'), 30);
});

test('a limiter that is given no clock reads the real one', () => {
  const limiter = createLimiter({ max: 1, windowMs: 60_000 });
  assert.equal(limiter.take('a'), 0);
  const wait = limiter.take('a');
  assert.ok(wait >= 59 && wait <= 60, `the wait was ${wait}`);
});

test('the limiter does not grow without end: when a great many keys have come, the ones whose window began first are forgotten', () => {
  const clock = standingClock();
  const limiter = createLimiter({ max: 1, windowMs: 60_000, now: clock.now });
  assert.equal(limiter.take('first'), 0);

  // A thousand other keys change nothing for the first one.
  for (let i = 0; i < 1_000; i += 1) limiter.take(`early-${i}`);
  assert.equal(limiter.take('first'), 60);

  // Thirty thousand do: the first key is no longer held, so it is let through again inside its window.
  for (let i = 0; i < 30_000; i += 1) limiter.take(`other-${i}`);
  assert.equal(limiter.take('first'), 0);
  // The newest keys are the ones that are kept.
  assert.equal(limiter.take('other-29999'), 60);
});

/* ---------- The backoff ---------- */

test('the first `free` failures follow one another without a wait; after them the next try has to wait baseMs', () => {
  const clock = standingClock();
  const backoff = createBackoff({ free: 3, baseMs: 10_000, maxMs: 80_000, forgetMs: 600_000, now: clock.now });

  assert.equal(backoff.wait('k'), 0, 'nothing is held against a key that never failed');
  backoff.fail('k');
  assert.equal(backoff.wait('k'), 0);
  backoff.fail('k');
  assert.equal(backoff.wait('k'), 0);
  backoff.fail('k');
  assert.equal(backoff.wait('k'), 10, 'three failures were free; a fourth try has to wait');
});

test('each failure after that doubles the wait, and the wait never goes past maxMs', () => {
  const clock = standingClock();
  const backoff = createBackoff({ free: 2, baseMs: 10_000, maxMs: 80_000, forgetMs: 600_000, now: clock.now });

  assert.deepEqual(waitsAfterFailures(backoff, 'k', 7), [0, 10, 20, 40, 80, 80, 80]);

  // A thousand more failures: the doubling does not run away, and the wait is still a number.
  assert.deepEqual([...new Set(waitsAfterFailures(backoff, 'k', 1_000))], [80]);

  // A maxMs that is not a power of two times baseMs is kept exactly.
  const odd = createBackoff({ free: 1, baseMs: 10_000, maxMs: 25_000, forgetMs: 600_000, now: clock.now });
  assert.deepEqual(waitsAfterFailures(odd, 'k', 4), [10, 20, 25, 25]);
});

test('a wait runs from the failure that caused it, counts down with the clock, and ends', () => {
  const clock = standingClock();
  const backoff = createBackoff({ free: 1, baseMs: 10_000, maxMs: 80_000, forgetMs: 600_000, now: clock.now });

  backoff.fail('k');
  assert.equal(backoff.wait('k'), 10);
  clock.pass(3_000);
  assert.equal(backoff.wait('k'), 7);
  clock.pass(6_999);
  assert.equal(backoff.wait('k'), 1, 'one millisecond is left, and a wait is never shorter than a second');
  clock.pass(1);
  assert.equal(backoff.wait('k'), 0, 'the wait is over');

  // Asking how long the wait is does not change it.
  backoff.fail('k');
  for (let i = 0; i < 20; i += 1) assert.equal(backoff.wait('k'), 20);

  // A failure in the middle of a wait starts the next, longer wait from that moment.
  clock.pass(5_000);
  assert.equal(backoff.wait('k'), 15);
  backoff.fail('k');
  assert.equal(backoff.wait('k'), 40);
});

test('after forgetMs without a failure the slate is clean', () => {
  const clock = standingClock();
  const backoff = createBackoff({ free: 2, baseMs: 10_000, maxMs: 80_000, forgetMs: 600_000, now: clock.now });

  // A moment before forgetMs is over the failures still count: the next one is the third.
  assert.deepEqual(waitsAfterFailures(backoff, 'soon', 2), [0, 10]);
  clock.pass(599_999);
  assert.equal(backoff.wait('soon'), 0, 'the wait itself ended long ago');
  backoff.fail('soon');
  assert.equal(backoff.wait('soon'), 20);

  // A moment after it they do not: the next failure is the first again.
  assert.deepEqual(waitsAfterFailures(backoff, 'late', 3), [0, 10, 20]);
  clock.pass(600_001);
  assert.equal(backoff.wait('late'), 0);
  assert.deepEqual(waitsAfterFailures(backoff, 'late', 3), [0, 10, 20]);

  // The time runs from the last failure, not from the first.
  assert.deepEqual(waitsAfterFailures(backoff, 'slow', 1), [0]);
  clock.pass(400_000);
  assert.deepEqual(waitsAfterFailures(backoff, 'slow', 1), [10]);
  clock.pass(400_000);
  assert.deepEqual(waitsAfterFailures(backoff, 'slow', 1), [20], 'eight hundred seconds after the first failure, four hundred after the second');
});

test('clear wipes the slate at once', () => {
  const clock = standingClock();
  const backoff = createBackoff({ free: 2, baseMs: 10_000, maxMs: 80_000, forgetMs: 600_000, now: clock.now });

  assert.deepEqual(waitsAfterFailures(backoff, 'k', 4), [0, 10, 20, 40]);
  backoff.clear('k');
  assert.equal(backoff.wait('k'), 0, 'no wait is left');
  assert.deepEqual(waitsAfterFailures(backoff, 'k', 3), [0, 10, 20], 'and the failures are counted from nothing');

  // Clearing a key that was never seen is not an error.
  backoff.clear('never seen');
  assert.equal(backoff.wait('never seen'), 0);
});

test('every key has failures and a wait of its own', () => {
  const clock = standingClock();
  const backoff = createBackoff({ free: 2, baseMs: 10_000, maxMs: 80_000, forgetMs: 600_000, now: clock.now });

  assert.deepEqual(waitsAfterFailures(backoff, 'login:ana:10.0.0.1', 3), [0, 10, 20]);
  assert.equal(backoff.wait('login:ana:10.0.0.2'), 0);
  assert.equal(backoff.wait('login:ana'), 0);
  assert.deepEqual(waitsAfterFailures(backoff, 'login:ana:10.0.0.2', 2), [0, 10]);

  backoff.clear('login:ana:10.0.0.2');
  assert.equal(backoff.wait('login:ana:10.0.0.1'), 20, 'clearing one key leaves the other as it was');
});

test('left to its defaults the backoff allows five failures, then waits 30 seconds, doubling up to 15 minutes, and forgets after 30 minutes', () => {
  const clock = standingClock();
  const backoff = createBackoff({ now: clock.now });

  assert.deepEqual(waitsAfterFailures(backoff, 'k', 12), [0, 0, 0, 0, 30, 60, 120, 240, 480, 900, 900, 900]);

  clock.pass(15 * 60_000);
  assert.equal(backoff.wait('k'), 0);
  clock.pass(15 * 60_000 - 1);
  backoff.fail('k');
  assert.equal(backoff.wait('k'), 900, 'half an hour less a millisecond after the last failure: still remembered');

  clock.pass(30 * 60_000 + 1);
  assert.deepEqual(waitsAfterFailures(backoff, 'k', 5), [0, 0, 0, 0, 30], 'forgotten');

  // With no settings at all it reads the real clock.
  const real = createBackoff();
  assert.equal(real.wait('k'), 0);
  real.fail('k');
  assert.equal(real.wait('k'), 0);
});

test('the backoff does not grow without end either: when a great many keys have failed, the ones that failed longest ago are forgotten', () => {
  const clock = standingClock();
  const backoff = createBackoff({ free: 1, baseMs: 60_000, maxMs: 600_000, forgetMs: 3_600_000, now: clock.now });
  backoff.fail('first');

  for (let i = 0; i < 1_000; i += 1) backoff.fail(`early-${i}`);
  assert.equal(backoff.wait('first'), 60, 'a thousand other keys change nothing for the first one');

  for (let i = 0; i < 30_000; i += 1) backoff.fail(`other-${i}`);
  assert.equal(backoff.wait('first'), 0, 'thirty thousand do');
  assert.equal(backoff.wait('other-29999'), 60, 'the keys that failed last are the ones that are kept');
});
