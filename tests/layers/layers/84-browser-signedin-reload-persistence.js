import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Reload persistence for a signed-in user across multiple routes: adding phrases, reloading
 * mid-session on #/review, #/account, and #/learn resumes the session via resume(), preserves
 * user identity in the top bar, and keeps synced counts intact.
 */
export default {
  id: 84,
  kind: 'browser',
  name: 'signed-in session resumes cleanly across hard page reloads on Review, Account and Learn',
  async run({ rng, check, equal, note }) {
    const email = `u84.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      await uiSignUp(c, { email, password: pw, name: 'Diego' });

      await c.go('review', 400);
      await c.click('#add-starters');
      await until(async () => (await c.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'starters' });
      const count = (await c.page.$$('.saved-row')).length;

      for (const route of ['review', 'account', 'learn']) {
        await c.go(route, 350);
        await c.page.reload({ waitUntil: 'domcontentloaded' });
        await c.page.waitForSelector('.app', { timeout: 10_000 });
        await until(async () => (await c.text('#nav-account .chrome-avatar')) === 'D', { timeout: 8000, what: `avatar after reload on ${route}` });
      }
      await c.go('account', 450);
      await until(async () => c.exists('#acct-sync.is-saved'), { timeout: 10_000, what: 'synced after reloads' });
      equal(await c.text('#acct-phrases'), String(count), 'phrase count drifted across reloads');
      c.assertClean(check);
      note(`reloaded on review, account, learn; session resumed with ${count} phrases`);
    });
  },
};
