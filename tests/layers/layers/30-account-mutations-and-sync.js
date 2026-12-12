import { openDevice } from '../device.js';
import { startApp } from '../server-kit.js';
import { serverState, tokenOf } from '../sync-kit.js';

/**
 * Account mutations alongside live sync: rename updates user without breaking sync; changing
 * password keeps the acting device syncing while expiring other devices cleanly; recovering
 * with a code expires all prior devices; deleting the account clears local state and expires
 * other devices; and a browser with blocked localStorage still signs up and syncs in memory.
 */
export default {
  id: 30,
  kind: 'sync',
  name: 'rename, password change, recovery, deletion and blocked storage all behave cleanly alongside sync',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    const devices = [];
    try {
      const email = `mut.${rng.word()}@example.com`;
      const pw1 = `pw1-${rng.string(10)}`;
      const pw2 = `pw2-${rng.string(10)}`;
      const pw3 = `pw3-${rng.string(10)}`;

      const a = await openDevice({ url: app.url });
      const b = await openDevice({ url: app.url });
      devices.push(a, b);
      const { recoveryCode } = await a.call('signUp', { email, password: pw1, name: 'First' });
      await b.call('signIn', { email, password: pw1 });

      // Rename updates user and keeps syncing.
      const nextName = `Learner ${rng.word()}`;
      await a.call('rename', { name: nextName });
      equal((await a.call('account')).user.name, nextName, 'rename did not update account state');
      await a.call('act', { name: 'markStep', args: ['cafe', 'listen'] });
      await a.settle();

      // Password change on A: A keeps syncing, B expires on its next sync with notice 'expired'.
      await a.call('changePassword', { current: pw1, password: pw2 });
      await a.call('act', { name: 'markStep', args: ['hotel', 'speak'] });
      await a.settle();
      equal((await a.call('account')).status, 'in', 'acting device lost session after changePassword');
      check((await serverState(app, await tokenOf(a))).state.progress['es:hotel']?.speak === true, 'acting device failed to sync after changePassword');

      await b.call('act', { name: 'markStep', args: ['work', 'listen'] });
      await b.settle();
      const bAcct = await b.call('account');
      equal([bAcct.status, bAcct.notice], ['out', 'expired'], 'other device did not expire after changePassword');

      // Recover with code on a 3rd device C: ends A's session too, C syncs cleanly.
      const c = await openDevice({ url: app.url });
      devices.push(c);
      await c.call('recover', { email, code: recoveryCode, password: pw3 });
      await c.settle();
      check((await c.call('state')).learner.progress['es:hotel']?.speak === true, 'recovered device did not receive account state');
      await a.call('act', { name: 'markStep', args: ['pitch', 'listen'] });
      await a.settle();
      equal((await a.call('account')).notice, 'expired', 'old device did not expire after recovery reset');

      // Delete account on C: clears C locally, account gone on server.
      await c.call('deleteAccount', { password: pw3 });
      equal((await c.call('account')).status, 'out', 'deleteAccount did not sign out');
      equal((await c.call('state')).learner.progress, {}, 'deleteAccount did not clear local progress');
      equal((await app.call('POST', '/api/auth/login', { body: { email, password: pw3 } })).status, 401, 'deleted account still accepted login');

      // Storage-blocked browser (private mode / sandboxed iframe): still signs up and syncs in memory!
      const mem = await openDevice({ url: app.url });
      devices.push(mem);
      await mem.call('breakStorage', { broken: true });
      const memEmail = `mem.${rng.word()}@example.com`;
      const memPw = `pw-${rng.string(12)}`;
      await mem.call('signUp', { email: memEmail, password: memPw, name: 'Memory Only' });
      await mem.call('act', { name: 'markStep', args: ['friends', 'roleplay'] });
      await mem.settle();
      equal((await mem.call('account')).sync, 'saved', 'memory-only device failed to sync');
      // Verify on server via fresh login.
      const verify = await app.call('POST', '/api/auth/login', { body: { email: memEmail, password: memPw } });
      const memServer = await serverState(app, verify.json.token);
      check(memServer.state.progress['es:friends']?.roleplay === true, 'memory-only device progress did not reach server');

      note('rename, changePassword, recover, deleteAccount, and storage-blocked sync all verified');
    } finally {
      await Promise.all(devices.map((d) => d.close().catch(() => {})));
      await app.close();
    }
  },
};
