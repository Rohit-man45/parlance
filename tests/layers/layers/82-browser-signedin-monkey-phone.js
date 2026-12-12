import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Signed-in phone walk (360-414 px, touch enabled): signs up on phone, uses mobile drawer to
 * jump between Review and Account, verifies phrases sync to server, and checks zero overflow.
 */
export default {
  id: 82,
  kind: 'browser',
  name: 'signed-in phone walk signs up, adds phrases, navigates via drawer, and syncs cleanly with zero overflow',
  async run({ rng, check, equal, note }) {
    const w = rng.pick([360, 390, 414]);
    const email = `u82.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w, h: 844, dpr: 2, touch: true, speaks: 'en', learns: 'es', level: 'A1' });
      await uiSignUp(c, { email, password: pw, name: 'Maya' });

      await c.go('review', 400);
      await c.click('#add-starters');
      await until(async () => (await c.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'phone starters' });
      const count = (await c.page.$$('.saved-row')).length;

      await c.click('#menu-open');
      await until(async () => c.page.$eval('#site-drawer', (el) => el.classList.contains('is-open')), { timeout: 5000, what: 'drawer open' });
      await sleep(150);
      await c.click('#drawer-account');
      await c.page.waitForSelector('#acct-sync', { visible: true, timeout: 8000 });
      await until(async () => c.exists('#acct-sync.is-saved'), { timeout: 10_000, what: 'phone sync saved' });
      equal(await c.text('#acct-phrases'), String(count), 'phone account phrase count mismatch');
      equal((await c.inspectLayout()).overflow, false, `signed-in phone ${w}px overflowed on Account`);

      c.assertClean(check);
      note(`signed-in phone ${w}x844: ${count} phrases synced cleanly via drawer`);
    });
  },
};
