import { withBrowserApp } from '../browser-kit.js';

const LOCALES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'hi', 'ja', 'hi-Latn'];
const WIDTHS = [1024, 1280, 1440, 1680, 1920];
const HEIGHTS = [768, 860, 900, 1080];
const ROUTES = ['', 'learn', 'learn/cafe', 'foundation/sounds', 'review', 'world'];

/**
 * Audits geometry and copy across all core learning routes (#/, #/learn, #/learn/cafe,
 * #/foundation/sounds, #/review, #/world) at random desktop viewports and random locales.
 */
export default {
  id: 93,
  kind: 'browser',
  name: 'desktop layout audit of core routes (Home, Learn, Practice, Foundations, Review, Explore)',
  async run({ rng, check, note }) {
    const w = rng.pick(WIDTHS);
    const h = rng.pick(HEIGHTS);
    const locale = rng.pick(LOCALES);
    const learns = locale.startsWith('es') ? 'ja' : 'es';

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w, h, speaks: locale, learns, level: 'A1', signedIn: true });

      for (const route of ROUTES) {
        await c.go(route, route === '' || route === 'world' ? 750 : 450);
        const g = await c.inspectLayout();
        check(!g.overflow, `${locale} ${w}x${h} #/${route} overflow sw=${g.sw}>vw=${g.vw}`);
        check(!g.chromeOverlap, `${locale} ${w}x${h} #/${route} chrome overlap`);
        check(g.clippedButtons.length === 0, `${locale} ${w}x${h} #/${route} clipped buttons: ${JSON.stringify(g.clippedButtons)}`);
        check(g.rawPlaceholders.length === 0, `${locale} #/${route} raw placeholders: ${g.rawPlaceholders}`);
        check(g.rawKeys.length === 0, `${locale} #/${route} raw keys: ${g.rawKeys}`);
      }

      c.assertClean(check);
      note(`audited ${ROUTES.length} core routes at ${w}x${h} in locale=${locale}`);
    });
  },
};
