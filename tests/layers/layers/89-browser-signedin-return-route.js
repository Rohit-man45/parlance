import { withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Hard-gate return routing: trying to open a protected page while signed out shows the login gate
 * with #auth-gate; clicking #auth-home returns to Home (#/); signing in (or switching to #/signup
 * and confirming the recovery code) lands straight on the protected page the learner asked for.
 */
export default {
  id: 89,
  kind: 'browser',
  name: 'login gate returns Back-to-Home cleanly and routes sign-in or sign-up straight to the intended page',
  async run({ rng, check, equal, note }) {
    const email = `u89.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;
    const email2 = `u89b.${rng.word()}@example.com`;
    const pw2 = `pw2-${rng.string(12)}`;
    const origin = rng.pick(['review', 'learn/cafe', 'foundation/sounds', 'world']);

    await withBrowserApp({}, async ({ app, openContext }) => {
      const reg = await app.call('POST', '/api/auth/signup', { body: { email, password: pw } });
      equal(reg.status, 201, 'seed account');

      const c = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });

      // 1) Opening a protected route while signed out hits the login gate; Back to Home returns to #/.
      await c.go(origin, 450);
      check(await c.exists('#auth-form'), `#/${origin} did not hit login gate`);
      check(await c.exists('#auth-gate'), 'gate explanation banner missing');
      check(!(await c.exists('#auth-guest')), 'guest bypass button should not exist');
      await c.click('#auth-home');
      await until(async () => (await c.page.evaluate(() => location.hash)) === '#/' || (await c.page.evaluate(() => location.hash)) === '', { timeout: 6000, what: 'returned to home' });

      // 2) Opening the protected route again and signing in lands directly on it.
      await c.go(origin, 450);
      await c.fill('#auth-email', email);
      await c.fill('#auth-password', pw);
      await c.click('#auth-submit');
      await until(async () => !(await c.exists('#auth-form')) && (await c.page.evaluate(() => location.hash)) === `#/${origin}`, { timeout: 10_000, what: 'sign-in unlocked intended route' });
      check(await c.exists('#nav-account .chrome-avatar'), 'signed-in avatar missing after return');

      // 3) Switching from a gated route to #/signup preserves the intended route after recovery code confirmation.
      const c2 = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      await c2.go(origin, 450);
      await c2.click('#auth-tab-up');
      await c2.fill('#auth-email', email2);
      await c2.fill('#auth-password', pw2);
      await c2.click('#auth-submit');
      await c2.page.waitForSelector('#code-value', { visible: true, timeout: 10_000 });
      await c2.click('#code-check');
      await c2.click('#code-done');
      await until(async () => !(await c2.exists('#code-value')) && (await c2.page.evaluate(() => location.hash)) === `#/${origin}`, { timeout: 10_000, what: 'signup returned to intended route' });

      c.assertClean(check);
      c2.assertClean(check);
      note(`origin=#/${origin}: gate banner, #auth-home, sign-in return, and signup-tab return all verified`);
    });
  },
};
