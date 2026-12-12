import { cleanState, LIMITS, STATE_BYTES, validLearns, validLevel, validSpeaks } from '../../../shared/state.js';
import { BASE_NOW } from '../kit-31-45.js';

/**
 * cleanState accepts arbitrary JSON garbage without throwing, always produces the 6 canonical
 * fields with sorted keys, valid profile, bounded sizes under STATE_BYTES, idempotence on a
 * second clean, and zero Object.prototype pollution — even at the worst-case 3-byte UTF-8 budget.
 */
export default {
  id: 34,
  kind: 'logic',
  name: 'cleanState turns any JSON garbage and worst-case states into canonical bounded objects under STATE_BYTES',
  async run({ rng, check, equal, note }) {
    for (let i = 0; i < 300; i += 1) {
      const raw = rng.json(4);
      const clean = cleanState(raw, BASE_NOW);
      equal(Object.keys(clean).sort(), ['cards', 'epoch', 'gone', 'profile', 'profileAt', 'progress'], 'wrong top-level keys');
      equal(cleanState(clean, BASE_NOW), clean, `cleanState not idempotent on sample ${i}`);
      check(validSpeaks(clean.profile.speaks), 'invalid speaks');
      check(validLearns(clean.profile.learns), 'invalid learns');
      check(validLevel(clean.profile.level), 'invalid level');
      check(clean.profile.speaks.split('-')[0] !== clean.profile.learns, 'profile learns language already spoken');
      check(Object.keys(clean.cards).length <= LIMITS.cards, 'cards over limit');
      check(Object.keys(clean.gone).length <= LIMITS.gone, 'gone over limit');
      check(Object.keys(clean.progress).length <= LIMITS.progress, 'progress over limit');
      check(Buffer.byteLength(JSON.stringify({ state: clean })) < STATE_BYTES, 'clean state over STATE_BYTES');
    }

    // Worst-case 3-byte UTF-8 state filling all three budgets simultaneously.
    const cards = {};
    for (let i = 0; i < 250; i += 1) {
      const id = `ja:ai:${i}:${'漢'.repeat(100)}`;
      cards[id] = { text: 'あ'.repeat(LIMITS.text), roman: 'a'.repeat(LIMITS.roman), meaning: 'い'.repeat(LIMITS.meaning), from: 'う'.repeat(LIMITS.from), at: BASE_NOW - i };
    }
    const gone = {};
    for (let i = 0; i < 100; i += 1) gone[`ja:rm:${i}:${'漢'.repeat(400)}`] = BASE_NOW - i;
    const progress = {};
    for (let i = 0; i < LIMITS.progress + 100; i += 1) progress[`es:scene_${i}`] = { listen: true, speak: true, roleplay: true, done: true };
    const worst = cleanState({ epoch: 1e9, profileAt: BASE_NOW, progress, cards, gone }, BASE_NOW);
    const bytes = Buffer.byteLength(JSON.stringify({ state: worst }));
    check(bytes < STATE_BYTES, `worst-case 3-byte UTF-8 state (${bytes} B) exceeded STATE_BYTES (${STATE_BYTES})`);
    equal(cleanState(worst, BASE_NOW), worst, 'worst-case state not idempotent');
    equal(Object.keys(Object.prototype), [], 'Object.prototype polluted');
    note(`300 random JSON trees + worst-case 3-byte state (${(bytes / 1e6).toFixed(2)} MB < ${(STATE_BYTES / 1e6).toFixed(1)} MB)`);
  },
};
