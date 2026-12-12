import { createCache } from '../../../server/cache.js';

/**
 * LRU + TTL cache (server/cache.js) verified against a reference model over random get/set
 * sequences with a movable clock: hits match exact age <= maxAgeMs and LRU capacity `limit`,
 * a get refreshes recency, and size never exceeds `limit`.
 */
export default {
  id: 45,
  kind: 'logic',
  name: 'createCache matches an exact LRU + TTL model over random gets, sets and clock advances',
  async run({ rng, equal, note }) {
    const limit = rng.int(4, 12);
    const maxAgeMs = rng.pick([1000, 5000, 30_000]);
    let now = 1_000_000;
    const cache = createCache({ limit, maxAgeMs, now: () => now });
    const model = new Map(); // insertion-ordered LRU: oldest first

    const keys = Array.from({ length: limit * 2 }, (_, i) => `k${i}`);
    const ops = 400;
    let hits = 0;
    let misses = 0;

    for (let i = 0; i < ops; i += 1) {
      if (rng.bool(0.4)) now += rng.int(0, Math.floor(maxAgeMs / 2));
      const key = rng.pick(keys);
      if (rng.bool(0.5)) {
        const val = { v: i, w: rng.word() };
        cache.set(key, val);
        model.delete(key);
        model.set(key, { val, at: now });
        while (model.size > limit) model.delete(model.keys().next().value);
      } else {
        const actual = cache.get(key);
        const entry = model.get(key);
        let expected;
        if (entry) {
          model.delete(key);
          if (now - entry.at <= maxAgeMs) {
            model.set(key, entry);
            expected = entry.val;
          }
        }
        equal(actual, expected, `cache.get(${key}) disagreed with model at step ${i}`);
        if (expected !== undefined) hits += 1;
        else misses += 1;
      }
      if (typeof cache.size === 'function') equal(cache.size(), model.size, 'cache size mismatch');
    }
    note(`limit=${limit}, ttl=${maxAgeMs}ms: ${ops} ops (${hits} hits, ${misses} misses) matched model`);
  },
};
