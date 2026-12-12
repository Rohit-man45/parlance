import { translate } from '../../../src/i18n/index.js';
import { problem } from '../../../src/lib/accountForm.js';
import * as api from '../../../src/lib/api.js';
import { createClock, startApp } from '../server-kit.js';

/**
 * End-to-end error propagation from real server routes through src/lib/api.js into
 * src/lib/accountForm.js problem() and English translations: every documented account failure
 * surfaces its specific message (never falling back to error.generic) with the right field and
 * zero leftover placeholders.
 */
export default {
  id: 60,
  kind: 'server',
  name: 'every real account failure flows from server through api.js to its exact localized form message',
  async run({ rng, check, equal, note }) {
    const realFetch = globalThis.fetch;
    let base = '';
    globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? base + input : input, init);

    const expectProblem = async (fn, expectedKey, expectedField) => {
      let caught = null;
      try {
        await fn();
      } catch (err) {
        caught = err;
      }
      check(caught !== null, `expected failure ${expectedKey} but call succeeded`);
      const mapped = problem(caught);
      equal(mapped.key, expectedKey, `wrong message key (got ${mapped.key} for code=${caught.code} status=${caught.status})`);
      if (expectedField !== undefined) equal(mapped.field ?? '', expectedField, `wrong field for ${expectedKey}`);
      const rendered = translate('en', mapped.key, mapped.values);
      check(rendered.length > 0 && !/\{\w+\}/.test(rendered), `bad rendered message for ${expectedKey}: ${rendered}`);
      return mapped;
    };

    try {
      const clock = createClock();
      const limits = {
        attempts: { max: 100, windowMs: 60_000 },
        signups: { max: 100, windowMs: 60_000 },
        sync: { max: 100, windowMs: 60_000 },
        backoff: { free: 2, baseMs: 30_000, maxMs: 60_000, forgetMs: 300_000 },
      };
      const app = await startApp({ clock, limits, maxAccounts: 1 });
      try {
        base = app.url;
        const email = `e2e.${rng.word()}@example.com`;
        const pw = `pw-${rng.string(12)}`;

        await expectProblem(() => api.createAccount({ email: 'not-an-email', password: pw }), 'auth.err.email', 'email');
        await expectProblem(() => api.createAccount({ email, password: 'short' }), 'auth.err.short', 'password');
        await expectProblem(() => api.createAccount({ email, password: 'a'.repeat(201) }), 'auth.err.long', 'password');
        await expectProblem(() => api.createAccount({ email, password: 'password123' }), 'auth.err.common', 'password');

        const made = await api.createAccount({ email, password: pw, name: 'Ana' });
        await expectProblem(() => api.createAccount({ email, password: pw }), 'auth.err.exists', 'email');
        await expectProblem(() => api.createAccount({ email: `other.${rng.word()}@example.com`, password: pw }), 'auth.err.full');

        await expectProblem(() => api.openSession({ email, password: 'wrong-password-1' }), 'auth.err.wrong');
        await expectProblem(() => api.openSession({ email, password: 'wrong-password-2' }), 'auth.err.wrong');
        const waitErr = await expectProblem(() => api.openSession({ email, password: pw }), 'auth.err.wait');
        equal(waitErr.wait, 30, 'slow_down wait seconds mismatch');

        await expectProblem(() => api.resetPassword({ email, code: 'AAAAA-BBBBB-CCCCC-DDDDD', password: 'new-valid-password' }), 'auth.err.code');
        await expectProblem(() => api.changePassword(made.token, 'wrong-current-pw', 'new-valid-password'), 'auth.err.password', 'current');
      } finally {
        await app.close();
      }

      // Accounts off -> auth.err.off
      const off = await startApp({ accounts: false });
      try {
        base = off.url;
        await expectProblem(() => api.openSession({ email: 'a@example.com', password: 'valid-password' }), 'auth.err.off');
      } finally {
        await off.close();
      }

      // Server unreachable (closed port) -> error.offline
      base = 'http://127.0.0.1:9';
      await expectProblem(() => api.openSession({ email: 'a@example.com', password: 'valid-password' }), 'error.offline');

      note('all 12 real server-to-form account error codes mapped to exact localized messages');
    } finally {
      globalThis.fetch = realFetch;
    }
  },
};
