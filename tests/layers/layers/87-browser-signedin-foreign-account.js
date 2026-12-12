import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * When account A's session expires on a shared browser (leaving A's local data tagged with A's
 * owner id) and account B later signs in on that same browser, A's phrases are wiped first and
 * never leak into B's account or Review page.
 */
export default {
  id: 87,
  kind: 'browser',
  name: 'expired session data from account A never leaks into account B on the same browser',
  async run({ rng, check, equal, note }) {
    const emailA = `a87.${rng.word()}@example.com`;
    const pwA = `pwA-${rng.string(12)}`;
    const pwA2 = `pwA2-${rng.string(12)}`;
    const emailB = `b87.${rng.word()}@example.com`;
    const pwB = `pwB-${rng.string(12)}`;

    await withBrowserApp({}, async ({ app, openContext }) => {
      // Pre-create account B cleanly with zero phrases.
      const bReg = await app.call('POST', '/api/auth/signup', { body: { email: emailB, password: pwB, name: 'Bea' } });
      equal(bReg.status, 201, 'register B');
      const tokenB = bReg.json.token;

      const c = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      await uiSignUp(c, { email: emailA, password: pwA, name: 'Ana' });

      // Account A adds starter phrases and syncs them.
      await c.go('review', 400);
      await c.click('#add-starters');
      await until(async () => (await c.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'A starters' });
      await c.go('account', 450);
      await until(async () => Number(await c.text('#acct-phrases')) >= 4 && (await c.exists('#acct-sync.is-saved')), { timeout: 10_000, what: 'A synced' });

      // Revoke A's browser session from another device by changing A's password via the API.
      const aOther = await app.call('POST', '/api/auth/login', { body: { email: emailA, password: pwA } });
      equal(aOther.status, 200, 'second session for A');
      const pwChange = await app.call('POST', '/api/me/password', { token: aOther.json.token, body: { current: pwA, password: pwA2 } });
      equal(pwChange.status, 204, 'revoke A browser session');

      // Browser revisits Account -> 401 expires A's session while leaving A's cards locally under owner=A.
      await c.go('review', 150);
      await c.go('account', 450);
      await until(async () => c.exists('#auth-form'), { timeout: 10_000, what: 'A session expired to login' });
      const leftover = await c.page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('parlance:v2') || '{}').cards || {}).length);
      check(leftover >= 4, `expected A's ${leftover} local phrases to remain until another account signs in`);

      // Now Account B signs in on the exact same browser context.
      await c.fill('#auth-email', emailB);
      await c.fill('#auth-password', pwB);
      await c.click('#auth-submit');
      await until(async () => !(await c.exists('#auth-form')), { timeout: 10_000, what: 'B signed in' });

      await c.go('account', 450);
      await until(async () => c.exists('#acct-sync.is-saved'), { timeout: 10_000, what: 'B synced' });
      equal(await c.text('#acct-phrases'), '0', 'A phrases leaked into B Account page');

      await c.go('review', 400);
      equal((await c.page.$$('.saved-row')).length, 0, 'A phrases leaked into B Review page');

      const serverB = await app.call('GET', '/api/me/state', { token: tokenB });
      equal(Object.keys(serverB.json?.state?.cards || {}).length, 0, 'A phrases leaked into B server state');

      c.assertClean(check, { allowNetworkNoise: true });
      note(`${leftover} expired-session phrases from A were isolated and wiped before B signed in`);
    });
  },
};
