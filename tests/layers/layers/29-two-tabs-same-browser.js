import { openDevice } from '../device.js';
import { phrasePool, randomAction } from '../edits.js';
import { startApp } from '../server-kit.js';

/**
 * Two tabs of the same browser share localStorage via the 'storage' event: concurrent edits
 * across tabs join cleanly without overwriting each other or causing endless write-back loops,
 * resets propagate across tabs, and signing in or out in one tab causes the other to reload.
 */
export default {
  id: 29,
  kind: 'sync',
  name: 'two tabs sharing localStorage join concurrent edits without losing work and reload on session change',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    const tabs = [];
    try {
      const t1 = await openDevice({ url: app.url });
      const t2 = await openDevice({ url: app.url });
      tabs.push(t1, t2);
      const pool = phrasePool(rng, 10);

      // Relay storage updates from src -> dst, then dst -> src if dst wrote back (verify it stops in <= 2 hops).
      const relay = async (src, dst) => {
        let hops = 0;
        let from = src;
        let to = dst;
        while (hops < 5) {
          const val = (await from.call('storage'))['parlance:v2'] ?? null;
          const before = (await to.call('storage'))['parlance:v2'] ?? null;
          await to.call('fireStorage', { key: 'parlance:v2', newValue: val });
          const after = (await to.call('storage'))['parlance:v2'] ?? null;
          hops += 1;
          if (after === val || after === before) break;
          [from, to] = [to, from];
        }
        check(hops < 5, 'two tabs ping-ponged localStorage writes without stopping');
      };

      const steps = new Set();
      const saved = new Set();
      const rounds = rng.int(20, 35);
      for (let i = 0; i < rounds; i += 1) {
        // Both tabs edit before either hears from the other.
        const a1 = randomAction(rng, { pool, weights: { remove: 0 } });
        const a2 = randomAction(rng, { pool, weights: { remove: 0 } });
        await t1.call('act', a1);
        await t2.call('act', a2);
        for (const a of [a1, a2]) {
          if (a.about.kind === 'step') steps.add(`es:${a.about.scenario} ${a.about.step}`);
          if (a.about.kind === 'foundation') steps.add(`es:foundation:${a.about.id} done`);
          if (a.about.kind === 'save') saved.add(a.about.id);
        }
        if (rng.bool()) await relay(t1, t2);
        else await relay(t2, t1);
      }

      await relay(t1, t2);
      await relay(t2, t1);
      const [s1, s2] = await Promise.all([t1.call('state'), t2.call('state')]);
      equal(s1.learner, s2.learner, 'the two tabs disagree after storage relay');
      for (const entry of steps) {
        const [key, flag] = entry.split(' ');
        check(s1.learner.progress[key]?.[flag] === true, `tab edit "${entry}" was clobbered`);
      }
      for (const id of saved) check(id in s1.learner.cards, `saved card ${id} was clobbered between tabs`);

      // Reset in tab 1 propagates to tab 2.
      await t1.call('act', { name: 'resetEverything', args: [] });
      await relay(t1, t2);
      equal((await t2.call('state')).learner.progress, {}, 'reset in tab 1 did not clear tab 2');

      // Signing in on tab 1 fires 'parlance:session' -> tab 2 calls location.reload().
      const email = `tabs.${rng.word()}@example.com`;
      const password = `pw-${rng.string(12)}`;
      await t1.call('signUp', { email, password, name: '' });
      const sess = (await t1.call('storage'))['parlance:session'];
      equal(await t2.call('reloads'), 0, 'tab 2 reloaded before session changed');
      await t2.call('fireStorage', { key: 'parlance:session', newValue: sess });
      equal(await t2.call('reloads'), 1, 'tab 2 did not reload when tab 1 signed in');

      note(`${rounds} concurrent dual-tab rounds joined cleanly, reset + session-change reload verified`);
    } finally {
      await Promise.all(tabs.map((t) => t.close().catch(() => {})));
      await app.close();
    }
  },
};
