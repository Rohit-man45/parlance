/**
 * A short memory of recent tutor calls: which task it was, whose key paid for
 * it, how long it took, how many tokens it used, and whether the model had to
 * be asked again. GET /api/trace returns it, so a developer can see cost and
 * reliability instead of guessing.
 *
 * Each entry has `task` ('turn' | 'scenario' | 'ask' | 'say' | 'recap' |
 * 'check') and `source` ('server' = the server's own key, 'browser' = a key
 * sent with the request, 'demo' = no model). An 'ask' entry also has `notes`:
 * the ids of the course notes that were found for the question (retrieve.js),
 * [] when there were none. An entry never holds a key, and it holds nothing
 * the learner wrote.
 * Kept in memory only; it resets when the server restarts.
 */
const LIMIT = 40;
let calls = [];
let count = 0;

export function record(entry) {
  const saved = { id: ++count, at: new Date().toISOString(), ...entry };
  calls = [saved, ...calls].slice(0, LIMIT);
  return saved;
}

export const recent = () => calls;

export function totals() {
  const done = calls.filter((c) => c.ok);
  const timed = done.filter((c) => !c.cached); // an answer from the cache took no model time, so it stays out of the average
  const sum = (list, pick) => list.reduce((n, c) => n + pick(c), 0);
  return {
    calls: calls.length,
    failed: calls.length - done.length,
    cached: done.length - timed.length,
    repairs: sum(done, (c) => c.repairs),
    averageMs: timed.length ? Math.round(sum(timed, (c) => c.ms) / timed.length) : 0,
    tokens: { input: sum(done, (c) => c.tokens.input), output: sum(done, (c) => c.tokens.output) },
  };
}

export function resetTrace() {
  calls = [];
  count = 0;
}
