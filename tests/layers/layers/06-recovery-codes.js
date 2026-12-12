import { newAccount, startApp } from '../server-kit.js';

const SHAPE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}(?:-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}){3}$/;

/**
 * Recovery codes have the exact 20-character unambiguous format, never collide across sign-ups,
 * accept casual typing (lower case, spaces, missing dashes), work exactly once, rotate on reset
 * and on explicit regeneration, and wrong codes leave the account untouched.
 */
export default {
  id: 6,
  kind: 'server',
  name: 'recovery codes have unambiguous format, work once in casual spellings, rotate, and wrong codes change nothing',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    try {
      const seen = new Set();
      const accounts = [];
      for (let i = 0; i < 80; i += 1) {
        const acct = await newAccount(app, rng);
        check(SHAPE.test(acct.recoveryCode), `recovery code "${acct.recoveryCode}" failed shape check`);
        check(!/[0O1IL]/.test(acct.recoveryCode), `recovery code "${acct.recoveryCode}" contains ambiguous character`);
        check(!seen.has(acct.recoveryCode), 'duplicate recovery code generated');
        seen.add(acct.recoveryCode);
        if (i < 12) accounts.push(acct);
      }

      // Casual spellings work once, then fail; new code returned works; wrong codes change nothing.
      for (const acct of accounts) {
        const raw = acct.recoveryCode;
        // Mutate one character -> must fail and leave password + session intact.
        const pos = rng.int(0, raw.length - 1);
        const badChar = raw[pos] === '-' ? 'X' : raw[pos] === 'A' ? 'B' : 'A';
        const mutated = raw.slice(0, pos) + badChar + raw.slice(pos + 1);
        const wrong = await app.call('POST', '/api/auth/reset', { body: { email: acct.email, code: mutated, password: `new-${rng.string(10)}` } });
        equal([wrong.status, wrong.json?.code], [401, 'wrong_code'], 'mutated code was accepted');
        // Another account's code fails too.
        const other = accounts.find((a) => a !== acct);
        const cross = await app.call('POST', '/api/auth/reset', { body: { email: acct.email, code: other.recoveryCode, password: `new-${rng.string(10)}` } });
        equal([cross.status, cross.json?.code], [401, 'wrong_code'], 'another account code was accepted');
        // Session & password still valid.
        equal((await app.call('GET', '/api/me', { token: acct.token })).status, 200, 'wrong code ended session');

        // Casual form of the real code.
        const style = rng.pick(['lower', 'spaces', 'nodash', 'messy']);
        const typed =
          style === 'lower'
            ? raw.toLowerCase()
            : style === 'spaces'
              ? raw.replace(/-/g, ' ')
              : style === 'nodash'
                ? raw.replace(/-/g, '')
                : `  ${raw.toLowerCase().replace(/-/g, ' - ')}  `;
        const nextPw = `reset-${rng.string(10)}`;
        const ok = await app.call('POST', '/api/auth/reset', { body: { email: acct.email, code: typed, password: nextPw } });
        equal(ok.status, 200, `casual code (${style}) failed: ${ok.text}`);
        check(SHAPE.test(ok.json.recoveryCode) && ok.json.recoveryCode !== raw, 'reset did not rotate recovery code');
        // Old session ended, old code used up, new password works.
        equal((await app.call('GET', '/api/me', { token: acct.token })).status, 401, 'old session survived reset');
        const reuse = await app.call('POST', '/api/auth/reset', { body: { email: acct.email, code: raw, password: `reuse-${rng.string(10)}` } });
        equal([reuse.status, reuse.json?.code], [401, 'wrong_code'], 'used recovery code worked a second time');
        equal((await app.call('POST', '/api/auth/login', { body: { email: acct.email, password: nextPw } })).status, 200, 'new password failed');

        // Explicit regeneration rotates again and invalidates the previous code.
        const regen = await app.call('POST', '/api/me/recovery', { token: ok.json.token, body: { password: nextPw } });
        equal(regen.status, 200, 'POST /api/me/recovery failed');
        check(SHAPE.test(regen.json.recoveryCode) && regen.json.recoveryCode !== ok.json.recoveryCode, 'regenerated code did not change');
        const oldAfterRegen = await app.call('POST', '/api/auth/reset', { body: { email: acct.email, code: ok.json.recoveryCode, password: `after-${rng.string(10)}` } });
        equal([oldAfterRegen.status, oldAfterRegen.json?.code], [401, 'wrong_code'], 'previous code worked after regeneration');
      }
      note(`80 unique codes checked, 12 full casual-reset + regeneration cycles verified`);
    } finally {
      await app.close();
    }
  },
};
