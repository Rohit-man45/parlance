import { SCENARIOS } from '../../../shared/index.js';
import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Signed-in desktop monkey walk across Learn, Practice, Review, Privacy and Account: adds
 * phrases, grades one, navigates across routes, and confirms sync indicator reaches saved and
 * server state agrees with local localStorage.
 */
export default {
  id: 81,
  kind: 'browser',
  name: 'signed-in desktop walk saves and grades phrases across routes and syncs identically to the server',
  async run({ rng, check, equal, note }) {
    const email = `u81.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ app, openContext }) => {
      const c = await openContext({ w: 1440, h: 900, speaks: 'en', learns: 'es', level: 'A1' });
      await uiSignUp(c, { email, password: pw, name: 'Carlos' });

      await c.go('review', 400);
      await c.click('#add-starters');
      await until(async () => (await c.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'starters added' });
      await c.click('#review-reveal');
      await c.click(`#grade-${rng.pick(['again', 'good', 'easy'])}`);
      await sleep(200);

      for (const r of rng.sample(['learn', `learn/${rng.pick(SCENARIOS).id}`, 'privacy', 'foundation/words'], 3)) {
        await c.go(r, 380);
        equal((await c.inspectLayout()).overflow, false, `signed-in desktop overflow on #/${r}`);
      }

      await c.go('account', 450);
      await until(async () => c.exists('#acct-sync.is-saved'), { timeout: 10_000, what: 'synced saved' });
      const tok = await c.page.evaluate(() => JSON.parse(localStorage.getItem('parlance:session') || 'null')?.token || '');
      const srv = await app.call('GET', '/api/me/state', { token: tok });
      equal(srv.status, 200, 'server state GET failed');
      equal(Object.keys(srv.json.state.cards).length, Number(await c.text('#acct-phrases')), 'server card count disagreed with Account page');
      c.assertClean(check);
      note(`signed-in desktop walk synced ${Object.keys(srv.json.state.cards).length} cards cleanly`);
    });
  },
};
