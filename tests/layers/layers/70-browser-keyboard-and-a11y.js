import { SPOKEN } from '../../../shared/index.js';
import { withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Keyboard navigation and accessibility attributes across auth forms, drawer, and AI Connect
 * modal: <html lang> matches profile.speaks, Tab traverses form fields cleanly, Enter submits,
 * aria-describedby links errors to inputs, and Escape closes both the site drawer and modal.
 */
export default {
  id: 70,
  kind: 'browser',
  name: 'keyboard navigation, ARIA links, html lang, and Escape closing work across auth, drawer and modals',
  async run({ rng, check, equal, note }) {
    const speaks = rng.pick(SPOKEN.map((l) => l.code));
    const learns = speaks.split('-')[0] === 'es' ? 'de' : 'es';

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 860, speaks, learns });
      await c.go('login', 450);
      equal(await c.page.evaluate(() => document.documentElement.lang), speaks, '<html lang> did not match speaks');

      // Submit via Enter on empty email -> aria-invalid + aria-describedby points to existing alert element.
      await c.click('#auth-email');
      await c.page.keyboard.press('Enter');
      await c.page.waitForSelector('#auth-email-error', { visible: true, timeout: 5000 });
      const described = await c.page.$eval('#auth-email', (el) => el.getAttribute('aria-describedby'));
      equal(described, 'auth-email-error', 'aria-describedby mismatch on email');
      equal(await c.page.$eval('#auth-email-error', (el) => el.getAttribute('role')), 'alert', 'error missing role=alert');

      // Tab forward through form controls without getting trapped.
      const seen = new Set();
      for (let i = 0; i < 8; i += 1) {
        await c.page.keyboard.press('Tab');
        const id = await c.page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
        seen.add(id);
      }
      check(seen.has('auth-password') && seen.has('auth-submit'), `Tab sequence missed core controls: ${[...seen]}`);

      // Menu drawer opens and closes on Escape.
      await c.click('#menu-open');
      await until(async () => c.page.$eval('#site-drawer', (el) => el.classList.contains('is-open')), { timeout: 5000, what: 'drawer open' });
      await c.page.keyboard.press('Escape');
      await until(async () => c.page.$eval('#site-drawer', (el) => !el.classList.contains('is-open')), { timeout: 5000, what: 'drawer closed on Escape' });

      // Signed out: clicking #drawer-ai keeps Connect AI gated behind login.
      await c.click('#menu-open');
      await until(async () => c.page.$eval('#site-drawer', (el) => el.classList.contains('is-open')), { timeout: 5000, what: 'drawer reopen' });
      await sleep(150);
      await c.click('#drawer-ai');
      await sleep(200);
      check(!(await c.exists('.connect')), 'Connect AI modal opened while signed out');
      check(await c.exists('#auth-form'), 'signed-out #drawer-ai did not keep user on login');

      // Sign in, then open AI Connect modal from drawer, verify aria-modal, and close with Escape.
      const cIn = await openContext({ w: 1280, h: 860, speaks, learns, signedIn: true });
      await cIn.go('learn', 450);
      await cIn.click('#menu-open');
      await until(async () => cIn.page.$eval('#site-drawer', (el) => el.classList.contains('is-open')), { timeout: 5000, what: 'signed-in drawer open' });
      await sleep(150);
      await cIn.click('#drawer-ai');
      await cIn.page.waitForSelector('.connect[role="dialog"]', { visible: true, timeout: 6000 });
      equal(await cIn.page.$eval('.connect', (el) => el.getAttribute('aria-modal')), 'true', 'dialog missing aria-modal');
      await cIn.page.keyboard.press('Escape');
      await until(async () => !(await cIn.exists('.connect')), { timeout: 5000, what: 'connect dialog closed on Escape' });

      c.assertClean(check);
      cIn.assertClean(check);
      note(`locale=${speaks}: Enter submit, ARIA links, Tab traversal, AI gate, drawer & modal Escape verified`);
    });
  },
};
