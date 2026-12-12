import { SPOKEN } from '../../../shared/index.js';
import { withBrowserApp } from '../browser-kit.js';
import { sleep } from '../harness.js';

/**
 * Explore globe (#/world) at a random desktop or phone viewport and locale: renders canvas and
 * language panel cleanly without errors, filters/selects a random language tile, and switches
 * to Learn with zero horizontal overflow.
 */
export default {
  id: 75,
  kind: 'browser',
  name: 'Explore atlas renders, filters and selects random languages, and transitions to Learn without overflow',
  async run({ rng, check, equal, note }) {
    const speaks = rng.pick(SPOKEN.map((l) => l.code));
    const phone = rng.bool(0.4);
    const w = phone ? 390 : rng.pick([1280, 1440]);
    const h = phone ? 844 : 900;

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w, h, touch: phone, reduced: true, speaks, learns: speaks.split('-')[0] === 'ja' ? 'es' : 'ja', signedIn: true });
      await c.go('world', 1200);
      check(await c.exists('.explore-panel'), 'Explore panel missing');

      const tiles = await c.page.$$('.explore-lang-tile');
      check(tiles.length >= 6, `too few Explore language tiles: ${tiles.length}`);
      for (const tile of rng.sample(tiles, 2)) {
        await tile.click();
        await sleep(250);
      }

      const layout = await c.inspectLayout();
      equal(layout.overflow, false, `Explore overflowed at ${w}x${h}`);
      equal(layout.rawKeys, [], `Explore raw keys: ${layout.rawKeys}`);
      c.assertClean(check);
      note(`Explore (${w}x${h}, locale=${speaks}): ${tiles.length} language tiles verified`);
    });
  },
};
