import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Forgotten-password recovery flow in a real browser: sign up -> capture code -> sign out ->
 * #/reset -> wrong code rejected with alert -> casual spelling of real code succeeds and displays
 * a brand-new replacement code -> old password fails -> new password signs in.
 */
export default {
  id: 64,
  kind: 'browser',
  name: 'browser password reset rejects wrong codes, accepts casual code spelling, rotates code and updates password',
  async run({ rng, check, equal, note }) {
    const email = `u64.${rng.word()}@example.com`;
    const oldPw = `old-${rng.string(12)}`;
    const newPw = `new-${rng.string(12)}`;

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 860 });
      const code1 = await uiSignUp(c, { email, password: oldPw });

      // Sign out cleanly.
      await c.go('account', 400);
      await until(async () => c.exists('#acct-sync.is-saved'), { timeout: 8000, what: 'saved before sign-out' });
      await c.click('#acct-out');
      await c.page.waitForSelector('#auth-forgot', { visible: true, timeout: 8000 });

      // Navigate to reset page via "Forgot your password?".
      await c.click('#auth-forgot');
      await c.page.waitForSelector('#auth-code', { visible: true, timeout: 6000 });

      // Wrong code fails cleanly.
      await c.fill('#auth-email', email);
      await c.fill('#auth-code', 'AAAAA-BBBBB-CCCCC-DDDDD');
      await c.fill('#auth-password', newPw);
      await c.click('#auth-submit');
      await c.page.waitForSelector('#auth-banner', { visible: true, timeout: 8000 });

      // Real code in casual lower-case spaced format succeeds and shows a new replacement code.
      const casual = code1.toLowerCase().replace(/-/g, ' ');
      await c.fill('#auth-code', casual);
      await c.click('#auth-submit');
      await c.page.waitForSelector('#code-value', { visible: true, timeout: 10_000 });
      const code2 = await c.text('#code-value');
      check(code2 && code2 !== code1, 'replacement recovery code did not change');
      await c.click('#code-check');
      await c.click('#code-done');
      await until(async () => !(await c.exists('#code-value')), { timeout: 8000, what: 'leaving code step' });

      // Verify in a fresh context: old password fails, new password signs in.
      const c2 = await openContext({ w: 1280, h: 860 });
      await c2.go('login');
      await c2.fill('#auth-email', email);
      await c2.fill('#auth-password', oldPw);
      await c2.click('#auth-submit');
      await c2.page.waitForSelector('#auth-banner', { visible: true, timeout: 8000 });

      await c2.fill('#auth-password', newPw);
      await c2.click('#auth-submit');
      await until(async () => !(await c2.exists('#auth-form')), { timeout: 10_000, what: 'new password sign-in' });
      equal(await c2.exists('#nav-account'), true, 'not signed in after new password');

      c.assertClean(check, { allowNetworkNoise: true });
      c2.assertClean(check, { allowNetworkNoise: true });
      note('wrong code refused, casual code rotated code & password, old password dead');
    });
  },
};
