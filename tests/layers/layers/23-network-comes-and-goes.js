import { openDevice } from '../device.js';
import { phrasePool, randomAction } from '../edits.js';
import { sleep } from '../harness.js';
import { startApp } from '../server-kit.js';
import { converge, idleRequests, serverState, tokenOf } from '../sync-kit.js';

/**
 * Three devices of one account, used while the network comes and goes: a device is cut off for
 * a while and goes on being used, the server answers some requests with an error, another
 * device is slow. Everything done while cut off has to arrive once the connection is back,
 * without anyone asking for it, and the three must then agree with the server. A device that
 * cannot reach the server must say so ('offline'), and must not hammer it.
 */
export default {
  id: 23,
  kind: 'sync',
  name: 'three devices with a network that comes and goes lose nothing and agree once it is back',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    const devices = [];
    try {
      const email = `${rng.word()}@example.com`;
      const password = `pw-${rng.string(14)}`;
      for (let i = 0; i < 3; i += 1) devices.push(await openDevice({ url: app.url }));
      await devices[0].call('signUp', { email, password, name: '' });
      await devices[1].call('signIn', { email, password });
      await devices[2].call('signIn', { email, password });

      const pool = phrasePool(rng, 10);
      const steps = new Set();
      const saved = new Set();
      const cut = [false, false, false];
      let outages = 0;
      let sawOffline = false;
      const actions = rng.int(70, 130);
      for (let i = 0; i < actions; i += 1) {
        const index = rng.int(0, 2);
        const device = devices[index];
        // The network changes under one of them now and then.
        if (rng.bool(0.12)) {
          const which = rng.int(0, 2);
          cut[which] = !cut[which];
          if (cut[which]) outages += 1;
          await devices[which].call('network', { offline: cut[which] });
        }
        if (rng.bool(0.06)) await devices[rng.int(0, 2)].call('network', { failNext: rng.int(1, 3) });
        if (rng.bool(0.06)) await devices[rng.int(0, 2)].call('network', { delay: rng.pick([0, 0, 15, 40]) });

        const action = randomAction(rng, { pool, weights: { remove: 0 } });
        await device.call('act', action);
        if (action.about.kind === 'step') steps.add(`es:${action.about.scenario} ${action.about.step}`);
        if (action.about.kind === 'foundation') steps.add(`es:foundation:${action.about.id} done`);
        if (action.about.kind === 'save') saved.add(action.about.id);
        if (rng.bool(0.3)) await sleep(rng.int(1, 15));

        // A device that is cut off and has something to send says that it is offline, and says it soon.
        if (cut[index] && !sawOffline && rng.bool(0.5)) {
          await sleep(60);
          const who = await device.call('account');
          check(who.status === 'in', 'a device that lost its connection was signed out');
          if (who.sync === 'offline') sawOffline = true;
        }
      }

      // While a device is cut off it may try again, but not without pause: a handful of tries in a second, not hundreds.
      const stuck = cut.findIndex(Boolean);
      if (stuck >= 0) {
        const before = (await devices[stuck].call('counts')).total;
        await sleep(600);
        const tries = (await devices[stuck].call('counts')).total - before;
        check(tries <= 40, `a device without a connection made ${tries} requests in 0.6 s`);
      }

      // The connection comes back for everyone. Nobody presses anything: the devices try again by themselves.
      for (const device of devices) await device.call('network', { offline: false, failNext: 0, delay: 0 });
      const states = await converge(devices);
      const account = await serverState(app, await tokenOf(devices[0]));
      for (const [index, held] of states.entries()) equal(held.learner, account.state, `device ${index} differs from the server after the connection came back`);
      for (const entry of steps) {
        const [key, flag] = entry.split(' ');
        check(account.state.progress[key]?.[flag] === true, `the step "${entry}" was finished (perhaps while cut off) and never reached the account`);
      }
      for (const id of saved) check(id in account.state.cards, `the phrase ${id} was saved (perhaps while cut off) and never reached the account`);
      for (const device of devices) equal((await device.call('account')).sync, 'saved', 'a device does not say that everything is saved');
      equal(await idleRequests(devices), [0, 0, 0], 'a device kept talking to the server after everything was saved');
      note(`${actions} actions, ${outages} outages${sawOffline ? ', "offline" was shown' : ''}; ${Object.keys(account.state.progress).length} progress keys, ${Object.keys(account.state.cards).length} phrases, rev ${account.rev}`);
    } finally {
      await Promise.all(devices.map((device) => device.close().catch(() => {})));
      await app.close();
    }
  },
};
