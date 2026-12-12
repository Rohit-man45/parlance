import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Mid-session token revocation: when another device changes the password while this browser is
 * signed in, the next sync receives 401 -> UI shows .has-notice on #nav-account and .auth-note.is-warn
 * on #/login WITHOUT wiping local phrases. Signing back in with the new password merges the
 * offline/post-revocation phrase cleanly into the account.
 */
export default {
  id: 98,
  kind: 'browser',
  name: 'revoked session surfaces expiry warning without losing local phrases and merges on re-sign-in',
  async run({ rng, check, equal, note }) {
    const email = `u98.${rng.word()}@example.com`;
    const pw1 = `pw1-${rng.string(12)}`;
    const pw2 = `pw2-${rng.string(12)}`;

    await withBrowserApp({}, async ({ app, openContext }) => {
      const c = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      await uiSignUp(c, { email, password: pw1 });

      // Sync 4 starter phrases first.
      await c.go('review', 400);
      await c.click('#add-starters');
      await until(async () => (await c.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'starters' });
      await c.go('account', 450);
      await until(async () => c.exists('#acct-sync.is-saved') && Number(await c.text('#acct-phrases')) >= 4, { timeout: 10_000, what: 'synced 4' });

      // Another device logs in and changes the password, invalidating the browser's session token.
      const other = await app.call('POST', '/api/auth/login', { body: { email, password: pw1 } });
      equal(other.status, 200, 'other login');
      const changed = await app.call('POST', '/api/me/password', { token: other.json.token, body: { current: pw1, password: pw2 } });
      equal(changed.status, 204, 'password changed elsewhere');

      // Browser saves one more phrase from #/learn/cafe -> debounced PUT receives 401 -> expire().
      await c.go('learn/cafe', 500);
      await c.click('.dline-actions button:nth-child(3)');
      await until(async () => c.exists('#nav-account.has-notice'), { timeout: 12_000, every: 100, what: 'nav expired badge' });

      // LocalStorage must still hold all 5 phrases!
      const localCount = await c.page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('parlance:v2') || '{}').cards || {}).length);
      equal(localCount, 5, 'local phrases were lost on session expiry');

      // Opening #/login shows the expiry warning banner.
      await c.click('#nav-account');
      await c.page.waitForSelector('.auth-note.is-warn', { visible: true, timeout: 6000 });

      // Re-signing in with pw2 merges the 5th phrase into the account.
      await c.fill('#auth-email', email);
      await c.fill('#auth-password', pw2);
      await c.click('#auth-submit');
      await until(async () => !(await c.exists('#auth-form')), { timeout: 10_000, what: 're-signed in' });

      await c.go('account', 450);
      await until(async () => c.exists('#acct-sync.is-saved') && (await c.text('#acct-phrases')) === '5', { timeout: 10_000, what: 'merged 5th phrase' });

      c.assertClean(check, { allowNetworkNoise: true });
      note('revoked session showed .has-notice + .auth-note.is-warn, kept all 5 local phrases, and synced them after re-login');
    });
  },
};
