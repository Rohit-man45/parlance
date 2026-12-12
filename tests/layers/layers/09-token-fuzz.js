import { newAccount, startApp } from '../server-kit.js';

/**
 * Fuzzing the Authorization header on every signed-in route and logout: missing, malformed,
 * lowercase scheme, wrong length, bit-flipped real token, deleted/logged-out tokens. Only an
 * exact live token is accepted; everything else answers 401 signed_out as JSON and alters nothing.
 */
export default {
  id: 9,
  kind: 'server',
  name: 'random malformed and revoked Authorization headers never pass auth or mutate an account',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    try {
      const live = await newAccount(app, rng, { name: 'Initial Name' });
      const loggedOut = await newAccount(app, rng);
      await app.call('POST', '/api/auth/logout', { token: loggedOut.token });
      const deleted = await newAccount(app, rng);
      await app.call('POST', '/api/me/delete', { token: deleted.token, body: { password: deleted.password } });

      const [liveId, liveSecret] = live.token.split('.');
      const flip = (str) => {
        const idx = rng.int(0, str.length - 1);
        const alt = str[idx] === 'a' ? 'b' : 'a';
        return str.slice(0, idx) + alt + str.slice(idx + 1);
      };

      const badHeaders = [
        undefined,
        '',
        'Bearer',
        'Bearer ',
        `bearer ${live.token}`,
        `Basic ${live.token}`,
        `Bearer  ${live.token}`,
        `Bearer ${live.token} extra`,
        `Bearer ${live.token}x`,
        `Bearer ${live.token.slice(0, -1)}`,
        `Bearer ${flip(liveId)}.${liveSecret}`,
        `Bearer ${liveId}.${flip(liveSecret)}`,
        `Bearer ${liveId}.${'a'.repeat(43)}`,
        `Bearer ${loggedOut.token}`,
        `Bearer ${deleted.token}`,
        `Bearer ${'x'.repeat(250)}`,
        `Bearer ${rng.string(32)}.${rng.string(43)}`,
        `Bearer ${liveId}.${liveSecret}.extra`,
      ];

      const routes = [
        ['GET', '/api/me', undefined],
        ['PATCH', '/api/me', { name: 'Hacked' }],
        ['POST', '/api/me/password', { current: live.password, password: 'hacked-password-1' }],
        ['POST', '/api/me/recovery', { password: live.password }],
        ['POST', '/api/me/delete', { password: live.password }],
        ['GET', '/api/me/state', undefined],
        ['PUT', '/api/me/state', { state: { progress: { 'es:cafe': { listen: true } } } }],
      ];

      let calls = 0;
      for (const auth of badHeaders) {
        const headers = auth === undefined ? {} : { authorization: auth };
        for (const [method, pathname, body] of routes) {
          const res = await app.call(method, pathname, { headers, body });
          equal(res.status, 401, `${method} ${pathname} accepted header ${JSON.stringify(auth)}`);
          equal(res.json?.code, 'signed_out', `${method} ${pathname} had wrong code for ${JSON.stringify(auth)}`);
          calls += 1;
        }
        // Logout with any bad header answers 204 and leaves live session untouched.
        const out = await app.call('POST', '/api/auth/logout', { headers });
        equal(out.status, 204, `logout with ${JSON.stringify(auth)} did not answer 204`);
        calls += 1;
      }

      // Live account is completely untouched.
      const me = await app.call('GET', '/api/me', { token: live.token });
      equal(me.status, 200, 'live session broke after token fuzzing');
      equal(me.json.user.name, 'Initial Name', 'live account name changed during token fuzzing');
      const st = await app.call('GET', '/api/me/state', { token: live.token });
      equal(st.json.state, null, 'live account state changed during token fuzzing');
      check(calls > 120, 'sent expected fuzz calls');
      note(`${calls} fuzzed auth requests across ${badHeaders.length} bad headers and ${routes.length + 1} routes`);
    } finally {
      await app.close();
    }
  },
};
