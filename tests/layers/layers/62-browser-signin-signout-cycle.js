import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Full sign-up -> save starter phrases -> sync -> sign-out (verify local deck cleared) -> sign
 * back in (verify deck restored from server) cycle in a real browser.
 */
export default {
  id: 62,
  kind: 'browser',
  name: 'browser sign-out clears local phrases while keeping them in the account for the next sign-in',
  async run({ rng, check, equal, note }) {
    const email = `u62.${rng.word()}@example.com`;
    const password = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      await uiSignUp(c, { email, password, name: 'Bea' });

      // Add starter phrases on Review page.
      await c.go('review', 450);
      await c.click('#add-starters');
      await until(async () => (await c.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'starter phrases added' });
      const savedCount = (await c.page.$$('.saved-row')).length;

      // Visit Account page and wait until saved to server, then sign out.
      await c.go('account', 450);
      await until(async () => (await c.exists('#acct-sync.is-saved')), { timeout: 10_000, what: 'sync saved indicator' });
      equal(await c.text('#acct-phrases'), String(savedCount), 'account phrase stat mismatch before sign-out');

      await c.click('#acct-out');
      await c.page.waitForSelector('#auth-form', { visible: true, timeout: 10_000 });

      // Signed out: local phrases are wiped AND #/review hits the login gate.
      const localCards = await c.page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('parlance:v2') || '{}').cards || {}).length);
      equal(localCards, 0, 'phrases stayed in localStorage after sign-out');
      await c.go('review', 400);
      check(await c.exists('#auth-form'), 'signed-out #/review was not gated behind login');
      check(await c.exists('#auth-gate'), 'gate message missing on blocked #/review');

      // Sign back in right from the gated #/review page: lands straight on Review with phrases restored.
      await c.fill('#auth-email', email);
      await c.fill('#auth-password', password);
      await c.click('#auth-submit');
      await until(async () => !(await c.exists('#auth-form')), { timeout: 10_000, what: 'sign-in redirect' });
      await until(async () => (await c.page.$$('.saved-row')).length === savedCount, { timeout: 8000, what: 'phrases restored' });
      await sleep(200);
      c.assertClean(check);
      note(`${savedCount} phrases synced, cleared & gated on sign-out, and restored on sign-in`);
    });
  },
};
