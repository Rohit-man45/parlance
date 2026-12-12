import { openDevice } from '../device.js';
import { phrasePool, randomAction } from '../edits.js';
import { startApp } from '../server-kit.js';
import { serverState, tokenOf } from '../sync-kit.js';

/**
 * Safe sign-out and browser reloads: signing out while offline with unsaved edits must refuse
 * with code 'unsaved' and leave the session and progress intact; forcing sign-out clears local
 * state; closing and reopening a browser with its saved localStorage resumes the session, syncs
 * unsaved edits once online, and handles a session revoked while closed cleanly.
 */
export default {
  id: 27,
  kind: 'sync',
  name: 'safe sign-out guards unsaved offline progress, and reloads resume sessions and recover or expire cleanly',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    let d1 = null;
    let d2 = null;
    let d3 = null;
    try {
      const email = `reload.${rng.word()}@example.com`;
      const password = `pw-${rng.string(12)}`;
      const pool = phrasePool(rng, 8);

      d1 = await openDevice({ url: app.url });
      await d1.call('signUp', { email, password, name: 'Ana' });
      for (let i = 0; i < rng.int(5, 10); i += 1) await d1.call('act', randomAction(rng, { pool, weights: { remove: 0 } }));
      await d1.settle();
      const token = await tokenOf(d1);

      // Go offline, make a new edit, and try to sign out without force -> must refuse with 'unsaved'.
      await d1.call('network', { offline: true });
      await d1.call('act', { name: 'markStep', args: ['doctor', 'roleplay'] });
      let errCode = '';
      try {
        await d1.call('signOut', { force: false });
      } catch (err) {
        errCode = err.code;
      }
      equal(errCode, 'unsaved', 'offline signOut with unsaved work did not refuse with code unsaved');
      equal((await d1.call('account')).status, 'in', 'failed signOut dropped the session');
      check((await d1.call('state')).learner.progress['es:doctor']?.roleplay === true, 'failed signOut lost local offline work');

      // Reload the browser (close -> new device with same localStorage) and resume online: pending edit syncs!
      const savedStorage = await d1.close();
      d1 = null;
      d2 = await openDevice({ url: app.url, storage: savedStorage });
      await d2.call('resume');
      await d2.settle();
      const onServer = await serverState(app, token);
      check(onServer.state.progress['es:doctor']?.roleplay === true, 'offline edit did not sync after reload + resume');
      equal((await d2.call('state')).learner, onServer.state, 'reloaded device differs from server');

      // Forced sign-out while offline clears local progress and signs out.
      await d2.call('network', { offline: true });
      await d2.call('act', { name: 'markStep', args: ['hotel', 'listen'] });
      await d2.call('signOut', { force: true });
      equal((await d2.call('account')).status, 'out', 'forced signOut did not sign out');
      equal((await d2.call('state')).learner.progress, {}, 'forced signOut left progress on device');
      await d2.close();
      d2 = null;

      // Reload with a revoked token: resume() notices 401, ends session with notice 'expired', keeps local state.
      const fresh = await openDevice({ url: app.url });
      await fresh.call('signIn', { email, password });
      await fresh.settle();
      const revTok = await tokenOf(fresh);
      const revStorage = await fresh.close();
      await app.call('POST', '/api/auth/logout', { token: revTok });

      d3 = await openDevice({ url: app.url, storage: revStorage });
      await d3.call('resume');
      await d3.settle();
      const acct = await d3.call('account');
      equal([acct.status, acct.notice], ['out', 'expired'], 'revoked session on resume did not set notice expired');
      check((await d3.call('state')).learner.progress['es:doctor']?.roleplay === true, 'expired session on resume wiped local progress');
      note('offline unsaved guard, force sign-out, reload sync, and revoked-on-resume verified');
    } finally {
      await Promise.all([d1, d2, d3].filter(Boolean).map((d) => d.close().catch(() => {})));
      await app.close();
    }
  },
};
