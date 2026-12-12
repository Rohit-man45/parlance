import { cleanState, joinStates, LIMITS, STATE_BYTES } from '../../../shared/state.js';
import { newAccount, startApp } from '../server-kit.js';

/**
 * Fuzzing PUT /api/me/state with random JSON objects and near-state shapes (wrong types, huge
 * numbers, __proto__ keys, oversized ids/cards): every response is 200 with a canonical clean
 * state within LIMITS and STATE_BYTES, matching a running model of cleanState + joinStates,
 * with monotonic rev and zero prototype pollution.
 */
export default {
  id: 13,
  kind: 'server',
  name: 'random and hostile states sent to PUT /api/me/state stay clean, within limits, and match the join model',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    try {
      const acct = await newAccount(app, rng);
      let model = null;
      let lastRev = 0;

      const makeState = () => {
        if (rng.bool(0.3)) {
          const obj = rng.json(3);
          return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : { x: obj };
        }
        const cards = {};
        const cardCount = rng.int(0, 12);
        for (let i = 0; i < cardCount; i += 1) {
          const id = rng.pick(['__proto__', 'constructor', 'toString', '', 'x'.repeat(LIMITS.id + 50), `es:c:${rng.int(0, 8)}`]);
          Object.defineProperty(cards, id, {
            enumerable: true,
            configurable: true,
            writable: true,
            value: rng.bool(0.25)
              ? rng.json(1)
              : {
                  text: rng.bool(0.2) ? '   ' : rng.text(rng.int(1, 80), 0.25),
                  lang: rng.pick(['es', 'ja', 'bogus', 123]),
                  ease: rng.pick([0, -5, 1.3, 2.5, 99, 'bad']),
                  interval: rng.pick([-1, 0, 10, 999999]),
                  reps: rng.pick([-3, 0, 2.7, 50]),
                  due: rng.pick([-1e12, 0, Date.now(), 1e18, 'nope']),
                  at: rng.pick([-10, 0, Date.now() - 1000, Date.now() + 9e12]),
                },
          });
        }
        const gone = {};
        for (let i = 0; i < rng.int(0, 6); i += 1) {
          const id = rng.pick(['__proto__', 'toString', `es:c:${rng.int(0, 8)}`]);
          Object.defineProperty(gone, id, { enumerable: true, configurable: true, writable: true, value: rng.pick([-1, 0, Date.now(), Date.now() + 9e12, 'bad']) });
        }
        return {
          epoch: rng.pick([0, 0, 0, 1, -5, 'bad']),
          profile: rng.bool(0.3) ? rng.json(1) : { speaks: rng.pick(['en', 'es', 'hi-Latn', 'xx']), learns: rng.pick(['es', 'hi', 'ja', 'xx']), level: rng.pick(['A1', 'A2', 'B1', 'C1', 'Z9']) },
          profileAt: rng.pick([0, Date.now(), Date.now() + 5e11, -100]),
          progress: rng.bool(0.3)
            ? rng.json(1)
            : { [`es:scene${rng.int(0, 5)}`]: { listen: true, bad: 'yes', __proto__: true }, '__proto__': { listen: true }, 'bad key with space': { listen: true } },
          cards,
          gone,
        };
      };

      const rounds = 60;
      for (let i = 0; i < rounds; i += 1) {
        const sent = makeState();
        const res = await app.call('PUT', '/api/me/state', { token: acct.token, body: { state: sent } });
        equal(res.status, 200, `round ${i} PUT /api/me/state answered ${res.status}: ${res.text.slice(0, 200)}`);
        const { state, rev, now } = res.json;
        check(typeof now === 'number' && now > 0, 'answer missing server now');
        equal(cleanState(state, now), state, `round ${i} returned non-canonical state`);
        check(Object.keys(state.cards).length <= LIMITS.cards, 'card count over limit');
        check(Object.keys(state.gone).length <= LIMITS.gone, 'gone count over limit');
        check(Object.keys(state.progress).length <= LIMITS.progress, 'progress count over limit');
        check(Buffer.byteLength(JSON.stringify({ state })) < STATE_BYTES, 'serialized state exceeded STATE_BYTES');

        const cleaned = cleanState(sent, now);
        const expected = model ? cleanState(joinStates(cleanState(model, now), cleaned), now) : cleaned;
        const changed = !model || JSON.stringify(expected) !== JSON.stringify(cleanState(model, now));
        equal(state, expected, `round ${i} server state disagreed with join model`);
        equal(rev, changed ? lastRev + 1 : lastRev, `round ${i} rev did not increment exactly on change`);
        model = state;
        lastRev = rev;

        if (i % 15 === 14) {
          const get = await app.call('GET', '/api/me/state', { token: acct.token });
          equal(get.status, 200, 'GET /api/me/state failed');
          equal(get.json.state, model, 'GET returned different state than last PUT');
          equal(get.json.rev, lastRev, 'GET returned different rev than last PUT');
        }
      }
      equal(Object.keys(Object.prototype), [], 'Object.prototype polluted');
      note(`${rounds} hostile state PUTs verified against join model, final rev ${lastRev}`);
    } finally {
      await app.close();
    }
  },
};
