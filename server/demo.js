/**
 * The tutor used when no language model is connected.
 *
 * It does not understand anything. It walks through the situation's script:
 * the learner's answer is compared with the model phrase for that step
 * (shared/compare.js), and the other person's next scripted line is the reply.
 * It returns the same shape as the real tutor, so the app does not care which
 * one answered, and it says plainly that it is a demo.
 */
import { matches } from '../shared/index.js';

export const DEMO_NOTE =
  'Demo mode compares your answer with the model phrase, so other correct answers are not recognised. Connect a language model for real corrections.';

const say = (line) => (line ? { text: line.text, roman: line.roman, meaning: line.meaning } : null);

export function demoTurn({ scenario, history, message }) {
  const { lines } = scenario;
  const yours = lines.filter((line) => line.who === 'you');

  // Opening: only return a partner line when the other person actually speaks first.
  if (!message) {
    const opener = lines[0]?.who === 'them' ? lines[0] : null;
    return { feedback: null, reply: say(opener), hint: say(yours[0]), done: yours.length === 0 };
  }

  if (yours.length === 0) return { feedback: null, reply: null, hint: null, done: true };
  const step = Math.min(history.filter((m) => m.role === 'you').length, yours.length - 1);
  const expected = yours[step];
  const ok = matches(message, expected.text);
  const reply = lines.slice(lines.indexOf(expected) + 1).find((line) => line.who === 'them') ?? null;
  const next = yours[step + 1] ?? null;

  return {
    feedback: { ok, corrected: ok ? message : expected.text, note: ok ? '' : DEMO_NOTE },
    reply: say(reply),
    hint: say(next),
    done: !next,
  };
}
