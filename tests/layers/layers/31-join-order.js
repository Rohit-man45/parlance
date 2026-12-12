import { joinStates } from '../../../shared/state.js';
import { randomCleanState } from '../kit-31-45.js';

/**
 * Commutativity of joinStates: joining copy A with copy B must always equal joining copy B with
 * copy A, including equal timestamps, differing epochs, inherited Object.prototype property names
 * as ids, and opposing card vs removal timestamps.
 */
export default {
  id: 31,
  kind: 'logic',
  name: 'joinStates is commutative across random states, epochs, ties and inherited property names',
  async run({ rng, equal, note }) {
    const pairs = 400;
    for (let i = 0; i < pairs; i += 1) {
      const a = randomCleanState(rng, { maxEpoch: 2 });
      const b = randomCleanState(rng, { maxEpoch: 2 });
      equal(joinStates(a, b), joinStates(b, a), `commutativity failed on pair ${i}`);
    }
    note(`${pairs} random pairs checked`);
  },
};
