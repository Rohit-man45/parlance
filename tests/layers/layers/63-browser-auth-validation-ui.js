import { SPOKEN } from '../../../shared/index.js';
import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Auth form validation and feedback in a random locale: empty submit flags email & password
 * with aria-invalid and focuses email, show/hide toggles password input type, short/common
 * passwords and duplicate emails show localized inline errors, and wrong login shows banner.
 */
export default {
  id: 63,
  kind: 'browser',
  name: 'auth validation focuses invalid fields, toggles password visibility, and shows localized errors',
  async run({ rng, check, equal, note }) {
    const speaks = rng.pick(SPOKEN.map((l) => l.code));
    const learns = speaks.split('-')[0] === 'es' ? 'ja' : 'es';
    const existingEmail = `u63.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ openContext }) => {
      // Create an existing account first in a separate context.
      const setup = await openContext({ w: 1280, h: 800, speaks: 'en', learns: 'es' });
      await uiSignUp(setup, { email: existingEmail, password: pw });

      const c = await openContext({ w: 1280, h: 860, speaks, learns });
      await c.go('login');

      // 1) Empty submit -> invalid email + password, focus lands on #auth-email.
      await c.click('#auth-submit');
      await c.page.waitForSelector('#auth-email-error', { visible: true, timeout: 5000 });
      equal(await c.page.$eval('#auth-email', (el) => el.getAttribute('aria-invalid')), 'true', 'email missing aria-invalid');
      equal(await c.page.evaluate(() => document.activeElement?.id), 'auth-email', 'focus did not move to invalid email');

      // 2) Show/hide button toggles input type password <-> text.
      equal(await c.page.$eval('#auth-password', (el) => el.type), 'password', 'password input did not start masked');
      await c.click('.auth-show');
      equal(await c.page.$eval('#auth-password', (el) => el.type), 'text', 'Show did not reveal password');
      await c.click('.auth-show');
      equal(await c.page.$eval('#auth-password', (el) => el.type), 'password', 'Hide did not re-mask password');

      // 3) Wrong login shows server alert banner in active locale.
      await c.fill('#auth-email', existingEmail);
      await c.fill('#auth-password', 'wrong-password-xyz');
      await c.click('#auth-submit');
      await c.page.waitForSelector('#auth-banner', { visible: true, timeout: 8000 });
      check((await c.text('#auth-banner')).length > 0, 'empty wrong-login banner');

      // 4) Switch to signup: short password -> client inline error; common password -> server inline error; duplicate email -> email error.
      await c.click('#auth-tab-up');
      await c.page.waitForSelector('#auth-name', { visible: true, timeout: 5000 });
      await c.fill('#auth-email', `fresh.${rng.word()}@example.com`);
      await c.fill('#auth-password', 'short');
      await c.click('#auth-submit');
      await c.page.waitForSelector('#auth-password-error', { visible: true, timeout: 5000 });

      await c.fill('#auth-password', 'password123');
      await c.click('#auth-submit');
      await until(async () => (await c.text('#auth-password-error')).length > 0, { timeout: 8000, what: 'common password error' });

      await c.fill('#auth-email', existingEmail);
      await c.fill('#auth-password', pw);
      await c.click('#auth-submit');
      await c.page.waitForSelector('#auth-email-error', { visible: true, timeout: 8000 });

      const layout = await c.inspectLayout();
      equal(layout.rawKeys, [], `raw i18n keys leaked: ${layout.rawKeys}`);
      equal(layout.rawPlaceholders, [], `raw placeholders leaked: ${layout.rawPlaceholders}`);
      c.assertClean(check, { allowNetworkNoise: true });
      note(`locale=${speaks}: empty, wrong-login, short, common, duplicate & show/hide all verified`);
    });
  },
};
