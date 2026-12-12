import { openDevice } from '../device.js';
import { phrasePool, randomAction } from '../edits.js';
import { startApp } from '../server-kit.js';
import { converge, serverState, tokenOf } from '../sync-kit.js';

/** Everything a state holds that is somebody's doing: the steps, the phrases, the removals. */
const traces = (learner) => [...Object.keys(learner.progress), ...Object.keys(learner.cards), ...Object.keys(learner.gone)];

/**
 * Whose progress is whose. What a visitor did before signing in joins the account they sign in
 * to; the account's own languages and level win over the visitor's. Signing out takes the
 * progress off the device and signing in brings it back. And progress never crosses from one
 * account to another on a shared device: neither after a sign-out, nor when a session was ended
 * from elsewhere and the first person's progress is still lying on the device.
 */
export default {
  id: 26,
  kind: 'sync',
  name: "a visitor's progress joins the account they sign in to, and never leaks into anybody else's",
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    const devices = [];
    try {
      const ana = { email: `ana.${rng.word()}@example.com`, password: `pw-${rng.string(14)}` };
      const ben = { email: `ben.${rng.word()}@example.com`, password: `pw-${rng.string(14)}` };
      const home = await openDevice({ url: app.url }); // Ana's own computer
      const shared = await openDevice({ url: app.url }); // a shared tablet
      devices.push(home, shared);
      const anaPool = phrasePool(rng, 6, 'ja');
      const guestPool = phrasePool(rng, 6, 'es');

      // Ana has an account with a course of her own: Japanese, read in German, intermediate.
      await home.call('signUp', { ...ana, name: 'Ana' });
      await home.call('act', { name: 'setProfile', args: [{ speaks: 'de', learns: 'ja', level: 'B1' }] });
      for (let i = 0; i < rng.int(8, 20); i += 1) await home.call('act', randomAction(rng, { pool: anaPool, weights: { remove: 0 } }));
      await home.settle();
      const anaToken = await tokenOf(home);
      const anaBefore = (await serverState(app, anaToken)).state;
      equal(anaBefore.profile, { speaks: 'de', learns: 'ja', level: 'B1' }, "Ana's course did not reach her account");

      // On the tablet a visitor tries the app in other languages, and changes them just before signing in as Ana.
      await shared.call('act', { name: 'setProfile', args: [{ speaks: 'en', learns: 'es', level: 'A1' }] });
      const guestActions = rng.int(6, 16);
      for (let i = 0; i < guestActions; i += 1) await shared.call('act', randomAction(rng, { pool: guestPool, weights: { remove: 0 } }));
      await shared.call('act', { name: 'setProfile', args: [{ speaks: rng.pick(['fr', 'it', 'pt']), level: 'C1' }] });
      const guest = (await shared.call('state')).learner;
      await shared.call('signIn', ana);
      const [atHome, onTablet] = await converge([home, shared]);
      const joined = (await serverState(app, anaToken)).state;
      equal(onTablet.learner, joined, 'the tablet differs from the account after signing in');
      equal(atHome.learner, joined, "Ana's computer differs from the account after the tablet signed in");
      equal(joined.profile, { speaks: 'de', learns: 'ja', level: 'B1' }, "the visitor's languages replaced the account's");
      for (const key of traces(anaBefore)) check(traces(joined).includes(key), `signing in on the tablet lost ${key} from the account`);
      for (const [key, flags] of Object.entries(guest.progress)) for (const flag of Object.keys(flags)) check(joined.progress[key]?.[flag] === true, `what the visitor did before signing in (${key} ${flag}) did not join the account`);
      for (const id of Object.keys(guest.cards)) check(id in joined.cards, `the phrase ${id} the visitor saved before signing in did not join the account`);
      equal(onTablet.owner, (await home.call('account')).user.id, 'the tablet does not know whose progress it holds');

      // Ana signs out of the tablet: her progress leaves it, and stays in the account.
      await shared.call('signOut');
      const cleared = await shared.call('state');
      equal(traces(cleared.learner), [], 'progress stayed on the tablet after signing out');
      equal(cleared.owner, null, 'the tablet still says the progress is somebody\'s after signing out');
      equal((await serverState(app, anaToken)).state, joined, 'signing out changed the account');

      // Ben creates his account on the same tablet: he starts with nothing of Ana's.
      await shared.call('signUp', { ...ben, name: 'Ben' });
      await shared.settle();
      const benToken = await tokenOf(shared);
      equal(traces((await serverState(app, benToken)).state), [], "Ben's new account holds something that was not his");
      const benSteps = rng.int(2, 6);
      for (let i = 0; i < benSteps; i += 1) await shared.call('act', randomAction(rng, { pool: guestPool, weights: { save: 0, grade: 0, remove: 0 } }));
      await shared.settle();
      const benState = (await serverState(app, benToken)).state;

      // Ben's session is ended from elsewhere (a new password on another device). His progress is still on the tablet.
      const other = await openDevice({ url: app.url });
      devices.push(other);
      await other.call('signIn', ben);
      await other.call('changePassword', { current: ben.password, password: `${ben.password}-new` });
      await shared.call('act', { name: 'markStep', args: ['help', 'listen'] }); // the next save finds the session gone
      await shared.settle();
      const ended = await shared.call('account');
      equal([ended.status, ended.notice], ['out', 'expired'], 'the tablet did not notice that its session was ended');
      const left = await shared.call('state');
      check(traces(left.learner).length > 0, 'a session ended from elsewhere wiped the progress on the device (it should stay until someone signs in)');

      // Ana signs in on the tablet again. Ben's leftovers must not become hers.
      await shared.call('signIn', ana);
      await converge([home, shared]);
      const anaAfter = (await serverState(app, anaToken)).state;
      equal(anaAfter, joined, "Ben's progress, left on the tablet, was added to Ana's account");
      equal((await shared.call('state')).learner, joined, "the tablet shows something other than Ana's account");

      // And Ben, signing in again with his new password, finds his own.
      await shared.call('signOut');
      await shared.call('signIn', { email: ben.email, password: `${ben.password}-new` });
      await shared.settle();
      const benAgain = (await shared.call('state')).learner;
      for (const key of traces(benState)) check(traces(benAgain).includes(key), `Ben lost ${key}`);
      for (const key of traces(benAgain)) check(!traces(anaBefore).includes(key) || traces(benState).includes(key), `Ben's account gained ${key} from Ana`);
      note(`${guestActions} things done as a visitor joined; ${traces(joined).length} traces in Ana's account, ${traces(benState).length} in Ben's`);
    } finally {
      await Promise.all(devices.map((device) => device.close().catch(() => {})));
      await app.close();
    }
  },
};
