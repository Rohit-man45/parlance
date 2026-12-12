import { createBackoff, createLimiter } from '../../../server/throttle.js';

/**
 * Exact model-based verification of createLimiter and createBackoff (server/throttle.js) over
 * hundreds of random clock steps, keys, takes, failures and clears.
 */
export default {
  id: 52,
  kind: 'logic',
  name: 'createLimiter and createBackoff match exact mathematical models across random keys and clock jumps',
  async run({ rng, equal, note }) {
    // 1) createLimiter vs exact fixed-window model.
    let now = 10_000_000;
    const max = rng.int(3, 8);
    const windowMs = rng.pick([5000, 15_000, 60_000]);
    const limiter = createLimiter({ max, windowMs, now: () => now });
    const limModel = new Map();
    const keys = ['k1', 'k2', 'k3', 'k4'];

    for (let i = 0; i < 300; i += 1) {
      if (rng.bool(0.5)) now += rng.int(0, Math.floor(windowMs / 2));
      const key = rng.pick(keys);
      const actual = limiter.take(key);
      let win = limModel.get(key);
      if (!win || win.until <= now) {
        win = { count: 0, until: now + windowMs };
        limModel.set(key, win);
      }
      let expected = 0;
      if (win.count >= max) expected = Math.max(1, Math.ceil((win.until - now) / 1000));
      else win.count += 1;
      equal(actual, expected, `limiter mismatch on step ${i}`);
    }

    // 2) createBackoff vs exact exponential-backoff model.
    const free = rng.int(2, 5);
    const baseMs = rng.pick([10_000, 30_000]);
    const maxMs = baseMs * 8;
    const forgetMs = baseMs * 20;
    const backoff = createBackoff({ free, baseMs, maxMs, forgetMs, now: () => now });
    const boModel = new Map();
    const getRec = (key) => {
      const r = boModel.get(key);
      if (r && now - r.last > forgetMs) {
        boModel.delete(key);
        return undefined;
      }
      return r;
    };

    for (let i = 0; i < 300; i += 1) {
      if (rng.bool(0.6)) now += rng.int(0, Math.floor(forgetMs / 3));
      const key = rng.pick(keys);
      const op = rng.pick(['wait', 'wait', 'fail', 'fail', 'clear']);
      if (op === 'wait') {
        const r = getRec(key);
        const expected = r && r.until > now ? Math.max(1, Math.ceil((r.until - now) / 1000)) : 0;
        equal(backoff.wait(key), expected, `backoff.wait mismatch on step ${i}`);
      } else if (op === 'fail') {
        backoff.fail(key);
        const r = getRec(key) ?? { fails: 0, until: 0, last: 0 };
        r.fails += 1;
        r.last = now;
        if (r.fails >= free) r.until = now + Math.min(maxMs, baseMs * 2 ** Math.min(30, r.fails - free));
        boModel.set(key, r);
      } else {
        backoff.clear(key);
        boModel.delete(key);
      }
    }
    note(`300 limiter steps (max=${max}) + 300 backoff steps (free=${free}, base=${baseMs / 1000}s) matched models`);
  },
};
