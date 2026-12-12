import { SPOKEN } from '../../../shared/index.js';
import { withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Privacy page (#/privacy) in random locales and ACCOUNTS=off mode in the browser: privacy page
 * renders all 5 cards cleanly with zero leaked keys/placeholders and working navigation; with
 * ACCOUNTS=off, top bar and drawer hide the account entry, #/login shows the disabled banner,
 * and guest learning still works.
 */
export default {
  id: 69,
  kind: 'browser',
  name: 'privacy page renders cleanly in random locales, and ACCOUNTS=off hides sign-in chrome cleanly',
  async run({ rng, check, equal, note }) {
    const speaks = rng.pick(SPOKEN.map((l) => l.code));
    const learns = speaks.split('-')[0] === 'es' ? 'fr' : 'es';

    // 1) Privacy page with accounts enabled.
    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 860, speaks, learns });
      await c.go('privacy', 450);
      equal((await c.page.$$('.priv-grid .acct-card')).length, 5, 'privacy page missing sections');
      const layout = await c.inspectLayout();
      equal(layout.overflow, false, 'privacy page overflowed horizontally');
      equal(layout.rawKeys, [], `privacy page raw keys: ${layout.rawKeys}`);
      equal(layout.rawPlaceholders, [], `privacy page raw placeholders: ${layout.rawPlaceholders}`);
      await c.click('#priv-account');
      await c.page.waitForSelector('#auth-form', { visible: true, timeout: 6000 });
      c.assertClean(check);
    });

    // 2) Server with ACCOUNTS=off.
    await withBrowserApp({ accounts: false }, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es' });
      await c.go('learn', 600);
      await until(async () => !(await c.exists('#nav-account')), { timeout: 6000, what: '#nav-account hidden' });
      equal(await c.exists('#drawer-account'), false, '#drawer-account shown when accounts are off');
      await c.go('login', 500);
      await c.page.waitForSelector('.auth-banner', { visible: true, timeout: 6000 });
      equal(await c.exists('#auth-form'), false, 'auth form rendered when accounts are off');
      // Back-to-Learn link still works when ACCOUNTS=off.
      await c.click('#auth-home');
      await c.page.waitForSelector('.scene-grid', { visible: true, timeout: 6000 });
      c.assertClean(check);
    });
    note(`locale=${speaks} privacy page + ACCOUNTS=off UI hiding verified`);
  },
};
