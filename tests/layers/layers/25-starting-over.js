import { openDevice } from '../device.js';
import { phrasePool, randomAction } from '../edits.js';
import { startApp } from '../server-kit.js';
import { converge, idleRequests, serverState, tokenOf } from '../sync-kit.js';

const SENTINELS = [
  ['cafe', 'listen'],
  ['hotel', 'speak'],
  ['doctor', 'roleplay'],
];

/**
 * "Delete everything" on one device has to reach the others, and what was there before must
 * not come back from a device that still holds it. And the other way round: someone who is not
 * signed in may press it as often as they like, and when they then sign in, the account they
 * sign in to is untouched, with what they did since added to it.
 */
export default {
  id: 25,
  kind: 'sync',
  name: 'starting over reaches every device, nothing from before returns, and a visitor cannot wipe an account',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    const devices = [];
    try {
      const email = `${rng.word()}@example.com`;
      const password = `pw-${rng.string(14)}`;
      const count = rng.int(2, 3);
      for (let i = 0; i < count; i += 1) devices.push(await openDevice({ url: app.url }));
      await devices[0].call('signUp', { email, password, name: '' });
      for (const device of devices.slice(1)) await device.call('signIn', { email, password });
      const token = await tokenOf(devices[0]);
      const pool = phrasePool(rng, 8);

      const rounds = rng.int(3, 5);
      let epoch = 0;
      for (let round = 0; round < rounds; round += 1) {
        // Everyone does something, including the three steps that mark "before".
        for (let i = 0; i < rng.int(10, 25); i += 1) await rng.pick(devices).call('act', randomAction(rng, { pool, weights: { remove: 1 } }));
        const marker = rng.pick(devices);
        for (const [scenario, step] of SENTINELS) await marker.call('act', { name: 'markStep', args: [scenario, step] });
        const before = await converge(devices);
        for (const [scenario, step] of SENTINELS) check(before[0].learner.progress[`es:${scenario}`]?.[step] === true, 'a step did not reach every device before the reset');
        equal(before[0].learner.epoch, epoch, 'the reset count changed without a reset');

        // One device starts over. Sometimes another one is cut off at that moment and keeps working on the old state.
        const resetter = rng.pick(devices);
        const straggler = rng.bool(0.6) ? rng.pick(devices.filter((device) => device !== resetter)) : null;
        if (straggler) {
          await straggler.call('network', { offline: true });
          for (let i = 0; i < rng.int(2, 8); i += 1) await straggler.call('act', randomAction(rng, { pool, weights: { remove: 0 } }));
        }
        await resetter.call('act', { name: 'resetEverything', args: [] });
        epoch += 1;
        // After the reset the resetter does one new thing, which must survive.
        await resetter.call('act', { name: 'markFoundation', args: ['sounds'] });
        if (straggler) await straggler.call('network', { offline: false });

        const after = await converge(devices);
        const account = await serverState(app, token);
        for (const [index, held] of after.entries()) equal(held.learner, account.state, `after a reset device ${index} differs from the server`);
        equal(account.state.epoch, epoch, 'the reset did not start exactly one new epoch');
        equal(account.state.progress, { 'es:foundation:sounds': { done: true } }, 'after a reset the progress is not exactly what was done since');
        equal(Object.keys(account.state.cards), [], 'a phrase from before the reset came back');
        equal(Object.keys(account.state.gone), [], 'a removal from before the reset came back');
      }

      // A visitor on a new device: makes progress, presses "delete everything" a few times, makes some more, then signs in.
      const visitor = await openDevice({ url: app.url });
      devices.push(visitor);
      await devices[0].call('act', { name: 'markStep', args: ['friends', 'listen'] });
      await devices[0].settle();
      await visitor.call('act', { name: 'markStep', args: ['work', 'listen'] });
      const pressed = rng.int(epoch + 1, epoch + 4); // more often than the account was ever reset
      for (let i = 0; i < pressed; i += 1) await visitor.call('act', { name: 'resetEverything', args: [] });
      await visitor.call('act', { name: 'markStep', args: ['pitch', 'speak'] });
      await visitor.call('signIn', { email, password });
      const all = await converge(devices);
      const account = await serverState(app, token);
      for (const held of all) equal(held.learner, account.state, 'after the visitor signed in a device differs from the server');
      equal(account.state.epoch, epoch, "the visitor's resets changed the account's reset count");
      check(account.state.progress['es:friends']?.listen === true, 'signing in after pressing "delete everything" as a visitor wiped what was in the account');
      check(account.state.progress['es:foundation:sounds']?.done === true, 'signing in as a visitor wiped the account');
      check(account.state.progress['es:pitch']?.speak === true, 'what the visitor did after their last reset was not added to the account');
      check(!account.state.progress['es:work'], 'what the visitor had deleted before signing in came back');

      equal(await idleRequests(devices), devices.map(() => 0), 'a device kept talking to the server after everything was saved');
      note(`${count} devices, ${rounds} resets, then a visitor who had pressed it ${pressed} times`);
    } finally {
      await Promise.all(devices.map((device) => device.close().catch(() => {})));
      await app.close();
    }
  },
};
