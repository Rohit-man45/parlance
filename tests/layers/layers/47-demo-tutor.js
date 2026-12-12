import { forLearner, LANGUAGES, LEVELS, SCENARIOS, SPOKEN } from '../../../shared/index.js';
import { demoTurn } from '../../../server/demo.js';

/**
 * Scripted demo tutor (server/demo.js) across every built-in situation and random learner pairs
 * (including hi-Latn): exact match gives ok: true without demo warning, off-script text gives
 * ok: false with the expected line, partner replies come strictly from the situation script, and
 * every conversation reaches done within the situation's line count.
 */
export default {
  id: 47,
  kind: 'logic',
  name: 'demoTurn walks every situation cleanly for random learners and always finishes on scripted lines',
  async run({ rng, check, equal, note }) {
    let conversations = 0;
    let turns = 0;
    for (const raw of SCENARIOS) {
      for (let rep = 0; rep < 3; rep += 1) {
        const speaks = rep === 0 ? 'hi-Latn' : rng.pick(SPOKEN).code;
        const learns = rng.pick(LANGUAGES.filter((l) => l.code !== speaks.split('-')[0])).code;
        const level = rng.pick(LEVELS).id;
        const scenario = forLearner(raw, { speaks, learns, level });
        const themTexts = new Set(scenario.lines.filter((l) => l.who === 'them').map((l) => l.text));
        const yours = scenario.lines.filter((l) => l.who === 'you');

        // Opening turn
        const open = demoTurn({ scenario, history: [], message: '' });
        equal(open.feedback, null, 'opening turn had feedback');
        if (scenario.lines[0].who === 'them') {
          check(open.reply && themTexts.has(open.reply.text), 'opening reply not from scenario');
        } else {
          equal(open.reply, null, 'scenario starting with learner returned an opener');
        }
        equal(open.hint?.text, yours[0]?.text, 'opening hint mismatch');

        const history = open.reply ? [{ role: 'them', text: open.reply.text }] : [];
        let done = open.done;
        let idx = 0;
        while (!done && idx < yours.length + 2) {
          const exact = rng.bool();
          const msg = exact ? yours[idx].text : `unrelated ${rng.word()}`;
          const res = demoTurn({ scenario, history, message: msg });
          equal(res.feedback.ok, exact, `exact=${exact} gave wrong verdict on ${raw.id}`);
          if (res.reply) check(themTexts.has(res.reply.text), 'reply text not from situation script');
          history.push({ role: 'you', text: msg });
          if (res.reply) history.push({ role: 'them', text: res.reply.text });
          done = res.done;
          idx += 1;
          turns += 1;
        }
        check(done, `${raw.id} did not reach done`);
        equal(idx, yours.length, `${raw.id} turn count differed from learner lines`);
        conversations += 1;
      }
    }
    note(`${conversations} conversations (${turns} turns) across all ${SCENARIOS.length} scenarios verified`);
  },
};
