import { uiSignUp, withBrowserApp } from '../browser-kit.js';

const LOCALES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'hi', 'ja', 'hi-Latn'];

/**
 * Under `prefers-reduced-motion: reduce`, every major route renders visibly (no hero, card, or
 * heading stuck at opacity 0) with zero CSP violations, page errors, or console errors.
 */
export default {
  id: 95,
  kind: 'browser',
  name: 'prefers-reduced-motion renders every route visibly with zero CSP or console errors',
  async run({ rng, check, note }) {
    const locale = rng.pick(LOCALES);
    const learns = locale.startsWith('es') ? 'fr' : 'es';
    const email = `u95.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 860, reduced: true, speaks: locale, learns, level: 'A1' });

      const visibleHeading = async (selector) =>
        c.page.evaluate((sel) => {
          const el = document.querySelector(sel);
          if (!el) return false;
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return parseFloat(style.opacity) > 0.5 && rect.width > 0 && rect.height > 0;
        }, selector);

      await c.go('', 750);
      check(await visibleHeading('h1, .hero-title'), 'home heading stuck invisible under reduced motion');
      for (const [route, sel] of [
        ['login', '.auth-card'],
        ['privacy', '.page-privacy h1'],
      ]) {
        await c.go(route, 400);
        check(await visibleHeading(sel), `#/${route} (${sel}) stuck invisible under reduced motion`);
      }

      await uiSignUp(c, { email, password: pw });
      for (const [route, sel] of [
        ['learn', '.page-learn h1'],
        ['review', '.page-review h1'],
        ['world', '.world-stage, .world-panel, canvas'],
        ['account', '.page-account h1'],
      ]) {
        await c.go(route, route === 'world' ? 750 : 450);
        check(await visibleHeading(sel), `#/${route} (${sel}) stuck invisible under reduced motion`);
      }

      c.assertClean(check);
      note(`locale=${locale}, prefers-reduced-motion=reduce verified across 7 routes with 0 CSP/console errors`);
    });
  },
};
