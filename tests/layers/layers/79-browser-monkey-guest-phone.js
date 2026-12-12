import { SCENARIOS } from '../../../shared/index.js';
import { withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Randomized guest monkey walk on a narrow touch phone (320-414 px): navigates via the mobile
 * menu drawer across Learn, Practice, Review, Login, Signup, Reset and Privacy, checking zero
 * horizontal overflow and zero chrome overlap.
 */
export default {
  id: 79,
  kind: 'browser',
  name: 'guest phone monkey walk at narrow touch viewports navigates via drawer with zero overflow',
  async run({ rng, check, equal, note }) {
    const w = rng.pick([320, 360, 390, 414]);
    const h = 844;
    const routes = ['learn', `learn/${rng.pick(SCENARIOS).id}`, 'review', 'login', 'signup', 'reset', 'privacy'];

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w, h, dpr: 2, touch: true, reduced: true });
      for (const r of rng.shuffle(routes)) {
        await c.go(r, 380);
        const layout = await c.inspectLayout();
        equal(layout.overflow, false, `phone ${w}x${h} overflowed on #/${r}: sw=${layout.sw}`);
        equal(layout.chromeOverlap, false, `phone ${w}x${h} chrome overlapped on #/${r}`);
      }
      // Open mobile drawer and click Sign in (#drawer-account).
      await c.go('learn', 350);
      await c.click('#menu-open');
      await until(async () => c.page.$eval('#site-drawer', (el) => el.classList.contains('is-open')), { timeout: 5000, what: 'phone drawer open' });
      await sleep(150);
      await c.click('#drawer-account');
      await c.page.waitForSelector('#auth-form', { visible: true, timeout: 6000 });
      c.assertClean(check);
      note(`phone ${w}x${h}: ${routes.length} routes + drawer sign-in link clean`);
    });
  },
};
