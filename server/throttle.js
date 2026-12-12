/**
 * Two small brakes, both kept in memory (they start empty when the server
 * restarts, and are not shared between servers).
 *
 *   createLimiter()  so many requests per key in a fixed window of time
 *   createBackoff()  a wait that doubles with every failure after the first few
 *
 * A key is whatever the caller wants to slow down: an address, an account, or
 * the two together.
 */

/** The oldest keys are dropped past this many, so the maps cannot grow without end. */
const KEPT = 20_000;

function trim(map) {
  while (map.size > KEPT) map.delete(map.keys().next().value);
}

/**
 * take(key) counts one request and returns 0 when it may go ahead, or the
 * number of seconds until the window ends when the key has used its share.
 */
export function createLimiter({ max, windowMs, now = Date.now }) {
  const windows = new Map(); // key -> { count, until }
  return {
    take(key) {
      const at = now();
      let window = windows.get(key);
      if (!window || window.until <= at) {
        window = { count: 0, until: at + windowMs };
        windows.delete(key);
        windows.set(key, window);
        trim(windows);
      }
      if (window.count >= max) return Math.max(1, Math.ceil((window.until - at) / 1000));
      window.count += 1;
      return 0;
    },
  };
}

/**
 * For guesses at a secret. The first `free` failures cost nothing; after that
 * each one doubles the wait, from `baseMs` up to `maxMs`. A success, or
 * `forgetMs` without a failure, wipes the slate.
 *
 *   wait(key)   seconds until the next try is allowed (0: go ahead)
 *   fail(key)   one more failure
 *   clear(key)  it was the right secret
 */
export function createBackoff({ free = 5, baseMs = 30_000, maxMs = 15 * 60_000, forgetMs = 30 * 60_000, now = Date.now } = {}) {
  const records = new Map(); // key -> { fails, until, last }
  const current = (key) => {
    const record = records.get(key);
    if (record && now() - record.last > forgetMs) {
      records.delete(key);
      return undefined;
    }
    return record;
  };
  return {
    wait(key) {
      const record = current(key);
      return record && record.until > now() ? Math.max(1, Math.ceil((record.until - now()) / 1000)) : 0;
    },
    fail(key) {
      const record = current(key) ?? { fails: 0, until: 0, last: 0 };
      record.fails += 1;
      record.last = now();
      if (record.fails >= free) record.until = now() + Math.min(maxMs, baseMs * 2 ** Math.min(30, record.fails - free));
      records.delete(key);
      records.set(key, record);
      trim(records);
    },
    clear(key) {
      records.delete(key);
    },
  };
}
