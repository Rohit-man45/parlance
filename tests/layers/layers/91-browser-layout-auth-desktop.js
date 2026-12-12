import { withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

const LOCALES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'hi', 'ja', 'hi-Latn'];
const WIDTHS = [1024, 1280, 1440, 1680, 1920];
const HEIGHTS = [768, 860, 900, 1080];

/**
 * Audits geometry and copy of every account-related screen (#/login, #/signup, #/reset,
 * #/privacy, recovery code, and #/account) across random desktop viewports and random locales.
 */
export default {
  id: 91,
  kind: 'browser',
  name: 'desktop layout audit of all auth, recovery, account, and privacy views across random locales',
  async run({ rng, check, note }) {
    const picks = [
      { w: rng.pick(WIDTHS), h: rng.pick(HEIGHTS), locale: rng.pick(LOCALES) },
      { w: rng.pick(WIDTHS), h: rng.pick(HEIGHTS), locale: rng.pick(LOCALES) },
    ];

    await withBrowserApp({}, async ({ openContext }) => {
      for (let i = 0; i < picks.length; i += 1) {
        const { w, h, locale } = picks[i];
        const learns = locale.startsWith('es') ? 'fr' : 'es';
        const c = await openContext({ w, h, speaks: locale, learns, level: 'A1' });

        for (const route of ['login', 'signup', 'reset', 'privacy']) {
          await c.go(route, 400);
          const g = await c.inspectLayout();
          check(!g.overflow, `${locale} ${w}x${h} #/${route} overflow sw=${g.sw}>vw=${g.vw}`);
          check(!g.chromeOverlap, `${locale} ${w}x${h} #/${route} chrome overlap`);
          check(g.clippedButtons.length === 0, `${locale} ${w}x${h} #/${route} clipped buttons: ${JSON.stringify(g.clippedButtons)}`);
          check(g.rawPlaceholders.length === 0, `${locale} #/${route} raw placeholders: ${g.rawPlaceholders}`);
          check(g.rawKeys.length === 0, `${locale} #/${route} raw keys: ${g.rawKeys}`);
        }

        // Sign up to inspect the recovery code view and the signed-in Account view.
        await c.go('signup', 350);
        await c.fill('#auth-email', `d91.${i}.${rng.word()}@example.com`);
        await c.fill('#auth-password', `pw-${rng.string(12)}`);
        await c.fill('#auth-name', 'Alex');
        await c.click('#auth-submit');
        await c.page.waitForSelector('#code-value', { visible: true, timeout: 10_000 });

        const codeG = await c.inspectLayout();
        check(!codeG.overflow, `${locale} ${w}x${h} code view overflow`);
        check(codeG.rawPlaceholders.length === 0 && codeG.rawKeys.length === 0, `${locale} code view raw text`);
        const fitsBox = await c.page.evaluate(() => {
          const box = document.querySelector('.code-box')?.getBoundingClientRect();
          const val = document.querySelector('#code-value')?.getBoundingClientRect();
          return Boolean(box && val && val.left >= box.left - 2 && val.right <= box.right + 2 && box.right <= window.innerWidth + 2);
        });
        check(fitsBox, `${locale} ${w}x${h} recovery code overflowed .code-box`);

        await c.click('#code-check');
        await c.click('#code-done');
        await until(async () => !(await c.exists('#code-value')), { timeout: 8000, what: 'done code' });

        await c.go('account', 450);
        const acctG = await c.inspectLayout();
        check(!acctG.overflow, `${locale} ${w}x${h} #/account overflow sw=${acctG.sw}>vw=${acctG.vw}`);
        check(!acctG.chromeOverlap, `${locale} ${w}x${h} #/account chrome overlap`);
        check(acctG.clippedButtons.length === 0, `${locale} ${w}x${h} #/account clipped buttons: ${JSON.stringify(acctG.clippedButtons)}`);
        check(acctG.rawPlaceholders.length === 0 && acctG.rawKeys.length === 0, `${locale} #/account raw text`);

        c.assertClean(check);
      }

      note(`audited 6 auth/account screens x ${picks.map((p) => `${p.locale}@${p.w}x${p.h}`).join(', ')}`);
    });
  },
};
