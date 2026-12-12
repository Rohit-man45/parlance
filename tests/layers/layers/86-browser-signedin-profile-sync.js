import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Changing languages and level in the menu drawer on browser context A syncs to the account
 * and updates browser context B's <html lang>, #ui-language selector, and course readout.
 */
export default {
  id: 86,
  kind: 'browser',
  name: 'profile changes (speaks, learns, level) sync across two signed-in browser contexts',
  async run({ rng, check, equal, note }) {
    const email = `u86.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;
    const targetSpeaks = rng.pick(['fr', 'de', 'es', 'ja', 'hi', 'it', 'pt']);
    const learnPool = ['es', 'fr', 'de', 'ja', 'hi', 'it', 'pt', 'ko', 'ar'].filter((c) => c !== targetSpeaks);
    const targetLearns = rng.pick(learnPool);
    const targetLevel = rng.pick(['A2', 'B1', 'B2', 'C1']);

    await withBrowserApp({}, async ({ app, openContext }) => {
      const a = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      const b = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });

      await uiSignUp(a, { email, password: pw });
      await a.go('account', 400);
      await until(async () => a.exists('#acct-sync.is-saved'), { timeout: 10_000, what: 'A initial sync' });

      await b.go('login');
      await b.fill('#auth-email', email);
      await b.fill('#auth-password', pw);
      await b.click('#auth-submit');
      await until(async () => !(await b.exists('#auth-form')), { timeout: 10_000, what: 'B login' });

      // Read a server token so we know exactly when A's debounced PUT lands on disk.
      const loginRes = await app.call('POST', '/api/auth/login', { body: { email, password: pw } });
      const token = loginRes.json.token;

      // Context A opens the drawer and changes speaks, learns, and level.
      await a.click('#menu-open');
      await a.page.waitForSelector('#site-drawer.is-open', { timeout: 5000 });
      await a.page.select('#drawer-speaks', targetSpeaks);
      await a.page.select('#drawer-learns', targetLearns);
      await a.page.evaluate((lvl) => {
        const btn = [...document.querySelectorAll('.drawer-lvl')].find((el) => (el.textContent || '').startsWith(`${lvl} `));
        btn?.click();
      }, targetLevel);
      await a.click('#menu-close');

      // Wait for A's debounced PUT to update the server profile.
      await until(
        async () => {
          const r = await app.call('GET', '/api/me/state', { token });
          const p = r.json?.state?.profile;
          return p?.speaks === targetSpeaks && p?.learns === targetLearns && p?.level === targetLevel;
        },
        { timeout: 12_000, every: 150, what: 'server profile updated by A' },
      );

      // Context B opens Account (which calls refresh()) and adopts the synced profile.
      await b.go('account', 450);
      await until(
        async () => {
          const got = await b.page.evaluate(() => ({
            lang: document.documentElement.lang,
            ui: document.querySelector('#ui-language')?.value,
            course: document.querySelector('.chrome-bl')?.textContent || '',
          }));
          return got.lang === targetSpeaks && got.ui === targetSpeaks && got.course.includes(targetLevel);
        },
        { timeout: 10_000, every: 80, what: 'B adopted profile' },
      );
      await sleep(150);

      const bState = await b.page.evaluate(() => JSON.parse(localStorage.getItem('parlance:v2') || '{}'));
      equal(bState.profile?.speaks, targetSpeaks, 'B speaks did not sync');
      equal(bState.profile?.learns, targetLearns, 'B learns did not sync');
      equal(bState.profile?.level, targetLevel, 'B level did not sync');

      a.assertClean(check);
      b.assertClean(check);
      note(`synced profile en->es A1 => ${targetSpeaks}->${targetLearns} ${targetLevel}`);
    });
  },
};
