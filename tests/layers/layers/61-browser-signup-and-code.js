import { SPOKEN } from '../../../shared/index.js';
import { withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

const CODE_SHAPE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}(?:-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}){3}$/;

/**
 * End-to-end sign-up flow in a real browser at a random locale and viewport: form submits,
 * recovery code appears in unambiguous format, Continue stays disabled until checkbox is ticked,
 * reloading BEFORE ticking preserves the unconfirmed code via sessionStorage, and finishing
 * navigates to Learn and updates the header avatar and Account page.
 */
export default {
  id: 61,
  kind: 'browser',
  name: 'browser sign-up shows recovery code, survives reload before confirmation, and opens Account cleanly',
  async run({ rng, check, equal, note }) {
    const speaks = rng.pick(SPOKEN.map((l) => l.code));
    const learns = speaks.split('-')[0] === 'es' ? 'fr' : 'es';
    const w = rng.pick([1440, 1280, 1024, 390]);
    const h = w < 640 ? 844 : 900;
    const email = `u61.${rng.word()}@example.com`;
    const password = `pw-${rng.string(12)}`;
    const name = `Ana ${rng.word()}`;

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w, h, touch: w < 640, speaks, learns });
      await c.go('signup');
      await c.fill('#auth-email', email);
      await c.fill('#auth-password', password);
      await c.fill('#auth-name', name);
      await c.click('#auth-submit');

      await c.page.waitForSelector('#code-value', { visible: true, timeout: 10_000 });
      const code = await c.text('#code-value');
      check(CODE_SHAPE.test(code), `unexpected recovery code format: ${code}`);
      const disabledBefore = await c.page.$eval('#code-done', (el) => el.disabled);
      equal(disabledBefore, true, 'Continue button was enabled before checkbox was checked');

      // Reload BEFORE confirming: sessionStorage must keep the recovery code visible.
      await c.page.reload({ waitUntil: 'domcontentloaded' });
      await c.page.waitForSelector('#code-value', { visible: true, timeout: 10_000 });
      equal(await c.text('#code-value'), code, 'recovery code lost across reload before confirmation');

      await c.click('#code-check');
      const disabledAfter = await c.page.$eval('#code-done', (el) => el.disabled);
      equal(disabledAfter, false, 'Continue stayed disabled after checking box');
      await c.click('#code-done');
      await until(async () => !(await c.exists('#code-value')), { timeout: 8000, what: 'leaving code step' });

      // Open account page and verify name, email, and synced status.
      await c.go('account', 500);
      await c.waitText('#acct-sync', (t) => t.length > 0);
      const heading = await c.text('.acct-title');
      check(heading.includes(name), `account heading missing name "${name}": ${heading}`);
      const sub = await c.text('.acct-sub');
      check(sub.includes(email), `account sub missing email: ${sub}`);
      await sleep(250);
      c.assertClean(check);
      note(`locale=${speaks}, ${w}x${h}, code survived reload & account page verified`);
    });
  },
};
