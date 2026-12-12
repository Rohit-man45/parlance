import { normalise } from '../../../shared/compare.js';
import { scoreOf, tidyAsk, tidyPhrase, tidyRecap, tidySay } from '../../../server/tutor.js';

/**
 * Output tidying functions in server/tutor.js (tidyPhrase, tidyAsk, tidySay, tidyRecap):
 * strip markup and delimiter tags, drop Latin-script romanizations on Latin-script phrases,
 * deduplicate normalized examples/alternatives, cap counts, only keep real note source ids,
 * quote only real turns in recap fixes, and stay idempotent on a second tidy.
 */
export default {
  id: 46,
  kind: 'logic',
  name: 'tutor output tidiers strip markup, keep romanization script-accurate, deduplicate and stay idempotent',
  async run({ rng, check, equal, note }) {
    const scripts = [
      { text: 'Hola **amigo**', roman: 'Hola amigo', latin: true },
      { text: 'こんにちは `世界`', roman: 'Konnichiwa sekai', latin: false },
      { text: 'नमस्ते **दोस्त**', roman: 'Namaste dost', latin: false },
      { text: 'ありがとう', roman: 'ありがとう', latin: false, badRoman: true },
    ];
    const randPhrase = () => {
      const s = rng.pick(scripts);
      return { text: `${s.text} ${rng.word(2, 5)}`, roman: s.roman, meaning: `Meaning **${rng.word()}** \`x\`` };
    };

    for (let i = 0; i < 120; i += 1) {
      const p = randPhrase();
      const t1 = tidyPhrase(p);
      equal(tidyPhrase(t1), t1, 'tidyPhrase not idempotent');
      check(!t1.text.includes('**') && !t1.text.includes('`'), 'markup leaked in tidyPhrase.text');
      check(!t1.meaning.includes('**') && !t1.meaning.includes('`'), 'markup leaked in tidyPhrase.meaning');
      if (/^[A-Za-z0-9\s]+$/.test(t1.text)) equal(t1.roman, '', 'Latin phrase kept romanization');
      if (p.roman === 'ありがとう') equal(t1.roman, '', 'non-Latin romanization was kept');

      // tidyAsk
      const dup = randPhrase();
      const notes = [{ id: 'es-ser-estar', title: 'ser · estar', text: 'note' }];
      const askIn = {
        answer: `Answer **here** <learner>x</learner> ${rng.word()}`,
        examples: [dup, { ...dup, text: dup.text.toUpperCase() }, randPhrase(), randPhrase(), randPhrase(), randPhrase()],
        tip: `Tip \`ok\` ${rng.word()}`,
        sources: ['es-ser-estar', 'fake-id', 'es-ser-estar'],
      };
      const ask = tidyAsk(askIn, notes);
      check(ask.examples.length <= 4, 'tidyAsk exceeded 4 examples');
      const seenEx = new Set(ask.examples.map((e) => normalise(e.text)));
      equal(seenEx.size, ask.examples.length, 'tidyAsk kept duplicate examples');
      check(ask.sources.every((s) => s.id === 'es-ser-estar'), 'tidyAsk kept invented source id');
      equal(ask.sources.length, 1, 'tidyAsk duplicated source id');

      // tidySay
      const main = randPhrase();
      const say = tidySay({
        phrase: main,
        literal: 'Literal **word**',
        note: 'Note `tip`',
        alternatives: [main, randPhrase(), randPhrase(), randPhrase()],
      });
      check(say.alternatives.length <= 2, 'tidySay exceeded 2 alternatives');
      check(!say.alternatives.some((a) => normalise(a.text) === normalise(say.phrase.text)), 'tidySay kept main phrase in alternatives');

      // tidyRecap quotes real turns only
      const turns = [
        { said: 'Yo querer cafe', corrected: 'Quiero café', ok: false },
        { said: 'Gracias', corrected: '', ok: true },
        { said: 'La cuenta', corrected: 'La cuenta, por favor', ok: false },
      ];
      const recap = tidyRecap(
        {
          summary: 'Good **work**.',
          strengths: ['Polite', 'Clear', 'Extra dropped'],
          fixes: [
            { turn: 1, why: 'Conjugate **querer**.' },
            { turn: 2, why: 'Should be ignored because turn 2 was ok' },
            { turn: 99, why: 'Out of range' },
          ],
          next: rng.bool() ? randPhrase() : null,
        },
        turns,
      );
      equal(scoreOf(turns), { ok: 1, total: 3 }, 'recap score wrong');
      check(recap.strengths.length <= 2, 'recap kept >2 strengths');
      check(recap.fixes.every((f) => turns.some((t) => !t.ok && t.said === f.said && t.corrected === f.better)), 'recap quoted a turn that was not an error');
    }
    note('120 randomized tidyPhrase / tidyAsk / tidySay / tidyRecap cycles verified');
  },
};
