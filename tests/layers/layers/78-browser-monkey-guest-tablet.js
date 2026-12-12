import { SCENARIOS } from '../../../shared/index.js';
import { withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Randomized guest monkey walk at a random tablet viewport (680-1000 px): exercises routes
 * around the 720px and 900px responsive breakpoints, opens/closes the menu drawer, and checks
 * zero overflow or errors.
 */
export default {
  id: 78,
  kind: 'browser',
  name: 'guest tablet monkey walk across breakpoints stays clean with working drawer and zero overflow',
  async run({ rng, check, equal, note }) {
    const w = rng.pick([680, 740, 768, 840, 960]);
    const h = 1024;
    const routes = ['learn', `learn/${rng.pick(SCENARIOS).id}`, 'foundation/sentences', 'review', 'login', 'signup', 'privacy'];

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w, h, reduced: true });
      for (const r of rng.shuffle(routes)) {
        await c.go(r, 380);
        const layout = await c.inspectLayout();
        equal(layout.overflow, false, `tablet ${w}x${h} overflowed on #/${r}: sw=${layout.sw}`);
        equal(layout.chromeOverlap, false, `tablet ${w}x${h} top bar corners collided on #/${r}`);
      }
      await c.click('#menu-open');
      await until(async () => c.page.$eval('#site-drawer', (el) => el.classList.contains('is-open')), { timeout: 5000, what: 'tablet drawer open' });
      await sleep(150);
      await c.click('#menu-close');
      await until(async () => c.page.$eval('#site-drawer', (el) => !el.classList.contains('is-open')), { timeout: 5000, what: 'tablet drawer close' });
      c.assertClean(check);
      note(`tablet ${w}x${h}: ${routes.length} routes + drawer verified`);
    });
  },
};
