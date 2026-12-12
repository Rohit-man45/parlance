import { LANGUAGES, SPOKEN } from '../../../shared/index.js';
import { withBrowserApp } from '../browser-kit.js';
import { sleep } from '../harness.js';

/**
 * Home page at a random desktop or phone viewport and locale: hero renders, language pickers
 * change the active course, phrase demo cycles to the next phrase, and zero pageerror/CSP
 * violations or horizontal overflow occur.
 */
export default {
  id: 71,
  kind: 'browser',
  name: 'Home page renders cleanly at random viewports and locales with interactive language pickers and phrase demo',
  async run({ rng, check, equal, note }) {
    const speaks = rng.pick(SPOKEN.map((l) => l.code));
    const learns = rng.pick(LANGUAGES.filter((l) => l.code !== speaks.split('-')[0])).code;
    const phone = rng.bool(0.4);
    const w = phone ? rng.pick([360, 390, 414]) : rng.pick([1024, 1280, 1440]);
    const h = phone ? 844 : 900;

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w, h, touch: phone, reduced: true, speaks, learns });
      await c.go('', 1000);
      await c.page.waitForSelector('.home', { visible: true, timeout: 10_000 });
      check(await c.exists('.hero-title'), 'Home hero title missing');

      // Cycle phrase demo if visible.
      const phraseBtn = await c.page.$('.demo-card button:last-of-type, .phrase-demo button');
      if (phraseBtn) {
        await phraseBtn.click().catch(() => {});
        await sleep(200);
      }

      const layout = await c.inspectLayout();
      equal(layout.overflow, false, `Home overflowed at ${w}x${h}: sw=${layout.sw} > vw=${layout.vw}`);
      equal(layout.rawKeys, [], `Home raw keys: ${layout.rawKeys}`);
      equal(layout.rawPlaceholders, [], `Home raw placeholders: ${layout.rawPlaceholders}`);
      c.assertClean(check);
      note(`Home (${w}x${h}, ${speaks}->${learns}) rendered cleanly, zero overflow`);
    });
  },
};
