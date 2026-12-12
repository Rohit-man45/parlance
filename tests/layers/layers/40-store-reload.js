import { cleanState } from '../../../shared/state.js';
import { openDevice } from '../device.js';
import { phrasePool, randomAction } from '../edits.js';

/**
 * Store persistence and hostile localStorage resilience: normal actions survive close + reload
 * identically; corrupted, truncated, wrong-type, or huge 'parlance:v2' values never crash
 * startup and always boot into a canonical clean state; and a QuotaExceededError on writes does
 * not break in-memory store operations.
 */
export default {
  id: 40,
  kind: 'logic',
  name: 'store survives reloads identically, boots cleanly from hostile localStorage, and works when writes throw',
  async run({ rng, check, equal, note }) {
    const pool = phrasePool(rng, 8);
    // 1) Round-trip reload across random actions.
    let d1 = await openDevice({ url: 'http://127.0.0.1:9' });
    let saved = null;
    let before = null;
    try {
      for (let i = 0; i < 35; i += 1) {
        await d1.call('act', randomAction(rng, { pool, weights: { remove: 1, profile: 1, reset: 0.2 } }));
      }
      await d1.call('act', { name: 'setCustom', args: [{ id: 'custom', custom: true, title: 'My Scene', lines: [{ who: 'them', text: 'Hola', meaning: 'Hi' }] }] });
      before = await d1.call('state');
      saved = await d1.close();
      d1 = null;
    } finally {
      if (d1) await d1.close();
    }

    const d2 = await openDevice({ url: 'http://127.0.0.1:9', storage: saved });
    try {
      equal(await d2.call('state'), before, 'reloaded store state differed from before close');
    } finally {
      await d2.close();
    }

    // 2) Hostile localStorage payloads.
    const hostile = [
      '{truncated',
      '',
      'null',
      '42',
      '"hello"',
      '[1,2,3]',
      JSON.stringify(rng.json(4)),
      JSON.stringify({ epoch: 'bad', profile: { speaks: 'es', learns: 'es', level: 'A2' }, cards: { __proto__: { text: 'x' }, ok: { text: '   ' } }, owner: 123, custom: 'bad' }),
      JSON.stringify({ cards: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, { text: `t${i}`, at: 1e15 }])) }),
    ];
    for (const raw of hostile) {
      const dev = await openDevice({ url: 'http://127.0.0.1:9', storage: { 'parlance:v2': raw } });
      try {
        const st = await dev.call('state');
        equal(cleanState(st.learner, Date.now(), undefined, Infinity), st.learner, `hostile storage did not boot clean: ${raw.slice(0, 60)}`);
        await dev.call('act', { name: 'markStep', args: ['cafe', 'listen'] });
        check((await dev.call('state')).learner.progress[`${st.learner.profile.learns}:cafe`]?.listen === true, 'action failed after hostile boot');
      } finally {
        await dev.close();
      }
    }

    // 3) Broken localStorage (throws QuotaExceededError on setItem): in-memory actions still work.
    const mem = await openDevice({ url: 'http://127.0.0.1:9' });
    try {
      await mem.call('breakStorage', { broken: true });
      await mem.call('act', { name: 'markStep', args: ['hotel', 'roleplay'] });
      await mem.call('act', { name: 'saveCard', args: [pool[0]] });
      const st = await mem.call('state');
      check(st.learner.progress['es:hotel']?.roleplay === true, 'markStep failed when storage threw');
      check(pool[0].id in st.learner.cards, 'saveCard failed when storage threw');
    } finally {
      await mem.close();
    }
    note(`reload round-trip + ${hostile.length} hostile storage payloads + throwing storage verified`);
  },
};
