/**
 * What a learner does, drawn at random: the actions of src/lib/store.js with
 * arguments like the ones the pages pass. Shared by the layers that drive a
 * store or a simulated device.
 */
import { FOUNDATIONS, LANGUAGES, LEVELS, SCENARIOS, SPOKEN } from '../../shared/index.js';

export const STEPS = ['listen', 'speak', 'roleplay'];
export const GRADES = ['again', 'good', 'easy'];

/**
 * A small pool of phrases to save, grade and remove. It is small on purpose: devices that draw
 * from the same pool meet on the same phrases, which is where the joins are decided.
 */
export function phrasePool(rng, size = 10, lang = 'es') {
  const locale = LANGUAGES.find((l) => l.code === lang).locale;
  return Array.from({ length: size }, (_, index) => {
    const text = `${rng.word(3, 8)} ${rng.word(2, 7)}`;
    return {
      // The three shapes of id the app makes: a line of a situation, a first word, a phrase the tutor wrote.
      id: index % 3 === 0 ? `${lang}:${rng.pick(SCENARIOS).id}:${rng.int(0, 5)}:${index}` : index % 3 === 1 ? `${lang}:words:${rng.word()}${index}` : `${lang}:ai:${text}`,
      lang,
      locale,
      text,
      roman: rng.bool(0.3) ? rng.word(4, 10) : '',
      meaning: `${rng.word(3, 8)} ${rng.word(2, 6)}`,
      from: rng.pick(['Café', 'First words', 'AI tutor', '']),
    };
  });
}

/**
 * One action: { name, args, about }. `about` says what it touches, for the layer's own notes:
 * { kind: 'step' | 'foundation' | 'save' | 'grade' | 'remove' | 'profile' | 'reset', ... }.
 * `weights` gives each kind its share; a kind with weight 0 never comes up.
 */
export function randomAction(rng, { pool, weights = {} }) {
  const share = { step: 4, foundation: 1, save: 4, grade: 3, remove: 1, profile: 0, reset: 0, ...weights };
  const total = Object.values(share).reduce((sum, weight) => sum + weight, 0);
  let roll = rng.next() * total;
  const kind = Object.keys(share).find((name) => (roll -= share[name]) < 0) ?? 'step';

  if (kind === 'step') {
    const scenario = rng.pick(SCENARIOS).id;
    const step = rng.pick(STEPS);
    return { name: 'markStep', args: [scenario, step], about: { kind, scenario, step } };
  }
  if (kind === 'foundation') {
    const id = rng.pick(FOUNDATIONS).id;
    return { name: 'markFoundation', args: [id], about: { kind, id } };
  }
  if (kind === 'save') {
    const phrase = rng.pick(pool);
    return { name: 'saveCard', args: [phrase], about: { kind, id: phrase.id } };
  }
  if (kind === 'grade') {
    const phrase = rng.pick(pool);
    const grade = rng.pick(GRADES);
    return { name: 'gradeCard', args: [phrase.id, grade], about: { kind, id: phrase.id, grade } };
  }
  if (kind === 'remove') {
    const phrase = rng.pick(pool);
    return { name: 'removeCard', args: [phrase.id], about: { kind, id: phrase.id } };
  }
  if (kind === 'profile') {
    const patch = rng.pick([{ speaks: rng.pick(SPOKEN).code }, { learns: rng.pick(LANGUAGES).code }, { level: rng.pick(LEVELS).id }]);
    return { name: 'setProfile', args: [patch], about: { kind, patch } };
  }
  return { name: 'resetEverything', args: [], about: { kind: 'reset' } };
}

/** A state with its times taken out: what was done, without when. Two runs of the same actions agree on this. */
export function withoutTimes(state) {
  return {
    epoch: state.epoch,
    profile: state.profile,
    progress: state.progress,
    cards: Object.fromEntries(Object.entries(state.cards).map(([id, { at: _at, due: _due, ...card }]) => [id, card])),
    gone: Object.keys(state.gone).sort(),
  };
}
