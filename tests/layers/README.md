# Test layers

A layer is one randomized test with a seed. There are one hundred of them. The
unit tests in `tests/*.test.js` check chosen examples; a layer draws hundreds of
cases from a seeded generator and checks properties that must hold for all of
them: "the server never answers 5xx", "two devices end with the same state",
"no text runs off the screen". The same seed draws the same cases again.

| Layers | Kind | What runs |
| --- | --- | --- |
| 1–20 | `server` | the real server on a port of its own, with accounts in a folder that is thrown away |
| 21–30 | `sync` | the app's own store and sync engine in worker threads ("devices") against that server |
| 31–60 | `logic` | pure functions of `shared/`, `server/` and `src/lib/` |
| 61–100 | `browser` | headless Chrome on the built app (`npm run build` first) |

## Running

```
npm run layers                      # 1–60 (server, sync, logic)
npm run layers:browser              # 61–100, needs Chrome & puppeteer-core (set CHROME_PATH / PUPPETEER_MODULE if needed)
node tests/layers/run.js --only=22,24,31-35
node tests/layers/run.js --seed=7   # another master seed: every layer draws other cases
node tests/layers/run.js --only=24 --layer-seed=2691826350   # reproduce one ledger entry
```

Each run appends one line per layer to `docs/test-ledger.jsonl` (`--no-ledger`
writes none): the layer, its seed, how many checks it made, how long it took,
whether it passed, the error if it did not, and `tree`, a hash of every source
file, so that two entries can be seen to have tested the same code.

## Writing a layer

`layers/NN-short-name.js`, where NN is the layer's number:

```js
export default {
  id: 31,
  kind: 'logic',
  name: 'joining two states gives the same result in either order',
  async run({ rng, check, equal, note, seed }) {
    for (let i = 0; i < 300; i += 1) {
      const [a, b] = [randomState(rng), randomState(rng)];
      equal(joinStates(a, b), joinStates(b, a), 'the order of the two copies changed the result');
    }
  },
};
```

- `rng` (harness.js) is the only source of randomness: `int(min, max)`,
  `pick(list)`, `bool(chance)`, `shuffle`, `sample`, `string(length, alphabet)`,
  `word()`, `text(max)` (with odd characters), `json(depth)` (any JSON value,
  including `__proto__` keys), `fork(label)`. Never `Math.random`.
- `check(condition, message)` and `equal(actual, expected, message)` count what
  was verified and throw when it does not hold. The message says what went
  wrong in words a reader of the ledger understands.
- `note(text)` adds a line to the ledger entry: a number worth knowing.
- `server-kit.js`: `startApp({ env, limits, clock, accounts, scrypt, dir, app })`
  gives `{ url, call(method, path, { body, raw, token, headers }), accounts, dir,
  clock, reopen(), close() }`; `createClock()`; `newAccount(app, rng)`. Limits
  are off unless the layer asks for `'real'` ones. The tutor routes have their
  own per-address limit: pass `env: { RATE_LIMIT_PER_MIN: '100000' }` when a
  layer sends many requests to them.
- `device.js`: `openDevice({ url, skew, storage, pace })` is a browser without
  the browser: `call('signUp' | 'signIn' | 'act' | 'state' | 'network' | …)`,
  `settle()`, `close()`. `edits.js` draws learner actions; `sync-kit.js` has
  `converge(devices)`.
- All layers of a run share one process. A layer that uses a module with state
  of its own (`src/lib/store.js`) puts that state where it needs it first, or
  uses a device, which has a fresh copy.
- A layer closes what it opens (`try { … } finally { await app.close(); }`).

A layer must be able to fail. Its comment says what it guards against, and it
is worth breaking the code once on purpose to see the layer notice.
