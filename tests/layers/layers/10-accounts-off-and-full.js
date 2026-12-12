import { newAccount, startApp } from '../server-kit.js';

/**
 * Two server-level guards: ACCOUNTS=off turns every account route (including logout) into 503
 * accounts_off while the tutor keeps working; maxAccounts caps sign-ups at N (including across
 * restarts), leaves existing accounts working, and frees a slot when an account is deleted.
 */
export default {
  id: 10,
  kind: 'server',
  name: 'ACCOUNTS=off disables all account routes cleanly, and maxAccounts caps signups across restarts',
  async run({ rng, check, equal, note }) {
    // 1) Accounts off.
    const off = await startApp({ accounts: false });
    try {
      const health = await off.call('GET', '/api/health');
      equal(health.status, 200, 'health failed with accounts off');
      equal(health.json.accounts, false, 'health did not report accounts: false');

      const routes = [
        ['POST', '/api/auth/signup', { email: 'a@example.com', password: 'valid-password-1' }],
        ['POST', '/api/auth/login', { email: 'a@example.com', password: 'valid-password-1' }],
        ['POST', '/api/auth/reset', { email: 'a@example.com', code: 'AAAAA-BBBBB-CCCCC-DDDDD', password: 'valid-password-1' }],
        ['POST', '/api/auth/logout', undefined],
        ['GET', '/api/me', undefined],
        ['PATCH', '/api/me', { name: 'Ana' }],
        ['POST', '/api/me/password', { current: 'valid-password-1', password: 'valid-password-2' }],
        ['POST', '/api/me/recovery', { password: 'valid-password-1' }],
        ['POST', '/api/me/delete', { password: 'valid-password-1' }],
        ['GET', '/api/me/state', undefined],
        ['PUT', '/api/me/state', { state: {} }],
      ];
      for (const [method, pathname, body] of routes) {
        const res = await off.call(method, pathname, { body });
        equal([res.status, res.json?.code], [503, 'accounts_off'], `${method} ${pathname} did not return 503 accounts_off`);
      }

      // Demo tutor still works.
      const turn = await off.call('POST', '/api/turn', {
        body: { learner: { speaks: 'en', learns: 'es', level: 'A1' }, scenarioId: 'cafe', history: [], message: '' },
      });
      equal(turn.status, 200, 'demo tutor failed when accounts are off');
      check(Boolean(turn.json?.reply?.text), 'demo tutor returned no reply');
    } finally {
      await off.close();
    }

    // 2) maxAccounts cap across restarts and deletion.
    const cap = rng.int(2, 5);
    const full = await startApp({ maxAccounts: cap });
    try {
      const created = [];
      for (let i = 0; i < cap; i += 1) created.push(await newAccount(full, rng));
      const extra = await full.call('POST', '/api/auth/signup', { body: { email: `over.${rng.word()}@example.com`, password: `pw-${rng.string(10)}` } });
      equal([extra.status, extra.json?.code], [503, 'accounts_full'], 'signup past maxAccounts was not 503 accounts_full');

      // Existing accounts keep working, and duplicate email still says 409 email_taken.
      const dup = await full.call('POST', '/api/auth/signup', { body: { email: created[0].email, password: `pw-${rng.string(10)}` } });
      equal([dup.status, dup.json?.code], [409, 'email_taken'], 'duplicate email when full did not say email_taken');
      equal((await full.call('GET', '/api/me', { token: created[0].token })).status, 200, 'existing session failed when full');

      // Count survives restart.
      await full.reopen();
      const stillFull = await full.call('POST', '/api/auth/signup', { body: { email: `over2.${rng.word()}@example.com`, password: `pw-${rng.string(10)}` } });
      equal([stillFull.status, stillFull.json?.code], [503, 'accounts_full'], 'maxAccounts cap did not survive restart');

      // Deleting one account frees exactly one slot.
      const victim = rng.pick(created);
      equal((await full.call('POST', '/api/me/delete', { token: victim.token, body: { password: victim.password } })).status, 204, 'delete failed');
      const replacement = await newAccount(full, rng);
      check(Boolean(replacement.token), 'replacement signup after delete failed');
      const fullAgain = await full.call('POST', '/api/auth/signup', { body: { email: `over3.${rng.word()}@example.com`, password: `pw-${rng.string(10)}` } });
      equal([fullAgain.status, fullAgain.json?.code], [503, 'accounts_full'], 'cap did not re-engage after replacement');
      note(`ACCOUNTS=off checked on 11 routes; maxAccounts=${cap} verified across restart and delete`);
    } finally {
      await full.close();
    }
  },
};
