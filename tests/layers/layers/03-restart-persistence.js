import { readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { idOf, tidyName } from '../../../server/accounts.js';
import { cleanState, joinStates } from '../../../shared/state.js';
import { newAccount, startApp } from '../server-kit.js';

/**
 * Accounts, sessions, passwords, recovery codes and learner state must survive server restarts.
 * Leftover .tmp files from a crash must be cleaned up on start without error, and a corrupted
 * account file must affect only that account (with a JSON error, never a crash) while others work.
 */
export default {
  id: 3,
  kind: 'server',
  name: 'accounts, sessions and progress survive restarts, stray tmp files clear, and one corrupt file isolates',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    try {
      const accounts = [];
      for (let i = 0; i < 3; i += 1) {
        const acct = await newAccount(app, rng, { name: rng.text(20, 0.2) });
        accounts.push({ ...acct, name: acct.user.name, state: null });
      }

      const restarts = rng.int(4, 6);
      for (let r = 0; r < restarts; r += 1) {
        for (const acct of accounts) {
          if (rng.bool(0.5)) {
            const nextName = rng.text(25, 0.2);
            const res = await app.call('PATCH', '/api/me', { token: acct.token, body: { name: nextName } });
            equal(res.status, 200, 'rename failed');
            acct.name = tidyName(nextName);
          }
          if (rng.bool(0.6)) {
            const patch = { progress: { [`es:scene${r}`]: { listen: true } }, cards: { [`es:c${r}`]: { text: `frase ${r}`, at: Date.now() } } };
            const res = await app.call('PUT', '/api/me/state', { token: acct.token, body: { state: patch } });
            equal(res.status, 200, 'PUT /api/me/state failed');
            const cleaned = cleanState(patch, res.json.now);
            acct.state = acct.state ? cleanState(joinStates(acct.state, cleaned), res.json.now) : cleaned;
          }
          if (rng.bool(0.3)) {
            const nextPw = `pw-${rng.string(12)}`;
            const res = await app.call('POST', '/api/me/password', { token: acct.token, body: { current: acct.password, password: nextPw } });
            equal(res.status, 204, 'changePassword failed');
            acct.password = nextPw;
          }
        }
        // Leave stray .tmp files as a mid-write crash would.
        const folder = path.join(app.dir, 'accounts');
        writeFileSync(path.join(folder, `${rng.word()}.json.deadbeef.tmp`), '{"half":');

        await app.reopen();
        // Force prepare() via health/login or count
        await app.accounts.count();
        const files = readdirSync(folder);
        check(!files.some((f) => f.endsWith('.tmp')), 'stray .tmp file was not cleared after restart');

        for (const acct of accounts) {
          const me = await app.call('GET', '/api/me', { token: acct.token });
          equal(me.status, 200, 'session did not survive restart');
          equal(me.json.user.name, acct.name, 'name did not survive restart');
          const st = await app.call('GET', '/api/me/state', { token: acct.token });
          equal(st.status, 200, 'GET /api/me/state failed after restart');
          if (acct.state) equal(st.json.state, acct.state, 'state did not survive restart');
        }
      }

      // Corrupt one account's file, restart, and verify isolation.
      const victim = accounts[0];
      const healthy = accounts[1];
      writeFileSync(path.join(app.dir, 'accounts', `${idOf(victim.email)}.json`), '{not json');
      await app.reopen();

      const badMe = await app.call('GET', '/api/me', { token: victim.token });
      equal(badMe.status, 500, 'corrupt account file did not return 500');
      check(typeof badMe.json?.error === 'string', 'corrupt account error was not JSON');

      const goodMe = await app.call('GET', '/api/me', { token: healthy.token });
      equal(goodMe.status, 200, 'healthy account broke when another account file was corrupt');
      const goodLogin = await app.call('POST', '/api/auth/login', { body: { email: healthy.email, password: healthy.password } });
      equal(goodLogin.status, 200, 'healthy login broke when another account file was corrupt');

      note(`${restarts} restarts with stray .tmp cleanup and corrupt-file isolation verified`);
    } finally {
      await app.close();
    }
  },
};
