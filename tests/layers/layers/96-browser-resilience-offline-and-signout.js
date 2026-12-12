import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Offline sign-out protection in the real browser: going offline after making unsaved edits
 * causes Account sign-out to refuse and display the warning with "Sign out anyway" and "Cancel".
 * Staying signed in, reconnecting, syncing to saved, and then signing out succeeds cleanly and
 * preserves all phrases in the account.
 */
export default {
  id: 96,
  kind: 'browser',
  name: 'offline sign-out refuses unsaved loss, recovers on reconnect, and then signs out cleanly',
  async run({ rng, check, equal, note }) {
    const email = `u96.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ app, openContext }) => {
      const c = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      await uiSignUp(c, { email, password: pw });
      await c.go('account', 450);
      await until(async () => c.exists('#acct-sync.is-saved'), { timeout: 10_000, what: 'initial sync saved' });

      // Go offline via CDP and navigate client-side via SPA hash (no document reload).
      await c.page.setOfflineMode(true);
      await c.page.evaluate(() => {
        window.location.hash = '#/review';
      });
      await c.page.waitForSelector('#add-starters', { visible: true, timeout: 6000 });
      await c.click('#add-starters');
      await until(async () => (await c.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'offline starters added' });

      // Open Account while still offline and click Sign out -> must refuse and show the warning pair.
      await c.page.evaluate(() => {
        window.location.hash = '#/account';
      });
      await c.page.waitForSelector('#acct-out', { visible: true, timeout: 6000 });
      await c.click('#acct-out');
      await c.page.waitForSelector('#acct-out-anyway', { visible: true, timeout: 10_000 });
      check(await c.exists('#acct-out-stay'), 'Cancel button missing on unsaved sign-out warning');
      check(await c.exists('#acct-sync.is-offline'), 'sync pill did not reflect offline status');

      // Choose to stay signed in, then restore connectivity and let sync finish.
      await c.click('#acct-out-stay');
      await c.page.waitForSelector('#acct-out', { visible: true, timeout: 5000 });
      await c.page.setOfflineMode(false);
      await c.page.evaluate(() => window.dispatchEvent(new Event('online')));
      await until(async () => c.exists('#acct-sync.is-saved'), { timeout: 12_000, what: 'synced after reconnect' });
      await sleep(100);

      // Now sign out cleanly without losing anything.
      await c.click('#acct-out');
      await until(async () => c.exists('#auth-form'), { timeout: 10_000, what: 'clean sign-out' });

      // Verify the server account received all 4 phrases before sign-out completed.
      const login = await app.call('POST', '/api/auth/login', { body: { email, password: pw } });
      const saved = await app.call('GET', '/api/me/state', { token: login.json.token });
      equal(Object.keys(saved.json?.state?.cards || {}).length, 4, 'phrases did not reach server before sign-out');

      c.assertClean(check, { allowNetworkNoise: true });
      note('offline sign-out guarded unsaved phrases, recovered on reconnect, synced 4 phrases, then signed out cleanly');
    });
  },
};
