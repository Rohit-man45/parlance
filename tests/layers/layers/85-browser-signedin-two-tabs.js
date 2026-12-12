import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Two real browser tabs in the SAME browser context (shared localStorage): adding phrases in
 * tab 1 appears live in tab 2 via the 'storage' event without reloading; signing out in tab 1
 * causes tab 2 to reload signed out cleanly.
 */
export default {
  id: 85,
  kind: 'browser',
  name: 'two real browser tabs sync live via storage events and reload cleanly when one tab signs out',
  async run({ rng, check, equal, note }) {
    const email = `u85.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ app, openContext }) => {
      const c1 = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      await uiSignUp(c1, { email, password: pw, name: 'Eva' });
      await c1.go('account', 400);
      await until(async () => c1.exists('#acct-sync.is-saved'), { timeout: 8000, what: 'tab1 initial sync' });

      // Open tab 2 in the SAME context on #/review.
      const p2 = await c1.newTab();
      await p2.goto(`${app.url}/#/review`, { waitUntil: 'domcontentloaded' });
      await p2.waitForSelector('.page-review', { visible: true, timeout: 10_000 });
      equal((await p2.$$('.saved-row')).length, 0, 'tab 2 did not start empty');

      // Tab 1 adds starter phrases -> tab 2 updates LIVE via storage event!
      await c1.page.bringToFront();
      await c1.go('review', 400);
      await c1.click('#add-starters');
      await until(async () => (await p2.$$('.saved-row')).length >= 4, { timeout: 6000, every: 100, what: 'tab 2 live storage update' });
      const liveCount = (await p2.$$('.saved-row')).length;

      // Tab 1 syncs and signs out -> tab 2 reloads and becomes signed out.
      await c1.go('account', 450);
      await until(async () => (await c1.text('#acct-phrases')) === String(liveCount) && (await c1.exists('#acct-sync.is-saved')), { timeout: 10_000, every: 100, what: 'tab 1 synced before sign-out' });
      const reloadWait = p2.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 10_000 }).catch(() => {});
      await c1.click('#acct-out');
      await c1.page.waitForSelector('#auth-form', { visible: true, timeout: 8000 });
      await reloadWait;
      await p2.bringToFront();
      await p2.waitForSelector('.app', { timeout: 8000 });
      await until(
        async () => {
          try {
            return await p2.evaluate(() => document.querySelector('#nav-account .chrome-avatar') === null);
          } catch {
            return false;
          }
        },
        { timeout: 10_000, every: 200, what: 'tab 2 reloaded signed out' },
      );

      await p2.close();
      c1.assertClean(check);
      note(`tab 2 received ${liveCount} phrases live and reloaded signed out on tab 1 sign-out`);
    });
  },
};
