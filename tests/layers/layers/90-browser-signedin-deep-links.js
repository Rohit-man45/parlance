import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { sleep } from '../harness.js';

/**
 * Hard login gate & deep links:
 *  - Signed out: #/ and #/privacy stay public, while #/learn, #/learn/cafe, #/foundation/sounds,
 *    #/review, #/world, #/account, unknown routes, and clicking #nav-ai all gate behind #auth-form.
 *  - Signed in: #/login, #/signup, and #/reset render .page-account, and unknown routes fall back to Learn.
 */
export default {
  id: 90,
  kind: 'browser',
  name: 'hard login gate blocks all protected routes and AI tutor when signed out, and unlocks cleanly on sign-in',
  async run({ rng, check, note }) {
    const email = `u90.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;
    const bogus = `missing-${rng.word()}-${rng.int(10, 999)}`;

    await withBrowserApp({}, async ({ openContext }) => {
      const c = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1', reduced: true });

      // Signed out: Home and Privacy stay public.
      await c.go('', 550);
      check(!(await c.exists('#auth-form')), 'Home should stay public while signed out');
      await c.go('privacy', 350);
      check(await c.exists('.page-privacy'), 'Privacy should stay public while signed out');

      // Signed out: clicking #nav-ai routes to login and never opens the tutor sheet.
      await c.click('#nav-ai');
      await sleep(250);
      check(await c.exists('#auth-form'), 'clicking #nav-ai while signed out did not show login');
      check(!(await c.exists('.tutor')), 'AskTutor opened while signed out');

      // Signed out: every protected route (and unknown route) shows #auth-form, never the protected page.
      for (const route of ['learn', 'learn/cafe', 'foundation/sounds', 'review', 'world', 'account', bogus]) {
        await c.go(route, 350);
        check(await c.exists('#auth-form'), `signed-out #/${route} bypassed login gate`);
        check(!(await c.exists('.page-learn')) && !(await c.exists('.page-review')) && !(await c.exists('.world-page')) && !(await c.exists('.page-account')), `signed-out #/${route} rendered protected content`);
      }

      // Sign up, then confirm deep links work cleanly when signed in.
      await uiSignUp(c, { email, password: pw });
      await c.go(bogus, 400);
      check(await c.exists('.page-learn'), `signed-in unknown route #/${bogus} did not fall back to Learn`);
      for (const route of ['login', 'signup', 'reset']) {
        await c.go(route, 350);
        check(await c.exists('.page-account'), `signed-in #/${route} did not render .page-account`);
        check(!(await c.exists('#auth-form')), `signed-in #/${route} showed #auth-form`);
      }

      c.assertClean(check);
      note(`verified signed-out hard gate on 7 routes + #nav-ai, public #/ & #/privacy, and signed-in deep links`);
    });
  },
};
