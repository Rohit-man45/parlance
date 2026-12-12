import { LANGUAGES, SPOKEN } from '../../../shared/index.js';
import { openDevice } from '../device.js';
import { phrasePool, randomAction } from '../edits.js';

/**
 * Random sequences of store actions (setProfile, markStep, markFoundation, saveCard, gradeCard,
 * removeCard, resetEverything) on an isolated device, verified against an independent state
 * model of src/lib/store.js: progress under active learns, card presence & monotonic `at`,
 * removal tombstones cleared on re-save, valid non-same profile, and epoch increments on reset.
 */
export default {
  id: 38,
  kind: 'logic',
  name: 'random store action sequences match an independent model of profile, progress, cards, removals and epoch',
  async run({ rng, check, equal, note }) {
    const device = await openDevice({ url: 'http://127.0.0.1:9' });
    try {
      const pool = phrasePool(rng, 8);
      const init = (await device.call('state')).learner;
      const model = {
        epoch: init.epoch,
        profile: { ...init.profile },
        progress: {},
        cards: new Set(),
        gone: new Set(),
        lastAt: new Map(),
      };

      const steps = 90;
      for (let i = 0; i < steps; i += 1) {
        const action = randomAction(rng, { pool, weights: { step: 3, foundation: 1, save: 4, grade: 3, remove: 2, profile: 2, reset: 0.4 } });
        await device.call('act', action);
        const { kind } = action.about;

        if (kind === 'profile') {
          const patch = action.about.patch;
          const next = { ...model.profile };
          if ('speaks' in patch) next.speaks = patch.speaks;
          if ('learns' in patch) next.learns = patch.learns;
          if ('level' in patch) next.level = patch.level;
          if (next.speaks.split('-')[0] === next.learns) {
            if ('learns' in patch && !('speaks' in patch)) next.speaks = SPOKEN.find((l) => l.code.split('-')[0] !== next.learns).code;
            else next.learns = LANGUAGES.find((l) => l.code !== next.speaks.split('-')[0]).code;
          }
          model.profile = next;
        } else if (kind === 'step') {
          const key = `${model.profile.learns}:${action.about.scenario}`;
          model.progress[key] = { ...model.progress[key], [action.about.step]: true };
        } else if (kind === 'foundation') {
          const key = `${model.profile.learns}:foundation:${action.about.id}`;
          model.progress[key] = { ...model.progress[key], done: true };
        } else if (kind === 'save') {
          if (!model.cards.has(action.about.id)) {
            model.cards.add(action.about.id);
            model.gone.delete(action.about.id);
          }
        } else if (kind === 'remove') {
          if (model.cards.has(action.about.id)) {
            model.cards.delete(action.about.id);
            model.gone.add(action.about.id);
          }
        } else if (kind === 'reset') {
          model.epoch += 1;
          model.progress = {};
          model.cards.clear();
          model.gone.clear();
          model.lastAt.clear();
        }

        if (i % 5 === 4 || i === steps - 1) {
          const { learner } = await device.call('state');
          equal(learner.epoch, model.epoch, `step ${i}: epoch mismatch`);
          equal(learner.profile, model.profile, `step ${i}: profile mismatch`);
          check(learner.profile.speaks.split('-')[0] !== learner.profile.learns, 'profile learns language spoken');
          equal(learner.progress, model.progress, `step ${i}: progress mismatch`);
          equal(Object.keys(learner.cards).sort(), [...model.cards].sort(), `step ${i}: cards set mismatch`);
          equal(Object.keys(learner.gone).sort(), [...model.gone].sort(), `step ${i}: gone set mismatch`);
          for (const [id, card] of Object.entries(learner.cards)) {
            const prev = model.lastAt.get(id) ?? 0;
            check(card.at >= prev, `card ${id} timestamp went backwards`);
            model.lastAt.set(id, card.at);
          }
        }
      }
      note(`${steps} random store actions verified against model (final epoch ${model.epoch})`);
    } finally {
      await device.close();
    }
  },
};
