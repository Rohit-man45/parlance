import { withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Review deck (#/review): adds starter phrases, reveals and grades cards with random grades
 * (again/good/easy), removes a phrase, tests cancel & confirm on Reset Everything, and verifies
 * counts and empty-state recovery with zero errors.
 */
export default {
  id: 74,
  kind: 'browser',
  name: 'Review page adds starters, reveals and grades cards, removes phrases, and cancels/confirms reset',
  async run({ rng, check, equal, note }) {
    const level = rng.pick(['A1', 'B1']);
    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 900, speaks: 'en', learns: 'es', level, signedIn: true });
      await c.go('review', 450);

      // Add starter phrases.
      await c.click('#add-starters');
      await until(async () => (await c.page.$$('.saved-row')).length >= 3, { timeout: 6000, what: 'starters added' });
      const initial = (await c.page.$$('.saved-row')).length;

      // Reveal & grade up to 3 due cards.
      let graded = 0;
      for (let i = 0; i < 3; i += 1) {
        if (!(await c.exists('#review-reveal'))) break;
        await c.click('#review-reveal');
        const grade = rng.pick(['again', 'good', 'easy']);
        await c.click(`#grade-${grade}`);
        await sleep(200);
        graded += 1;
      }
      check(graded >= 1, 'no review cards were graded');

      // Remove one phrase from the saved list.
      await c.click('.saved-row .saved-actions button:last-child');
      await until(async () => (await c.page.$$('.saved-row')).length === initial - 1, { timeout: 5000, what: 'row removed' });

      // Reset: open -> cancel (keeps rows) -> open -> confirm (clears all).
      await c.click('#reset-open');
      await c.click('#reset-cancel');
      equal((await c.page.$$('.saved-row')).length, initial - 1, 'reset cancel removed rows');
      await c.click('#reset-open');
      await c.click('#reset-confirm');
      await until(async () => (await c.page.$$('.saved-row')).length === 0, { timeout: 5000, what: 'reset confirmed' });
      check(await c.exists('#add-starters'), 'empty state did not return after reset');

      c.assertClean(check);
      note(`level=${level}: added ${initial}, graded ${graded}, removed 1, reset cancel+confirm verified`);
    });
  },
};
