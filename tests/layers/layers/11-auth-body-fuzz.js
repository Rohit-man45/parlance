import { tidyName } from '../../../server/accounts.js';
import { newAccount, startApp } from '../server-kit.js';

/**
 * Random JSON values (including __proto__/constructor keys, nested structures, wrong types,
 * enormous strings) sent to every auth and account mutation route: answers are always JSON with
 * an error string (or valid success when the random object happens to fit), never 5xx, never
 * corrupting Object.prototype or the real account.
 */
export default {
  id: 11,
  kind: 'server',
  name: 'random JSON bodies on auth and account routes never 5xx, never pollute prototypes, and keep the account intact',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    try {
      const acct = await newAccount(app, rng, { name: 'Safe Name' });
      let expectedName = acct.user.name;

      const routes = [
        ['POST', '/api/auth/signup', false],
        ['POST', '/api/auth/login', false],
        ['POST', '/api/auth/reset', false],
        ['PATCH', '/api/me', true],
        ['POST', '/api/me/password', true],
        ['POST', '/api/me/recovery', true],
        ['POST', '/api/me/delete', true],
      ];

      let sent = 0;
      for (let i = 0; i < 160; i += 1) {
        const [method, pathname, needsAuth] = rng.pick(routes);
        // Either completely random JSON or an object with some real field names + random values.
        const body = rng.bool(0.5)
          ? rng.json(3)
          : {
              email: rng.json(1),
              password: rng.json(1),
              current: rng.json(1),
              code: rng.json(1),
              name: rng.json(1),
            };
        const res = await app.call(method, pathname, { token: needsAuth ? acct.token : undefined, body });
        check(res.status < 500, `${method} ${pathname} returned ${res.status} for ${JSON.stringify(body).slice(0, 120)}`);
        if (res.status >= 400) {
          check(res.json && typeof res.json.error === 'string' && res.json.error.length > 0, `${method} ${pathname} ${res.status} did not return JSON error`);
        }
        if (pathname === '/api/me' && method === 'PATCH' && res.status === 200) {
          expectedName = tidyName(body?.name ?? '');
          equal(res.json.user.name, expectedName, 'successful random rename did not match tidyName');
        }
        sent += 1;
      }

      // Object.prototype was not polluted.
      equal(Object.keys(Object.prototype), [], 'Object.prototype gained enumerable keys');
      // Real account is still alive with the same password and expected name.
      const me = await app.call('GET', '/api/me', { token: acct.token });
      equal(me.status, 200, 'real account broke after auth body fuzz');
      equal(me.json.user.name, expectedName, 'real account name drifted');
      equal((await app.call('POST', '/api/auth/login', { body: { email: acct.email, password: acct.password } })).status, 200, 'real account password broke');
      note(`${sent} random JSON bodies sent across 7 routes; zero 5xx, account intact`);
    } finally {
      await app.close();
    }
  },
};
