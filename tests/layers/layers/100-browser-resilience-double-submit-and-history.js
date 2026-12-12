import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Rapid double-submits on sign-up and Account rename must stay idempotent (single account on
 * disk, no stuck loading states), and rapid browser Back/Forward history walks across 7 routes
 * must never leave a blank or crashed view.
 */
export default {
  id: 100,
  kind: 'browser',
  name: 'rapid double-submit on auth/account forms and rapid back/forward history hops stay clean',
  async run({ rng, check, equal, note }) {
    const email = `u100.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;
    const newName = `Sam ${rng.word()}`;

    await withBrowserApp({}, async ({ app, openContext }) => {
      const c = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });

      // 1) Synchronous double-submit on sign-up must produce exactly 1 account on disk.
      await c.go('signup', 400);
      await c.fill('#auth-email', email);
      await c.fill('#auth-password', pw);
      await c.fill('#auth-name', 'First');
      await c.page.evaluate(() => {
        const btn = document.querySelector('#auth-submit');
        btn.click();
        btn.click();
        btn.click();
      });
      await c.page.waitForSelector('#code-value', { visible: true, timeout: 10_000 });
      await c.click('#code-check');
      await c.click('#code-done');
      await until(async () => !(await c.exists('#code-value')), { timeout: 8000, what: 'code step done' });

      const files = await readdir(path.join(app.dir, 'accounts'));
      const accountFiles = files.filter((f) => f.endsWith('.json') && !f.endsWith('.state.json'));
      equal(accountFiles.length, 1, `expected 1 account file on disk, got ${accountFiles.length}`);

      // 2) Synchronous double-submit on Account name save must settle cleanly.
      await c.go('account', 450);
      await c.fill('#acct-name', newName);
      await c.page.evaluate(() => {
        const btn = document.querySelector('#acct-name-save');
        btn.click();
        btn.click();
      });
      await until(async () => (await c.text('.acct-ok')).length > 0, { timeout: 8000, what: 'rename saved' });
      check((await c.text('.page-account h1')).includes(newName), 'heading did not reflect renamed user');

      // 3) Build a 7-route history stack via SPA hash changes, then hop Back/Forward randomly.
      const routes = ['learn', 'learn/cafe', 'foundation/sounds', 'review', 'world', 'privacy', 'account'];
      for (const r of routes) {
        await c.page.evaluate((target) => {
          window.location.hash = `#/${target}`;
        }, r);
        await sleep(180);
      }

      let hops = 0;
      for (let i = 0; i < 10; i += 1) {
        const goBack = i < 4 || (i < 8 && rng.bool(0.55));
        await (goBack ? c.page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {}) : c.page.goForward({ waitUntil: 'domcontentloaded' }).catch(() => {}));
        await sleep(120);
        hops += 1;
        const ok = await c.page.evaluate(() => Boolean(document.querySelector('.app')) && !document.querySelector('.page-error'));
        check(ok, `crash or blank app on history hop ${hops}`);
      }

      c.assertClean(check);
      note(`triple-submit signup created 1 account, double-submit rename settled, and ${hops} back/forward history hops stayed clean`);
    });
  },
};
