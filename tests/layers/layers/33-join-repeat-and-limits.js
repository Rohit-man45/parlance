import { cleanState, joinStates, LIMITS, sameState } from '../../../shared/state.js';
import { BASE_NOW, randomCleanState } from '../kit-31-45.js';

/**
 * Idempotence and convergence under LIMITS: joining a state with itself or re-joining changes
 * nothing; and when two devices plus a server jointly exceed LIMITS.cardChars or LIMITS.goneChars,
 * repeating the clean(join(...)) sync exchange converges within a few rounds with zero oscillation.
 */
export default {
  id: 33,
  kind: 'logic',
  name: 'joinStates is idempotent and repeated clean+join exchanges converge under card and removal limits',
  async run({ rng, check, equal, note }) {
    for (let i = 0; i < 250; i += 1) {
      const a = randomCleanState(rng, { maxEpoch: 2 });
      const b = randomCleanState(rng, { maxEpoch: 2 });
      equal(joinStates(a, a), a, `join(a, a) !== a on ${i}`);
      const ab = joinStates(a, b);
      equal(joinStates(ab, a), ab, `join(ab, a) !== ab on ${i}`);
      equal(joinStates(b, ab), ab, `join(b, ab) !== ab on ${i}`);
    }

    // Over-limit exchange convergence (cardChars & goneChars).
    const makeBig = (prefix, count, textLen) => {
      const cards = {};
      const gone = {};
      for (let i = 0; i < count; i += 1) {
        const id = `es:${prefix}:${i}`;
        cards[id] = { id, lang: 'es', locale: 'es-ES', text: 'x'.repeat(textLen), roman: '', meaning: 'y'.repeat(textLen), from: prefix, at: BASE_NOW - rng.int(1, 50_000), due: BASE_NOW };
      }
      for (let i = 0; i < 80; i += 1) {
        gone[`es:rm:${prefix}:${i}:${'z'.repeat(400)}`] = BASE_NOW - rng.int(1, 50_000);
      }
      return cleanState({ cards, gone }, BASE_NOW);
    };

    for (let trial = 0; trial < 8; trial += 1) {
      let devA = makeBig('A', 220, 1100);
      let devB = makeBig('B', 220, 1100);
      let server = cleanState({}, BASE_NOW);
      let rounds = 0;
      for (; rounds < 8; rounds += 1) {
        const prev = [server, devA, devB];
        server = cleanState(joinStates(server, devA), BASE_NOW);
        devA = cleanState(joinStates(server, devA), BASE_NOW);
        server = cleanState(joinStates(server, devB), BASE_NOW);
        devB = cleanState(joinStates(server, devB), BASE_NOW);
        server = cleanState(joinStates(server, devA), BASE_NOW);
        devA = cleanState(joinStates(server, devA), BASE_NOW);
        if (sameState(server, prev[0]) && sameState(devA, prev[1]) && sameState(devB, prev[2])) break;
      }
      equal(devA, server, `trial ${trial}: devA did not converge with server`);
      equal(devB, server, `trial ${trial}: devB did not converge with server`);
      check(rounds < 8, `trial ${trial}: exchange did not stabilize within 8 rounds`);
      const cardChars = Object.entries(server.cards).reduce((s, e) => s + JSON.stringify(e).length, 0);
      const goneChars = Object.entries(server.gone).reduce((s, e) => s + JSON.stringify(e).length, 0);
      check(cardChars <= LIMITS.cardChars, 'cardChars exceeded after convergence');
      check(goneChars <= LIMITS.goneChars, 'goneChars exceeded after convergence');
    }
    note('250 idempotence triples + 8 over-limit 3-party sync exchanges converged cleanly');
  },
};
