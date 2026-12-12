import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Two separate browser contexts (two devices) signed into one account: device A adds phrases
 * -> device B sees them -> device B removes one phrase -> device A sees the removal -> device A
 * resets everything -> device B sees zero phrases.
 */
export default {
  id: 68,
  kind: 'browser',
  name: 'two browser devices stay in step across adding phrases, removing a phrase, and starting over',
  async run({ rng, check, equal, note }) {
    const email = `u68.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ openContext }) => {
      const a = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      const b = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      await uiSignUp(a, { email, password: pw });

      // Sign device B in.
      await b.go('login');
      await b.fill('#auth-email', email);
      await b.fill('#auth-password', pw);
      await b.click('#auth-submit');
      await until(async () => !(await b.exists('#auth-form')), { timeout: 10_000, what: 'device B signed in' });

      // Device A adds starter phrases and syncs.
      await a.go('review', 450);
      await a.click('#add-starters');
      await until(async () => (await a.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'A starters' });
      const initial = (await a.page.$$('.saved-row')).length;
      await a.go('account', 400);
      await until(async () => a.exists('#acct-sync.is-saved'), { timeout: 8000, what: 'A synced add' });

      // Device B refreshes via Account -> Review sees all phrases, then removes one.
      await b.go('account', 400);
      await until(async () => (await b.text('#acct-phrases')) === String(initial), { timeout: 10_000, what: 'B received phrases' });
      await b.go('review', 450);
      await b.click('.saved-row .saved-actions button:last-child');
      await until(async () => (await b.page.$$('.saved-row')).length === initial - 1, { timeout: 6000, what: 'B removed 1 phrase' });
      await b.go('account', 400);
      await until(async () => b.exists('#acct-sync.is-saved'), { timeout: 8000, what: 'B synced removal' });

      // Device A sees removal, then resets everything.
      await a.go('review', 200);
      await a.go('account', 400);
      await until(async () => (await a.text('#acct-phrases')) === String(initial - 1), { timeout: 10_000, what: 'A received removal' });
      await a.go('review', 400);
      await a.click('#reset-open');
      await a.click('#reset-confirm');
      await until(async () => (await a.page.$$('.saved-row')).length === 0, { timeout: 6000, what: 'A reset' });
      await a.go('account', 400);
      await until(async () => a.exists('#acct-sync.is-saved'), { timeout: 8000, what: 'A synced reset' });

      // Device B sees reset.
      await b.go('review', 200);
      await b.go('account', 400);
      await until(async () => (await b.text('#acct-phrases')) === '0', { timeout: 10_000, what: 'B received reset' });
      equal(await b.text('#acct-phrases'), '0', 'device B still had phrases after reset');

      a.assertClean(check);
      b.assertClean(check);
      note(`two browser contexts synced add (${initial}), remove (${initial - 1}), and reset (0)`);
    });
  },
};
