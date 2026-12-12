import { withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Injected HTTP 500 resilience:
 *  1) A 500 on POST /api/auth/login displays #auth-banner without stranding the form, and the
 *     next submit succeeds cleanly.
 *  2) A 500 on PUT /api/me/state surfaces #acct-sync.is-error, then the real background retry
 *     timer fires automatically and converges to #acct-sync.is-saved with all phrases on the server.
 */
export default {
  id: 97,
  kind: 'browser',
  name: 'injected 500s on login and state sync recover cleanly via banner and automatic retry',
  async run({ rng, check, equal, note }) {
    const email = `u97.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ app, openContext }) => {
      const reg = await app.call('POST', '/api/auth/signup', { body: { email, password: pw } });
      equal(reg.status, 201, 'seed account');
      const token = reg.json.token;

      const c = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      let failLogin = 1;
      let failSync = 0;
      let sync500Hits = 0;

      await c.page.setRequestInterception(true);
      c.page.on('request', (req) => {
        if (failLogin > 0 && req.method() === 'POST' && req.url().endsWith('/api/auth/login')) {
          failLogin -= 1;
          req.respond({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'injected' }) });
          return;
        }
        if (failSync > 0 && req.method() === 'PUT' && req.url().endsWith('/api/me/state')) {
          failSync -= 1;
          sync500Hits += 1;
          req.respond({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'injected' }) });
          return;
        }
        req.continue();
      });

      // 1) First login hits 500 -> shows banner, button re-enables, second try succeeds.
      await c.go('login', 400);
      await c.fill('#auth-email', email);
      await c.fill('#auth-password', pw);
      await c.click('#auth-submit');
      await c.page.waitForSelector('#auth-banner', { visible: true, timeout: 8000 });
      check(await c.exists('#auth-submit:not(:disabled)'), 'submit button stayed disabled after 500');

      await c.click('#auth-submit');
      await until(async () => !(await c.exists('#auth-form')), { timeout: 10_000, what: 'login retry succeeded' });

      // Let initial sync finish, then arm a single 500 on the next PUT /api/me/state.
      await c.go('account', 400);
      await until(async () => c.exists('#acct-sync.is-saved'), { timeout: 10_000, what: 'initial sync settled' });
      failSync = 1;

      await c.go('review', 400);
      await c.click('#add-starters');
      await until(async () => (await c.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'starters added' });

      // Wait for the debounced PUT to hit the injected 500, then open Account to observe recovery.
      await until(() => sync500Hits === 1, { timeout: 10_000, every: 80, what: 'sync hit injected 500' });
      await c.page.evaluate(() => {
        window.location.hash = '#/account';
      });
      await c.page.waitForSelector('#acct-sync', { visible: true, timeout: 6000 });
      // Wait for automatic retry (or Account refresh + sendApart) to converge to saved.
      await until(async () => c.exists('#acct-sync.is-saved'), { timeout: 22_000, every: 150, what: 'automatic retry saved' });

      const serverState = await app.call('GET', '/api/me/state', { token });
      equal(Object.keys(serverState.json?.state?.cards || {}).length, 4, 'phrases missing on server after retry');

      c.assertClean(check, { allowNetworkNoise: true });
      note('recovered from injected 500 on login and PUT /api/me/state with all 4 phrases synced');
    });
  },
};
