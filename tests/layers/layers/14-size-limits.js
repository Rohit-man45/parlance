import { STATE_BYTES } from '../../../shared/state.js';
import { newAccount, startApp } from '../server-kit.js';

/**
 * Request body limits: small routes refuse payloads over 32 kB with 413 JSON; PUT /api/me/state
 * refuses unauthenticated huge payloads with 401 before parsing them, accepts a maximal valid
 * state within LIMITS (even in 3-byte scripts), refuses payloads over STATE_BYTES with 413, and
 * keeps serving normal requests afterwards.
 */
export default {
  id: 14,
  kind: 'server',
  name: 'body size limits hold for small routes and maximal states, and unauthenticated large PUTs fail 401',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    try {
      const acct = await newAccount(app, rng);

      // Small route: under 32 kB parsed (400 schema), over 32 kB -> 413 JSON.
      const under32 = JSON.stringify({ name: 'a'.repeat(20_000) });
      const resUnder = await app.call('PATCH', '/api/me', { token: acct.token, raw: under32, headers: { 'content-type': 'application/json' } });
      equal(resUnder.status, 400, '20 kB rename should reach schema (400), not 413');
      const over32 = JSON.stringify({ name: 'a'.repeat(40_000) });
      const resOver = await app.call('PATCH', '/api/me', { token: acct.token, raw: over32, headers: { 'content-type': 'application/json' } });
      equal(resOver.status, 413, '40 kB body on small route was not refused 413');
      check(typeof resOver.json?.error === 'string', '413 response was not JSON');

      // Huge PUT /api/me/state without token -> 401 (auth runs before reading body).
      const huge = `{"state":{"blob":"${'x'.repeat(STATE_BYTES + 200_000)}"}}`;
      const unauth = await app.call('PUT', '/api/me/state', { raw: huge, headers: { 'content-type': 'application/json' } });
      equal([unauth.status, unauth.json?.code], [401, 'signed_out'], 'unauthenticated huge PUT was not refused 401');

      // Over STATE_BYTES WITH a real token -> 413 JSON.
      const tooBig = await app.call('PUT', '/api/me/state', { token: acct.token, raw: huge, headers: { 'content-type': 'application/json' } });
      equal(tooBig.status, 413, 'state over STATE_BYTES was not refused 413');
      check(typeof tooBig.json?.error === 'string', '413 on state route was not JSON');

      // Maximal valid state in a 3-byte UTF-8 script (Japanese) fills cardChars & goneChars and still round-trips!
      const now = Date.now();
      const cards = {};
      const phrase = 'あ'.repeat(400); // 400 chars = 1200 UTF-8 bytes
      for (let i = 0; i < 400; i += 1) {
        const id = `ja:ai:${i}:${'漢'.repeat(20)}`;
        cards[id] = { id, lang: 'ja', locale: 'ja-JP', text: phrase, roman: 'a'.repeat(300), meaning: 'い'.repeat(300), from: 'AI', ease: 2.5, interval: 1, reps: 1, due: now, at: now - i };
      }
      const maxPayload = { epoch: 0, profile: { speaks: 'en', learns: 'ja', level: 'A1' }, profileAt: now, progress: { 'ja:cafe': { listen: true } }, cards, gone: {} };
      const bytes = Buffer.byteLength(JSON.stringify({ state: maxPayload }));
      check(bytes < STATE_BYTES, `test state (${bytes}) must be under STATE_BYTES`);
      const put = await app.call('PUT', '/api/me/state', { token: acct.token, body: { state: maxPayload } });
      equal(put.status, 200, `maximal valid state PUT answered ${put.status}: ${put.text.slice(0, 200)}`);
      const get = await app.call('GET', '/api/me/state', { token: acct.token });
      equal(get.status, 200, 'GET after maximal state PUT failed');
      equal(get.json.state, put.json.state, 'maximal state did not round-trip identically');

      // Ordinary request after 413 still works.
      equal((await app.call('GET', '/api/me', { token: acct.token })).status, 200, 'ordinary request failed after 413');
      note(`32 kB & ${(STATE_BYTES / 1e6).toFixed(1)} MB limits verified; ${(bytes / 1024).toFixed(0)} kB 3-byte-UTF8 state round-tripped (${Object.keys(get.json.state.cards).length} cards)`);
    } finally {
      await app.close();
    }
  },
};
