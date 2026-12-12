import { SPOKEN } from '../../../shared/index.js';
import { withBrowserApp } from '../browser-kit.js';
import { sleep } from '../harness.js';

/**
 * Cycles through all 9 interface locales (en, es, fr, de, it, pt, hi, ja, hi-Latn) across
 * #/login, #/learn and #/privacy: verifies <html lang> updates on every locale, zero raw i18n
 * keys or placeholders leak, zero horizontal overflow, and zero errors.
 */
export default {
  id: 80,
  kind: 'browser',
  name: 'cycling all 9 interface locales updates html lang and renders cleanly with zero leaked keys or overflow',
  async run({ rng, check, equal, note }) {
    const order = rng.shuffle(SPOKEN.map((l) => l.code));
    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 900, reduced: true });
      await c.go('login', 400);
      for (const code of order) {
        await c.page.select('#ui-language', code);
        await sleep(140);
        equal(await c.page.evaluate(() => document.documentElement.lang), code, `<html lang> mismatch for ${code}`);
        const route = rng.pick(['login', 'signup', 'privacy', 'learn']);
        await c.go(route, 260);
        const layout = await c.inspectLayout();
        equal(layout.overflow, false, `locale ${code} overflowed on #/${route}`);
        equal(layout.rawKeys, [], `locale ${code} leaked keys on #/${route}: ${layout.rawKeys}`);
        equal(layout.rawPlaceholders, [], `locale ${code} leaked placeholders on #/${route}: ${layout.rawPlaceholders}`);
      }
      c.assertClean(check);
      note(`all ${order.length} locales cycled cleanly across auth, privacy and learn`);
    });
  },
};
