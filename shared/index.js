/**
 * Everything the server and the browser share: the languages, the beginner
 * foundations, the built-in situations, and the phrase comparison.
 */
import { lineIn } from './languages.js';

export * from './languages.js';
export * from './foundations.js';
export * from './scenarios.js';
export * from './compare.js';

/**
 * A situation as one learner sees it. Built-in situations store every line in
 * every language; this picks the language being learned and the language the
 * learner reads, and returns plain lines:
 *
 *   { id, who: 'them' | 'you', text, roman, meaning, tip }
 *
 * `tip` is null or a usage note as [kind, text] (see scenarios.js).
 * Situations written by the model (custom: true) already have this shape.
 */
export function forLearner(scenario, { learns, speaks }) {
  if (scenario.custom) {
    return { ...scenario, lines: scenario.lines.map((line, i) => ({ tip: null, roman: '', ...line, id: `${scenario.id}:${i}` })) };
  }
  return {
    ...scenario,
    lines: scenario.lines.map((line, i) => ({
      id: `${scenario.id}:${i}`,
      who: line.who,
      ...lineIn(line, learns),
      meaning: lineIn(line, speaks).text,
      tip: line.tips?.[learns] ?? null,
    })),
  };
}
