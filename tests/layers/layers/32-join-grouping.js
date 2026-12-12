import { joinStates } from '../../../shared/state.js';
import { randomCleanState } from '../kit-31-45.js';

/**
 * Associativity of joinStates: (a join b) join c equals a join (b join c), and folding five
 * random states in random permutations always yields the exact same result.
 */
export default {
  id: 32,
  kind: 'logic',
  name: 'joinStates is associative and order-independent across multi-device folds',
  async run({ rng, equal, note }) {
    for (let i = 0; i < 250; i += 1) {
      const a = randomCleanState(rng, { maxEpoch: 2 });
      const b = randomCleanState(rng, { maxEpoch: 2 });
      const c = randomCleanState(rng, { maxEpoch: 2 });
      equal(joinStates(joinStates(a, b), c), joinStates(a, joinStates(b, c)), `associativity failed on triple ${i}`);
    }
    for (let i = 0; i < 60; i += 1) {
      const five = Array.from({ length: 5 }, () => randomCleanState(rng, { maxEpoch: 2 }));
      const fold = (list) => list.reduce((acc, s) => joinStates(acc, s));
      const base = fold(five);
      for (let p = 0; p < 4; p += 1) {
        equal(fold(rng.shuffle(five)), base, `5-way permutation ${p} of group ${i} differed`);
      }
    }
    note('250 triples + 60 x 4 five-way permutations checked');
  },
};
