import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Generating a new recovery code and deleting the account from #/account in a real browser:
 * regenerating requires password and displays a fresh code; deleting rejects wrong password,
 * deletes with right password, redirects to #/login with deleted notice, and renders login dead.
 */
export default {
  id: 66,
  kind: 'browser',
  name: 'browser Account page generates a fresh recovery code and deletes the account with confirmation',
  async run({ rng, check, equal, note }) {
    const email = `u66.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ app, openContext }) => {
      const c = await openContext({ w: 1280, h: 900 });
      const code1 = await uiSignUp(c, { email, password: pw });
      await c.go('account', 400);

      // Generate new recovery code: wrong password fails inline, right password displays fresh code.
      await c.fill('#acct-code-pass', 'wrong-pw-123');
      await c.click('#acct-code-make');
      await c.page.waitForSelector('#acct-code-pass-error', { visible: true, timeout: 8000 });

      await c.fill('#acct-code-pass', pw);
      await c.click('#acct-code-make');
      await c.page.waitForSelector('#code-value', { visible: true, timeout: 8000 });
      const code2 = await c.text('#code-value');
      check(code2 && code2 !== code1, 'new recovery code did not differ from original');

      // Delete account: open confirmation -> wrong password fails -> right password deletes.
      await c.click('#acct-delete');
      await c.page.waitForSelector('#acct-delete-pass', { visible: true, timeout: 5000 });
      await c.fill('#acct-delete-pass', 'wrong-pw-123');
      await c.click('#acct-delete-go');
      await c.page.waitForSelector('#acct-delete-pass-error', { visible: true, timeout: 8000 });

      await c.fill('#acct-delete-pass', pw);
      await c.click('#acct-delete-go');
      await c.page.waitForSelector('#auth-form', { visible: true, timeout: 10_000 });
      await c.page.waitForSelector('.auth-note', { visible: true, timeout: 5000 });

      // Account is truly gone on the server.
      const res = await app.call('POST', '/api/auth/login', { body: { email, password: pw } });
      equal(res.status, 401, 'deleted account still accepted API login');
      await until(async () => (await app.accounts.count()) === 0, { timeout: 4000, what: 'account count 0' });
      c.assertClean(check, { allowNetworkNoise: true });
      note('recovery code regenerated, account deleted with notice, 0 accounts left on disk');
    });
  },
};
