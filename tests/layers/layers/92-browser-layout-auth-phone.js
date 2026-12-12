import { withBrowserApp } from '../browser-kit.js';
import { until } from '../harness.js';

const VERBOSE_LOCALES = ['de', 'fr', 'hi', 'ja', 'es', 'pt', 'it', 'hi-Latn'];
const PHONES = [
  [320, 568],
  [360, 740],
  [390, 844],
  [414, 896],
];

/**
 * Audits every auth, recovery, account, and privacy view at narrow phone widths (320-414 px)
 * in verbose non-English locales: zero horizontal overflow, zero chrome collision, >=16 px
 * input font size (prevents iOS zoom), and recovery code fitting inside .code-box.
 */
export default {
  id: 92,
  kind: 'browser',
  name: 'phone layout audit (320-414px) of auth, recovery, account, and privacy views in verbose locales',
  async run({ rng, check, note }) {
    const picks = [
      { size: rng.pick(PHONES), locale: rng.pick(VERBOSE_LOCALES) },
      { size: [320, 568], locale: rng.pick(VERBOSE_LOCALES) },
    ];

    await withBrowserApp({}, async ({ openContext }) => {
      for (let i = 0; i < picks.length; i += 1) {
        const {
          size: [w, h],
          locale,
        } = picks[i];
        const learns = locale.startsWith('es') ? 'fr' : 'es';
        const c = await openContext({ w, h, dpr: 2, touch: true, speaks: locale, learns, level: 'A1' });

        for (const route of ['login', 'signup', 'reset', 'privacy']) {
          await c.go(route, 400);
          const g = await c.inspectLayout();
          check(!g.overflow, `${locale} ${w}x${h} #/${route} overflow sw=${g.sw}>vw=${g.vw}`);
          check(!g.chromeOverlap, `${locale} ${w}x${h} #/${route} chrome overlap`);
          check(g.clippedButtons.length === 0, `${locale} ${w}x${h} #/${route} clipped buttons: ${JSON.stringify(g.clippedButtons)}`);
          check(g.rawPlaceholders.length === 0 && g.rawKeys.length === 0, `${locale} #/${route} raw text`);
          for (const inp of g.inputs) {
            check(inp.fontSize >= 16, `${locale} ${w}x${h} #/${route} input #${inp.id} fontSize=${inp.fontSize}<16`);
          }
        }

        await c.go('signup', 350);
        await c.fill('#auth-email', `p92.${i}.${rng.word()}@example.com`);
        await c.fill('#auth-password', `pw-${rng.string(12)}`);
        await c.click('#auth-submit');
        await c.page.waitForSelector('#code-value', { visible: true, timeout: 10_000 });

        const codeG = await c.inspectLayout();
        check(!codeG.overflow, `${locale} ${w}x${h} code view overflow sw=${codeG.sw}>vw=${codeG.vw}`);
        const fits = await c.page.evaluate(() => {
          const box = document.querySelector('.code-box')?.getBoundingClientRect();
          const val = document.querySelector('#code-value')?.getBoundingClientRect();
          return Boolean(box && val && val.left >= box.left - 2 && val.right <= box.right + 2 && box.right <= window.innerWidth + 2);
        });
        check(fits, `${locale} ${w}x${h} recovery code overflowed .code-box`);

        await c.click('#code-check');
        await c.click('#code-done');
        await until(async () => !(await c.exists('#code-value')), { timeout: 8000, what: 'done code' });

        await c.go('account', 450);
        const acctG = await c.inspectLayout();
        check(!acctG.overflow, `${locale} ${w}x${h} #/account overflow sw=${acctG.sw}>vw=${acctG.vw}`);
        check(!acctG.chromeOverlap, `${locale} ${w}x${h} #/account chrome overlap`);
        check(acctG.clippedButtons.length === 0, `${locale} ${w}x${h} #/account clipped buttons: ${JSON.stringify(acctG.clippedButtons)}`);
        for (const inp of acctG.inputs) {
          check(inp.fontSize >= 16, `${locale} ${w}x${h} #/account input #${inp.id} fontSize=${inp.fontSize}<16`);
        }

        c.assertClean(check);
      }

      note(`audited 6 phone auth/account screens x ${picks.map((p) => `${p.locale}@${p.size[0]}x${p.size[1]}`).join(', ')}`);
    });
  },
};
