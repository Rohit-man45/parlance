import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Account page rename and password change in a real browser: renaming with asterisks and extra
 * spaces strips asterisks from Rich greeting cleanly and persists; changing password rejects a
 * wrong current password inline and accepts the right one, signing out other contexts.
 */
export default {
  id: 65,
  kind: 'browser',
  name: 'browser Account page renames safely (even with *) and changes password cleanly',
  async run({ rng, check, equal, note }) {
    const email = `u65.${rng.word()}@example.com`;
    const pw1 = `pw1-${rng.string(10)}`;
    const pw2 = `pw2-${rng.string(10)}`;
    const rawName = `  *María*  ${rng.word()}  `;
    const cleanName = rawName.replace(/\*/g, '').replace(/\s+/g, ' ').trim();

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 900 });
      await uiSignUp(c, { email, password: pw1, name: 'Before' });
      await c.go('account', 500);

      // Rename.
      await c.fill('#acct-name', rawName);
      await c.click('#acct-name-save');
      await until(async () => (await c.text('.acct-title')).includes(cleanName), { timeout: 8000, what: 'greeting updated' });
      check(!(await c.text('.acct-title')).includes('*'), 'asterisk leaked into greeting');

      // Change password: wrong current fails inline; right current succeeds.
      await c.fill('#acct-pass-current', 'wrong-current-pw');
      await c.fill('#acct-pass-new', pw2);
      await c.click('#acct-pass-save');
      await c.page.waitForSelector('#acct-pass-current-error', { visible: true, timeout: 8000 });

      await c.fill('#acct-pass-current', pw1);
      await c.click('#acct-pass-save');
      await c.page.waitForSelector('.is-password .acct-ok', { visible: true, timeout: 8000 });
      equal(await c.page.$eval('#acct-pass-current', (el) => el.value), '', 'current password field not cleared after change');

      // Fresh context verifies new password works and renamed name persisted.
      const c2 = await openContext({ w: 1280, h: 860 });
      await c2.go('login');
      await c2.fill('#auth-email', email);
      await c2.fill('#auth-password', pw2);
      await c2.click('#auth-submit');
      await until(async () => !(await c2.exists('#auth-form')), { timeout: 10_000, what: 'login with new password' });
      await c2.go('account', 400);
      check((await c2.text('.acct-title')).includes(cleanName), 'new name did not persist across sessions');

      c.assertClean(check, { allowNetworkNoise: true });
      c2.assertClean(check);
      note(`renamed to "${cleanName}" and rotated password cleanly`);
    });
  },
};
