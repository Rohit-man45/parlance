/**
 * Shared generator for logic layers 31-45: builds random clean learner states with overlapping
 * ids, varied timestamps (including ties), and optional removals or epochs.
 */
import { LANGUAGES, LEVELS, SPOKEN } from '../../shared/index.js';
import { cleanState } from '../../shared/state.js';

export const BASE_NOW = Date.UTC(2026, 5, 1, 12);

const POOL_IDS = ['es:cafe:0', 'es:cafe:1', 'es:hotel:0', 'ja:words:hello', 'fr:ai:bonjour', 'hi:doctor:2', 'toString', 'valueOf', '__defineSetter__'];
const POOL_SCENES = ['es:cafe', 'es:hotel', 'es:doctor', 'ja:foundation:sounds', 'fr:work', 'de:pitch'];
const POOL_FLAGS = ['listen', 'speak', 'roleplay', 'done'];

/** Returns a random clean state using `now` as the clock. */
export function randomCleanState(rng, { now = BASE_NOW, maxEpoch = 1, maxCards = 6, maxGone = 4, poolIds = POOL_IDS } = {}) {
  const speaks = rng.pick(SPOKEN).code;
  const learns = rng.pick(LANGUAGES.filter((l) => l.code !== speaks.split('-')[0])).code;
  const level = rng.pick(LEVELS).id;
  const progress = {};
  for (let i = 0; i < rng.int(0, 4); i += 1) {
    const key = rng.pick(POOL_SCENES);
    progress[key] = Object.fromEntries(rng.sample(POOL_FLAGS, rng.int(1, 3)).map((f) => [f, true]));
  }
  const cards = {};
  const times = [now - 5000, now - 4000, now - 4000, now - 2000, now - 1000, now];
  for (let i = 0; i < rng.int(0, maxCards); i += 1) {
    const id = rng.pick(poolIds);
    const at = rng.pick(times);
    Object.defineProperty(cards, id, {
      enumerable: true,
      configurable: true,
      writable: true,
      value: {
        id,
        lang: learns,
        locale: LANGUAGES.find((l) => l.code === learns).locale,
        text: `${rng.word(3, 8)} ${rng.word(2, 5)}`,
        roman: rng.bool(0.3) ? rng.word(3, 8) : '',
        meaning: rng.word(3, 8),
        from: rng.pick(['Cafe', 'Words', 'AI']),
        ease: rng.pick([1.3, 2.1, 2.5, 2.8, 3.5]),
        interval: rng.int(0, 60),
        reps: rng.int(0, 10),
        due: now + rng.int(-3, 10) * 86_400_000,
        at,
      },
    });
  }
  const gone = {};
  for (let i = 0; i < rng.int(0, maxGone); i += 1) {
    const id = rng.pick(poolIds);
    Object.defineProperty(gone, id, { enumerable: true, configurable: true, writable: true, value: rng.pick(times) });
  }
  return cleanState(
    {
      epoch: maxEpoch > 0 && rng.bool(0.2) ? rng.int(1, maxEpoch) : 0,
      profile: { speaks, learns, level },
      profileAt: rng.pick([0, ...times]),
      progress,
      cards,
      gone,
    },
    now,
  );
}
