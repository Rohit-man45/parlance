import { withBrowserApp } from '../browser-kit.js';

const LOCALES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'hi', 'ja', 'hi-Latn'];
const PHONES = [
  [320, 568],
  [360, 740],
  [390, 844],
  [414, 896],
];
const ROUTES = ['', 'learn', 'learn/cafe', 'foundation/sounds', 'review', 'world'];

/**
 * Audits geometry, touch input sizing (>=16 px), and translated copy across all core learning
 * routes at narrow phone viewports (320-414 px) in random locales.
 */
export default {
  id: 94,
  kind: 'browser',
  name: 'phone layout audit (320-414px) of core routes across random locales',
  async run({ rng, check, note }) {
    const [w, h] = rng.pick(PHONES);
    const locale = rng.pick(LOCALES);
    const learns = locale.startsWith('es') ? 'ja' : 'es';

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w, h, dpr: 2, touch: true, speaks: locale, learns, level: 'A1', signedIn: true });

      for (const route of ROUTES) {
        await c.go(route, route === '' || route === 'world' ? 750 : 450);
        const g = await c.inspectLayout();
        check(!g.overflow, `${locale} ${w}x${h} #/${route} overflow sw=${g.sw}>vw=${g.vw}`);
        check(!g.chromeOverlap, `${locale} ${w}x${h} #/${route} chrome overlap`);
        check(g.clippedButtons.length === 0, `${locale} ${w}x${h} #/${route} clipped buttons: ${JSON.stringify(g.clippedButtons)}`);
        check(g.rawPlaceholders.length === 0, `${locale} #/${route} raw placeholders: ${g.rawPlaceholders}`);
        check(g.rawKeys.length === 0, `${locale} #/${route} raw keys: ${g.rawKeys}`);
        for (const inp of g.inputs) {
          check(inp.fontSize >= 16, `${locale} ${w}x${h} #/${route} input #${inp.id} fontSize=${inp.fontSize}<16`);
        }
      }

      c.assertClean(check);
      note(`audited ${ROUTES.length} core phone routes at ${w}x${h} in locale=${locale}`);
    });
  },
};
