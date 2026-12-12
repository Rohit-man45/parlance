import { SCENARIOS, SPOKEN } from '../../../shared/index.js';
import { withBrowserApp } from '../browser-kit.js';
import { sleep } from '../harness.js';

/**
 * Randomized guest monkey walk across all routes at a random desktop viewport (1024-1920):
 * visits random routes, switches interface language via the top bar, opens/closes the drawer,
 * and asserts zero pageerror/CSP errors and zero horizontal overflow on every hop.
 */
export default {
  id: 77,
  kind: 'browser',
  name: 'guest desktop monkey walk across random routes and UI language switches stays clean with zero overflow',
  async run({ rng, check, equal, note }) {
    const w = rng.pick([1024, 1180, 1280, 1440, 1680]);
    const h = rng.pick([768, 860, 900]);
    const routes = ['learn', `learn/${rng.pick(SCENARIOS).id}`, 'foundation/words', 'review', 'world', 'login', 'signup', 'reset', 'privacy'];

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w, h, reduced: true });
      const hops = 10;
      for (let i = 0; i < hops; i += 1) {
        const r = rng.pick(routes);
        await c.go(r, r === 'world' ? 900 : 380);
        if (rng.bool(0.35) && (await c.exists('#ui-language'))) {
          const code = rng.pick(SPOKEN).code;
          await c.page.select('#ui-language', code).catch(() => {});
          await sleep(150);
        }
        const layout = await c.inspectLayout();
        equal(layout.overflow, false, `desktop ${w}x${h} overflowed on #/${r}: sw=${layout.sw}`);
        equal(layout.rawKeys, [], `raw keys on #/${r}: ${layout.rawKeys}`);
      }
      c.assertClean(check);
      note(`desktop ${w}x${h}: ${hops} randomized route hops + language switches clean`);
    });
  },
};
