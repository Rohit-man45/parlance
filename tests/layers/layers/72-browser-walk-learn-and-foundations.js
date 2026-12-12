import { FOUNDATIONS, LANGUAGES, LEVELS, SPOKEN } from '../../../shared/index.js';
import { withBrowserApp } from '../browser-kit.js';
import { sleep } from '../harness.js';

/**
 * Learn path (#/learn) and Beginner Foundations (#/foundation/<id>): picks a random language
 * pair and level, checks situation cards render, navigates into a random foundation module,
 * interacts with items/tabs, and confirms zero errors or horizontal overflow.
 */
export default {
  id: 72,
  kind: 'browser',
  name: 'Learn page and random Beginner Foundations render and interact cleanly across random language pairs',
  async run({ rng, check, equal, note }) {
    const speaks = rng.pick(SPOKEN.map((l) => l.code));
    const learns = rng.pick(LANGUAGES.filter((l) => l.code !== speaks.split('-')[0])).code;
    const level = rng.pick(LEVELS).id;
    const found = rng.pick(FOUNDATIONS).id;

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 900, speaks, learns, level, signedIn: true });
      await c.go('learn', 500);
      check((await c.page.$$('.scene-card')).length >= 2, 'Learn page rendered too few situation cards');
      const l1 = await c.inspectLayout();
      equal(l1.overflow, false, 'Learn page overflowed');
      equal(l1.rawKeys, [], `Learn raw keys: ${l1.rawKeys}`);

      await c.go(`foundation/${found}`, 550);
      check(await c.exists('.prac-title'), `Foundation ${found} missing title`);
      // Click up to 3 safe buttons inside main (tabs / save / next).
      const btns = await c.page.$$('main button:not([disabled])');
      for (const btn of rng.sample(btns, Math.min(3, btns.length))) {
        await btn.click().catch(() => {});
        await sleep(150);
      }
      const l2 = await c.inspectLayout();
      equal(l2.overflow, false, `Foundation ${found} overflowed`);
      equal(l2.rawKeys, [], `Foundation ${found} raw keys: ${l2.rawKeys}`);
      c.assertClean(check);
      note(`Learn (${speaks}->${learns} ${level}) + foundation/${found} verified`);
    });
  },
};
