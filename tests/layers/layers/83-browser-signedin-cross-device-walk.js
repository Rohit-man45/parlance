import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Interleaved actions across two browser contexts signed into one account: context A adds
 * starter phrases while context B saves a phrase from Practice -> cafe; both sync and converge
 * to the union of all phrases on #/review and #/account.
 */
export default {
  id: 83,
  kind: 'browser',
  name: 'two signed-in browser contexts making distinct progress converge to the union of both',
  async run({ rng, check, equal, note }) {
    const email = `u83.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ openContext }) => {
      const a = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      const b = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      await uiSignUp(a, { email, password: pw });

      await b.go('login');
      await b.fill('#auth-email', email);
      await b.fill('#auth-password', pw);
      await b.click('#auth-submit');
      await until(async () => !(await b.exists('#auth-form')), { timeout: 10_000, what: 'B login' });

      // Context A adds 4 beginner starter words on Review.
      await a.go('review', 400);
      await a.click('#add-starters');
      await until(async () => (await a.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'A starters' });
      const aCount = (await a.page.$$('.saved-row')).length;

      // Context B saves a line from Practice #/learn/cafe at the same time (Play, Slow, Save, Explain).
      await b.go('learn/cafe', 500);
      await b.click('.dline-actions button:nth-child(3)');
      await sleep(1800);

      // Both visit Account so both push and pull.
      await a.go('account', 450);
      await until(async () => a.exists('#acct-sync.is-saved'), { timeout: 10_000, what: 'A saved' });
      await b.go('account', 450);
      await until(async () => b.exists('#acct-sync.is-saved') && Number(await b.text('#acct-phrases')) === aCount + 1, { timeout: 12_000, every: 100, what: 'B synced union' });
      // Refresh A once more so it pulls B's café line.
      await a.go('review', 200);
      await a.go('account', 450);
      await until(async () => Number(await a.text('#acct-phrases')) === aCount + 1, { timeout: 10_000, every: 100, what: 'A pulled B card' });
      equal(await b.text('#acct-phrases'), String(aCount + 1), 'B phrase count disagreed with union');

      a.assertClean(check);
      b.assertClean(check);
      note(`converged to union of ${aCount} + 1 = ${aCount + 1} phrases across 2 browser contexts`);
    });
  },
};
