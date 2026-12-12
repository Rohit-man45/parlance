import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

/**
 * Guest-to-account merge in a real browser: a visitor adds starter phrases and selects one
 * language pair, then signs in to an existing account that has a DIFFERENT language pair; the
 * account's languages/level must win while the visitor's saved phrases join the account.
 */
export default {
  id: 67,
  kind: 'browser',
  name: 'signing in as a visitor merges local phrases into the account while keeping the account profile',
  async run({ rng, check, equal, note }) {
    const email = `u67.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;

    await withBrowserApp({}, async ({ openContext }) => {
      // Context 1: create an account configured for German UI learning Japanese at B1.
      const owner = await openContext({ w: 1280, h: 860, speaks: 'de', learns: 'ja', level: 'B1' });
      await uiSignUp(owner, { email, password: pw, name: 'Hana' });
      await owner.go('account', 400);
      await until(async () => owner.exists('#acct-sync.is-saved'), { timeout: 8000, what: 'owner synced' });

      // Context 2: browser in English learning Spanish at A1 holding 4 pre-existing unowned local phrases signs in as Hana.
      const now = Date.now();
      const seededCards = Object.fromEntries(
        ['hola', 'gracias', 'porfavor', 'adios'].map((w, idx) => [
          `es:seed:${w}`,
          { lang: 'es', locale: 'es-ES', text: w, roman: '', meaning: w, from: 'Seed', ease: 2.5, interval: 0, reps: 0, due: now, at: now - idx },
        ]),
      );
      const added = Object.keys(seededCards).length;
      const visitor = await openContext({
        w: 1280,
        h: 860,
        storage: { 'parlance:v2': JSON.stringify({ profile: { speaks: 'en', learns: 'es', level: 'A1' }, profileAt: now, progress: {}, cards: seededCards, gone: {}, custom: null, owner: null }) },
      });

      await visitor.go('login', 400);
      await visitor.fill('#auth-email', email);
      await visitor.fill('#auth-password', pw);
      await visitor.click('#auth-submit');
      await until(async () => !(await visitor.exists('#auth-form')), { timeout: 10_000, what: 'visitor signed in' });

      // Interface language should now be German ('de') — the account's profile won!
      await until(async () => (await visitor.page.evaluate(() => document.documentElement.lang)) === 'de', { timeout: 8000, what: 'account profile adopted' });
      await visitor.go('account', 450);
      await until(async () => visitor.exists('#acct-sync.is-saved'), { timeout: 8000, what: 'merged state synced' });
      equal(await visitor.text('#acct-phrases'), String(added), 'visitor phrases did not merge into account');

      // Context 1 refreshes Account and sees the merged phrases too.
      await owner.go('review', 400);
      await owner.go('account', 500);
      await until(async () => (await owner.text('#acct-phrases')) === String(added), { timeout: 10_000, what: 'owner received visitor phrases' });

      owner.assertClean(check);
      visitor.assertClean(check);
      note(`${added} guest phrases merged while account profile (de -> ja B1) won`);
    });
  },
};
