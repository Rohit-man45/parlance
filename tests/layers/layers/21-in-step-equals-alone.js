import { openDevice } from '../device.js';
import { phrasePool, randomAction, withoutTimes } from '../edits.js';
import { startApp } from '../server-kit.js';
import { serverState, tokenOf } from '../sync-kit.js';

/**
 * One learner who moves between a phone and a computer, each in step before it is used. That
 * must come to exactly what one device alone would hold after the same actions: the account in
 * between may add nothing, lose nothing and reorder nothing. A third device that is not signed
 * in does every action too and is the measure; the times in the states are left out of the
 * comparison, since the devices do not act at the same millisecond.
 */
export default {
  id: 21,
  kind: 'sync',
  name: 'moving between devices that are in step gives exactly what one device alone would hold',
  async run({ rng, equal, note }) {
    const app = await startApp();
    const devices = [];
    try {
      const email = `${rng.word()}@example.com`;
      const password = `pw-${rng.string(14)}`;
      const phone = await openDevice({ url: app.url });
      const laptop = await openDevice({ url: app.url });
      const alone = await openDevice({ url: app.url }); // never signs in
      devices.push(phone, laptop, alone);
      await phone.call('signUp', { email, password, name: '' });
      await laptop.call('signIn', { email, password });

      const pool = phrasePool(rng, 8);
      const actions = rng.int(40, 70);
      let resets = 0;
      for (let i = 0; i < actions; i += 1) {
        const [here, there] = rng.bool() ? [phone, laptop] : [laptop, phone];
        const action = randomAction(rng, { pool, weights: { remove: 1.5, profile: 1, reset: 0.25 } });
        if (action.about.kind === 'reset') resets += 1;
        await here.call('act', action);
        await alone.call('act', action);
        // The other device is brought in step before anything else happens.
        await here.settle({ quiet: 30 });
        await there.call('refresh');
        await there.settle({ quiet: 30 });
      }

      const [onPhone, onLaptop, onItsOwn] = await Promise.all(devices.map((device) => device.call('state')));
      const account = await serverState(app, await tokenOf(phone));
      equal(onPhone.learner, onLaptop.learner, 'the phone and the computer hold different states');
      equal(account.state, onPhone.learner, 'the account holds a different state from the devices');
      equal(withoutTimes(onPhone.learner), withoutTimes(onItsOwn.learner), 'the devices with an account differ from one device doing the same actions alone');
      note(`${actions} actions with ${resets} resets; ${Object.keys(onPhone.learner.progress).length} progress keys, ${Object.keys(onPhone.learner.cards).length} phrases, ${Object.keys(onPhone.learner.gone).length} removals remembered`);
    } finally {
      await Promise.all(devices.map((device) => device.close().catch(() => {})));
      await app.close();
    }
  },
};
