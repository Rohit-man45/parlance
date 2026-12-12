import { openDevice } from '../device.js';
import { phrasePool, randomAction } from '../edits.js';
import { sleep } from '../harness.js';
import { startApp } from '../server-kit.js';
import { converge, idleRequests, serverState, tokenOf } from '../sync-kit.js';

/**
 * Two devices signed in to one account, both in use at the same time: steps are finished and
 * phrases saved and graded on each while the other has not heard of it yet. Once both have had
 * a moment, they and the server must hold exactly the same state; every step finished anywhere
 * must be finished; a phrase nobody removed must still be there; and nobody may still be
 * talking to the server.
 */
export default {
  id: 22,
  kind: 'sync',
  name: 'two devices used at the same time end with the same state, and nothing either did is lost',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    const devices = [];
    try {
      const email = `${rng.word()}@example.com`;
      const password = `pw-${rng.string(14)}`;
      const first = await openDevice({ url: app.url });
      const second = await openDevice({ url: app.url });
      devices.push(first, second);
      await first.call('signUp', { email, password, name: '' });
      await second.call('signIn', { email, password });

      const pool = phrasePool(rng, 10);
      const steps = new Set(); // "scenario step" finished on either device
      const saved = new Set(); // phrases saved on either
      const removed = new Set(); // phrases a removal was asked for on either
      const actions = rng.int(60, 140);
      for (let i = 0; i < actions; i += 1) {
        const device = rng.pick(devices);
        const action = randomAction(rng, { pool, weights: { remove: 0.6 } });
        await device.call('act', action);
        if (action.about.kind === 'step') steps.add(`es:${action.about.scenario} ${action.about.step}`);
        if (action.about.kind === 'foundation') steps.add(`es:foundation:${action.about.id} done`);
        if (action.about.kind === 'save') saved.add(action.about.id);
        if (action.about.kind === 'remove') removed.add(action.about.id);
        // Now and then time passes, and now and then a device looks at the account again, as on coming back to the page.
        if (rng.bool(0.25)) await sleep(rng.int(1, 12));
        if (rng.bool(0.08)) await rng.pick(devices).call('refresh');
      }

      const [one, two] = await converge(devices);
      equal(one.learner, two.learner, 'the two devices hold different states');
      const account = await serverState(app, await tokenOf(first));
      equal(account.state, one.learner, 'the server holds a different state from the devices');

      for (const entry of steps) {
        const [key, flag] = entry.split(' ');
        check(one.learner.progress[key]?.[flag] === true, `the step "${entry}" was finished on a device and is not in the final state`);
      }
      for (const id of saved) {
        if (!removed.has(id)) check(id in one.learner.cards, `the phrase ${id} was saved, never removed, and is gone`);
      }
      for (const id of Object.keys(one.learner.cards)) check(saved.has(id), `the phrase ${id} is in the final state and was never saved`);

      const idle = await idleRequests(devices);
      equal(idle, [0, 0], 'a device kept talking to the server after everything was saved');
      note(`${actions} actions, ${Object.keys(one.learner.progress).length} progress keys, ${Object.keys(one.learner.cards).length} phrases, rev ${account.rev}`);
    } finally {
      await Promise.all(devices.map((device) => device.close().catch(() => {})));
      await app.close();
    }
  },
};
