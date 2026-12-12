import { DAY, openDevice } from '../device.js';
import { phrasePool, randomAction } from '../edits.js';
import { sleep } from '../harness.js';
import { startApp } from '../server-kit.js';
import { converge, idleRequests, serverState, tokenOf } from '../sync-kit.js';

/**
 * Devices whose clocks are wrong: an hour, three days, more than a year, ahead and behind. The
 * times they write decide which copy of a phrase is "the last", and a time too far ahead is
 * pulled back. Two clocks that pull the same time back to different places never agree, and a
 * device that keeps finding a difference keeps sending. So with every clock wrong the devices
 * must still end with the server's state, no time in it may be more than a day ahead of the
 * server, every step finished must be finished, and afterwards nobody may still be sending.
 */
export default {
  id: 24,
  kind: 'sync',
  name: 'devices with wrong clocks still end with the same state and then stop sending',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    const devices = [];
    try {
      const email = `${rng.word()}@example.com`;
      const password = `pw-${rng.string(14)}`;
      // Always one far ahead and one far behind; the third is whatever comes up.
      const skews = rng.shuffle([rng.pick([3 * DAY, 30 * DAY, 400 * DAY]), -rng.pick([3 * DAY, 30 * DAY, 400 * DAY]), rng.pick([0, 3_600_000, -3_600_000, 2 * DAY, -2 * DAY])]);
      for (const skew of skews) devices.push(await openDevice({ url: app.url, skew }));
      await devices[0].call('signUp', { email, password, name: '' });
      for (const device of devices.slice(1)) await device.call('signIn', { email, password });

      const pool = phrasePool(rng, 8);
      const steps = new Set();
      const actions = rng.int(50, 110);
      for (let i = 0; i < actions; i += 1) {
        const device = rng.pick(devices);
        const action = randomAction(rng, { pool, weights: { remove: 1 } });
        await device.call('act', action);
        if (action.about.kind === 'step') steps.add(`es:${action.about.scenario} ${action.about.step}`);
        if (rng.bool(0.25)) await sleep(rng.int(1, 10));
        if (rng.bool(0.1)) await rng.pick(devices).call('refresh');
      }

      const states = await converge(devices);
      const token = await tokenOf(devices[0]);
      const account = await serverState(app, token);
      for (const [index, held] of states.entries()) equal(held.learner, account.state, `device ${index} (clock off by ${skews[index] / DAY} days) differs from the server`);

      const latest = account.now + DAY;
      for (const card of Object.values(account.state.cards)) check(card.at <= latest, `a phrase says it changed at ${card.at}, more than a day after the server's ${account.now}`);
      for (const when of Object.values(account.state.gone)) check(when <= latest, 'a removal is dated more than a day after the server');
      check(account.state.profileAt <= latest, 'the profile is dated more than a day after the server');
      for (const entry of steps) {
        const [key, flag] = entry.split(' ');
        check(account.state.progress[key]?.[flag] === true, `the step "${entry}" was finished on a device and is not in the final state`);
      }

      equal(await idleRequests(devices), devices.map(() => 0), 'a device kept talking to the server after everything was saved');

      // One more change from each device, the wrong clocks still wrong: it is saved, everyone gets it, and it is quiet again.
      for (const device of devices) await device.call('act', randomAction(rng, { pool, weights: { remove: 0, step: 1, foundation: 0 } }));
      const again = await converge(devices);
      const after = await serverState(app, token);
      for (const held of again) equal(held.learner, after.state, 'after one more change a device differs from the server');
      equal(await idleRequests(devices), devices.map(() => 0), 'a device kept talking to the server after the last change was saved');

      const counts = await Promise.all(devices.map((device) => device.call('counts')));
      const puts = counts.reduce((sum, count) => sum + (count.requests['PUT /api/me/state'] ?? 0), 0);
      // A change costs one request, and a join that brings news one more: far fewer than a device that never agrees would make.
      check(puts <= (actions + devices.length) * 3 + 20, `${puts} saves for ${actions} actions: the devices kept sending`);
      note(`clocks off by ${skews.map((skew) => `${Math.round((skew / DAY) * 10) / 10}d`).join(', ')}; ${actions} actions, ${puts} saves, rev ${after.rev}`);
    } finally {
      await Promise.all(devices.map((device) => device.close().catch(() => {})));
      await app.close();
    }
  },
};
