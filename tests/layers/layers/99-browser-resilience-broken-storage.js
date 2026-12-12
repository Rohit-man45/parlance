import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * When both localStorage and sessionStorage throw QuotaExceededError (strict private mode or
 * sandboxed iframe), the app still boots, signs up, displays and confirms the recovery code via
 * in-memory fallback, adds starter phrases, and syncs them to the server with zero page errors.
 */
export default {
  id: 99,
  kind: 'browser',
  name: 'app boots, signs up, confirms recovery code, and syncs cleanly when Web Storage throws',
  async run({ rng, check, equal, note }) {
    const email = `u99.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ app, openContext }) => {
      const c = await openContext({
        w: 1280,
        h: 860,
        preseed: false,
        beforeLoad: () => {
          const fail = () => {
            throw new DOMException('Storage disabled', 'QuotaExceededError');
          };
          Storage.prototype.getItem = fail;
          Storage.prototype.setItem = fail;
          Storage.prototype.removeItem = fail;
        },
      });

      // Home and login load cleanly without throwing.
      await c.go('', 600);
      await c.go('login', 400);
      check(await c.exists('#auth-form'), 'login form failed to render with broken Web Storage');

      // Full sign-up + recovery code confirmation + adding phrases + syncing to Account.
      const code = await uiSignUp(c, { email, password: pw, name: 'NoStorage' });
      check(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/.test(code), `bad recovery code under broken storage: ${code}`);

      // Navigate via SPA hash (in-memory session persists within the page visit).
      await c.page.evaluate(() => {
        window.location.hash = '#/review';
      });
      await c.page.waitForSelector('#add-starters', { visible: true, timeout: 6000 });
      await c.click('#add-starters');
      await until(async () => (await c.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'starters under broken storage' });

      await c.page.evaluate(() => {
        window.location.hash = '#/account';
      });
      await c.page.waitForSelector('#acct-sync', { visible: true, timeout: 6000 });

      const login = await app.call('POST', '/api/auth/login', { body: { email, password: pw } });
      await until(
        async () => {
          const saved = await app.call('GET', '/api/me/state', { token: login.json.token });
          return Object.keys(saved.json?.state?.cards || {}).length === 4;
        },
        { timeout: 12_000, every: 150, what: 'server received 4 phrases under broken storage' },
      );
      await until(async () => c.exists('#acct-sync.is-saved') && Number(await c.text('#acct-phrases')) >= 4, { timeout: 8000, what: 'account shows saved' });
      equal(await c.text('#acct-phrases'), '4', 'Account phrase count mismatch under broken storage');

      c.assertClean(check);
      note('Web Storage throwing QuotaExceededError: boot, sign-up, code, review, and server sync all succeeded with 0 errors');
    });
  },
};
