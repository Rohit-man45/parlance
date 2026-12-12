import { joinStates } from '../../../shared/state.js';
import { openDevice } from '../device.js';
import { phrasePool } from '../edits.js';

/**
 * The three semantic promises of shared/state.js on states produced by two real stores with
 * controlled, strictly ordered clocks: finished steps union without loss; a phrase edited on
 * both sides keeps the copy modified last; a removal beats older edits and loses to a newer
 * re-save.
 */
export default {
  id: 39,
  kind: 'logic',
  name: 'joining two real stores unions steps, keeps latest card edit, and orders removals against re-saves',
  async run({ rng, check, equal, note }) {
    const seed = await openDevice({ url: 'http://127.0.0.1:9' });
    const pool = phrasePool(rng, 8);
    // Start both devices from a shared seed containing half the pool.
    for (const card of pool.slice(0, 4)) await seed.call('act', { name: 'saveCard', args: [card] });
    const baseStorage = await seed.close();

    const a = await openDevice({ url: 'http://127.0.0.1:9', storage: baseStorage });
    const b = await openDevice({ url: 'http://127.0.0.1:9', storage: baseStorage });
    try {
      const steps = new Set();
      // Track the last decisive event for each card id: { kind: 'present', reps, side } | { kind: 'gone' }.
      const truth = new Map();
      const hasCard = [new Set(pool.slice(0, 4).map((c) => c.id)), new Set(pool.slice(0, 4).map((c) => c.id))];
      const repsOf = [new Map(pool.slice(0, 4).map((c) => [c.id, 0])), new Map(pool.slice(0, 4).map((c) => [c.id, 0]))];
      for (const c of pool.slice(0, 4)) truth.set(c.id, { kind: 'present', device: -1 });

      let clockOffset = 10_000;
      const tick = async (dev) => {
        clockOffset += 5000; // 5 s gap guarantees strict real-time ordering across the two workers
        await dev.call('clock', { skew: clockOffset });
      };

      const ops = 60;
      for (let i = 0; i < ops; i += 1) {
        const side = rng.int(0, 1);
        const dev = side === 0 ? a : b;
        await tick(dev);
        const roll = rng.pick(['step', 'save', 'grade', 'remove']);
        if (roll === 'step') {
          const sc = rng.pick(['cafe', 'hotel', 'doctor', 'work', 'friends']);
          const st = rng.pick(['listen', 'speak', 'roleplay']);
          await dev.call('act', { name: 'markStep', args: [sc, st] });
          steps.add(`es:${sc} ${st}`);
        } else if (roll === 'save') {
          const phrase = rng.pick(pool);
          await dev.call('act', { name: 'saveCard', args: [phrase] });
          if (!hasCard[side].has(phrase.id)) {
            hasCard[side].add(phrase.id);
            repsOf[side].set(phrase.id, 0);
            truth.set(phrase.id, { kind: 'present', device: side, reps: 0 });
          }
        } else if (roll === 'grade') {
          const phrase = rng.pick(pool);
          const grade = rng.pick(['again', 'good', 'easy']);
          await dev.call('act', { name: 'gradeCard', args: [phrase.id, grade] });
          if (hasCard[side].has(phrase.id)) {
            const nextReps = grade === 'again' ? 0 : (repsOf[side].get(phrase.id) ?? 0) + 1;
            repsOf[side].set(phrase.id, nextReps);
            truth.set(phrase.id, { kind: 'present', device: side, reps: nextReps });
          }
        } else {
          const phrase = rng.pick(pool);
          await dev.call('act', { name: 'removeCard', args: [phrase.id] });
          if (hasCard[side].has(phrase.id)) {
            hasCard[side].delete(phrase.id);
            repsOf[side].delete(phrase.id);
            truth.set(phrase.id, { kind: 'gone', device: side });
          }
        }
      }

      const [sa, sb] = await Promise.all([a.call('state'), b.call('state')]);
      const joined = joinStates(sa.learner, sb.learner);
      equal(joined, joinStates(sb.learner, sa.learner), 'real-store join not commutative');

      for (const entry of steps) {
        const [k, f] = entry.split(' ');
        check(joined.progress[k]?.[f] === true, `finished step "${entry}" lost in join`);
      }
      for (const [id, expected] of truth.entries()) {
        if (expected.kind === 'gone') {
          equal(Object.hasOwn(joined.cards, id), false, `card ${id} survived a later removal`);
          check(Object.hasOwn(joined.gone, id), `removal tombstone missing for ${id}`);
        } else {
          check(Object.hasOwn(joined.cards, id), `card ${id} missing after save/grade`);
          if (expected.device !== -1) {
            equal(joined.cards[id].reps, expected.reps, `card ${id} did not keep the latest side's schedule`);
          }
        }
      }
      note(`${ops} strictly ordered dual-store events verified against independent truth table`);
    } finally {
      await Promise.all([a.close(), b.close()]);
    }
  },
};
