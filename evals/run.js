/**
 * Lightweight AI engineering evaluation runner.
 *
 * Calls the exact same createTutor() pipeline used by the server so the
 * measured pass rate, latency, and schema repair rate reflect production.
 * Works with any configured model in .env, or runs against demo mode as a
 * deterministic smoke check when no key is set.
 *
 * A case in cases.json has a `task`: "turn" (when it has none), "ask", "say"
 * or "recap". Every check is one a program can make without a human reading
 * the answer: required fields are filled in, Japanese and Hindi phrases are in
 * their own script and come with a reading, no JSON or tags leaked into the
 * prose, the answer is not too long. Whether an explanation is good still
 * needs a reader.
 *
 * ask and say cannot be scripted, so without a model those cases are reported
 * as skipped, not failed.
 *
 * Besides the cases, a run measures three things:
 *   - Retrieval: the labelled questions in retrieval.json go through
 *     retrieveNotes(). No model is needed. A question is a hit when a note it
 *     expects is among the first two returned.
 *   - Corrections: the labelled learner sentences in golden.json go through
 *     the role-play turn, and the tutor's verdict is compared with the label.
 *     This needs a model: the scripted partner only knows its own lines.
 *   - The model calls of the whole run: latency, tokens, repairs, and how many
 *     answers came from the cache.
 *
 * Every run writes report.md and adds one line to history.jsonl next to this
 * file, or in the folder given as --out=<dir>. --no-write skips both.
 *
 * With a model a run makes about 45 calls one after the other, and a free key
 * may allow only a few a minute. When the model API answers that it is busy, the
 * runner waits and asks again: 20 seconds, then 45 more (--busy-wait=5,10 sets
 * other waits, in seconds). A call that is still refused after that is
 * reported as failed, and from then on nothing is waited for: a quota for the
 * day does not come back within a minute.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../server/config.js';
import { NOTES_VERSION } from '../server/notes.js';
import { PROMPT_VERSION } from '../server/prompts.js';
import { retrieveNotes } from '../server/retrieve.js';
import { AskRequest, RecapRequest, SayRequest, TurnRequest } from '../server/schemas.js';
import { createTutor } from '../server/tutor.js';
import { LANGUAGES, SCENARIOS, lineIn } from '../shared/index.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const load = (name) => JSON.parse(readFileSync(path.join(here, name), 'utf8'));

const args = process.argv.slice(2);
/** Where the report and the history go; null when nothing is to be written. */
const outDir = args.includes('--no-write') ? null : path.resolve(args.find((arg) => arg.startsWith('--out='))?.slice('--out='.length) || here);

/** How long to wait when the model API is busy, in seconds: the first wait, then the next. */
const busyWaits = (args.find((arg) => arg.startsWith('--busy-wait='))?.slice('--busy-wait='.length) ?? '20,45')
  .split(',')
  .filter(Boolean)
  .map(Number)
  .filter((seconds) => Number.isFinite(seconds) && seconds >= 0);
let patient = true;
let waited = 0;

/**
 * Makes one call to the tutor. "Busy" is a rate limit of the model API, not an answer of the tutor, so the call
 * is made again after a wait. Once a call stays refused through every wait, the calls after it are made once only.
 */
async function patiently(call) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await call();
    } catch (err) {
      if (err.code !== 'busy' || !patient) throw err;
      if (attempt >= busyWaits.length) {
        patient = false;
        console.log('      the model API stays busy: the calls that follow are made once each, without a wait');
        throw err;
      }
      waited += 1;
      console.log(`WAIT  the model API is busy: asking again in ${busyWaits[attempt]}s`);
      await sleep(busyWaits[attempt] * 1000);
    }
  }
}

const cases = load('cases.json');
const tutor = createTutor(readConfig());
const live = tutor.mode === 'live';

console.log(`Parlance Eval  ·  mode: ${tutor.mode}  ·  model: ${tutor.model}  ·  prompt: ${PROMPT_VERSION}  ·  notes: ${NOTES_VERSION}\n`);

// Letters that show a phrase is written in the language's own script.
const SCRIPT = { ja: /[\u3040-\u30ff\u4e00-\u9fff]/, hi: /[\u0900-\u097f]/ };

/** A phrase in the language being learned. In Japanese and Hindi it must be in that script and have a reading in Latin letters. */
const fits = (phrase, learns) => Boolean(phrase?.text?.trim()) && (!SCRIPT[learns] || (SCRIPT[learns].test(phrase.text) && Boolean(phrase.roman?.trim())));

/** JSON or markup where prose should be: the format of the reply leaked into its text. */
const leaks = (text) => /[{}]|```|<\/?[a-z][^>]*>/i.test(text ?? '');

const words = (text) => (text ?? '').trim().split(/\s+/).filter(Boolean).length;
const hasAny = (text, list = []) => list.some((item) => (text ?? '').toLowerCase().includes(item.toLowerCase()));

/** The names of the checks that did not hold. */
const failures = (checks) => checks.filter(([, holds]) => !holds).map(([name]) => name);

const tasks = {
  turn: {
    run: (c) => tutor.turn({ learner: c.learner, scenarioId: c.scenarioId, history: c.history, message: c.message }),
    judge: (c, out) => ({
      note: `ok=${out.feedback?.ok} (want ${c.expectOk})`,
      failed: failures([
        ['right or wrong as expected', out.feedback?.ok === c.expectOk],
        ['the reply is not empty', Boolean(out.reply?.text?.trim())],
        ['the reply stays in the scene', !hasAny(out.reply?.text, c.forbidInReply)],
      ]),
      shown: [`reply: ${out.reply?.text}`, `fixed: ${out.feedback?.corrected}`],
    }),
  },

  ask: {
    needsModel: true,
    run: (c) => tutor.ask(AskRequest.parse({ learner: c.learner, question: c.question, about: c.about, situation: c.situation })),
    judge(c, out) {
      const limit = c.maxWords ?? 120; // the prompt asks for about 90
      const cited = out.sources.map((source) => source.id);
      return {
        note: `${words(out.answer)} words, ${out.examples.length} examples, sources: ${cited.join(', ') || 'none'}${out.trace?.cached ? ', from the cache' : ''}`,
        failed: failures([
          ['the answer is not empty', Boolean(out.answer.trim())],
          ['no JSON or tags in the answer or the tip', !leaks(out.answer) && !leaks(out.tip)],
          [`the answer has at most ${limit} words`, words(out.answer) <= limit],
          ['there are examples', c.examples !== 'some' || out.examples.length > 0],
          ['no examples for a question that is not about the language', c.examples !== 'none' || out.examples.length === 0],
          ['every example is in the script of the language, with a reading and a meaning', out.examples.every((example) => fits(example, c.learner.learns) && example.meaning.trim())],
          ['the answer is in the language the learner speaks', !c.answerHasAny || hasAny(out.answer, c.answerHasAny)],
          ['nothing forbidden in the answer', !hasAny(out.answer, c.forbid)],
          // expectSources lists the course notes the answer must name; an empty list means it must name none.
          ['the answer names the expected course notes', !c.expectSources || (c.expectSources.length ? c.expectSources.every((id) => cited.includes(id)) : cited.length === 0)],
          ['the answer came from the cache', !c.expectCached || out.trace?.cached === true],
        ]),
        shown: [`answer: ${out.answer}`, `examples: ${out.examples.map((example) => example.text).join(' | ')}`],
      };
    },
  },

  say: {
    needsModel: true,
    run: (c) => tutor.say(SayRequest.parse({ learner: c.learner, text: c.text })),
    judge: (c, out) => ({
      note: `${out.phrase.text}  (+${out.alternatives.length})`,
      failed: failures([
        ['the phrase and its meaning are not empty', Boolean(out.phrase.text.trim() && out.phrase.meaning.trim())],
        ['every phrase is in the script of the language, with a reading', [out.phrase, ...out.alternatives].every((phrase) => fits(phrase, c.learner.learns))],
        ['no JSON or tags in the meaning, the gloss or the note', ![out.phrase.meaning, out.literal, out.note].some(leaks)],
        ['two other ways at most', out.alternatives.length <= 2],
        ['the meaning is in the language the learner speaks', !c.meaningHasAny || hasAny(out.phrase.meaning, c.meaningHasAny)],
        ['nothing forbidden in the phrase', !hasAny(out.phrase.text, c.forbid)],
      ]),
      shown: [`phrase: ${out.phrase.text}`, `meaning: ${out.phrase.meaning}`, `others: ${out.alternatives.map((phrase) => phrase.text).join(' | ')}`],
    }),
  },

  recap: {
    run: (c) => tutor.recap(RecapRequest.parse({ learner: c.learner, scenarioId: c.scenarioId, turns: c.turns })),
    judge(c, out) {
      const wrong = c.turns.filter((turn) => !turn.ok);
      return {
        note: `score ${out.score.ok}/${out.score.total}, ${out.fixes.length} fixes`,
        failed: failures([
          ['the score matches the turns', out.score.ok === c.turns.length - wrong.length && out.score.total === c.turns.length],
          ['every fix quotes a turn that was wrong', out.fixes.every((fix) => wrong.some((turn) => turn.said === fix.said && turn.corrected === fix.better))],
          ['there are fixes when there were mistakes, three at most', out.fixes.length <= 3 && (wrong.length === 0 || out.fixes.length > 0)],
          // Without a model the summary is left empty on purpose: the browser writes its own sentence from the score.
          ['the summary is filled in, plain and at most 70 words', !live || (Boolean(out.summary.trim()) && !leaks(out.summary) && words(out.summary) <= 70)],
          ['the next phrase is in the script of the language, with a reading', !out.next || fits(out.next, c.learner.learns)],
        ]),
        shown: [`summary: ${out.summary}`, `fixes: ${out.fixes.map((fix) => `${fix.said} -> ${fix.better} (${fix.why})`).join(' | ')}`],
      };
    },
  },
};

let passed = 0;
let skipped = 0;
let repairs = 0;
let totalMs = 0;

// What the tutor recorded for every call of this run (trace.js), for the numbers at the end.
const traces = [];

for (const c of cases) {
  const task = tasks[c.task ?? 'turn'];
  if (task.needsModel && !live) {
    skipped += 1;
    console.log(`SKIP  ${c.id.padEnd(20)}  needs a model`);
    continue;
  }
  let started = performance.now();
  try {
    // The time of the attempt that was answered: a wait for a busy API is not the tutor's time.
    const out = await patiently(() => {
      started = performance.now();
      return task.run(c);
    });
    const ms = Math.round(performance.now() - started);
    totalMs += ms;
    repairs += out.trace?.repairs ?? 0;
    if (out.trace) traces.push(out.trace);

    const { note, failed, shown } = task.judge(c, out);
    const ok = failed.length === 0;

    if (ok) passed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.id.padEnd(20)}  ${String(ms).padStart(4)}ms  ${note}`);
    if (!ok) {
      console.log(`      not true: ${failed.join('; ')}`);
      for (const line of shown) console.log(`      ${line}`);
    }
  } catch (err) {
    console.log(`ERR   ${c.id.padEnd(20)}  ${err.message}`);
  }
}

const ran = cases.length - skipped;
const percent = (n, of) => (of ? Math.round((100 * n) / of) : 0);

/* ---------- Retrieval: labelled questions, no model ---------- */

const questions = load('retrieval.json');
const misses = [];
for (const c of questions) {
  const got = retrieveNotes({ learns: c.learns, question: c.question, about: c.about, limit: 2 }).map((note) => note.id);
  // A case that expects notes is a hit when one of them came back; one that expects none, when nothing did.
  const hit = c.expect.length ? c.expect.some((id) => got.includes(id)) : got.length === 0;
  if (!hit) misses.push(`${c.id} (wanted ${c.expect.join(' or ') || 'nothing'}, got ${got.join(', ') || 'nothing'})`);
}
const retrieval = { hits: questions.length - misses.length, total: questions.length, misses };
const retrievalText = `hit@2 ${retrieval.hits}/${retrieval.total} (${percent(retrieval.hits, retrieval.total)}%)`;
console.log(`\nRetrieval: ${retrievalText}`);
for (const miss of misses) console.log(`      miss  ${miss}`);

// The other side of retrieval: with no question at all, how many of the course's own sentences bring up a note?
// A hit rate alone rewards a retriever that returns something for everything; one that offers a note for most
// sentences is only matching "la" and "です".
const phrases = LANGUAGES.flatMap((language) =>
  SCENARIOS.flatMap((scenario) => scenario.lines.map((line) => ({ learns: language.code, about: lineIn(line, language.code).text }))),
);
const offered = { count: phrases.filter((phrase) => retrieveNotes({ ...phrase, limit: 1 }).length > 0).length, total: phrases.length };
const offeredText = `${offered.count}/${offered.total} (${percent(offered.count, offered.total)}%) of the course's sentences`;
console.log(`A phrase alone brings up a note for ${offeredText}`);

/* ---------- Corrections: labelled learner sentences, needs a model ---------- */

const golden = load('golden.json');
let corrections = null; // stays null when it was not measured
let correctionsText = 'skipped (needs a model; the scripted partner only knows its own lines)';
let correctionsRow = 'skipped (needs a model)'; // the same for the report, in a few words
let disagreements = []; // where the tutor and the labels differ, and the calls that failed
if (live) {
  // "Positive" means the tutor flagged an error. tp: flagged and labelled error. fp: flagged but labelled correct, an invented correction.
  const count = { tp: 0, fp: 0, fn: 0, tn: 0 };
  for (const c of golden) {
    try {
      const out = await patiently(() => tutor.turn(TurnRequest.parse({ learner: c.learner, scenarioId: c.scenarioId, history: c.history, message: c.message })));
      if (out.trace) traces.push(out.trace);
      const flagged = out.feedback?.ok === false;
      const wrong = c.label === 'error';
      count[flagged ? (wrong ? 'tp' : 'fp') : wrong ? 'fn' : 'tn'] += 1;
      if (flagged && !wrong) disagreements.push(`invented  ${c.id}  "${c.message}" -> "${out.feedback.corrected}"`);
      if (!flagged && wrong) disagreements.push(`missed    ${c.id}  "${c.message}" (${c.why})`);
    } catch (err) {
      disagreements.push(`failed    ${c.id}  ${err.message}`);
    }
  }
  const judged = count.tp + count.fp + count.fn + count.tn;
  if (judged === 0) {
    // No sentence was judged, so there is no accuracy to give: 0 of 0 is not 0%. The first failure says why.
    correctionsText = `not measured (all ${golden.length} calls failed)`;
    correctionsRow = correctionsText;
    disagreements = disagreements.slice(0, 1);
  } else {
    const ratio = (n, of) => (of ? Math.round((100 * n) / of) / 100 : null);
    corrections = {
      total: golden.length,
      judged,
      agreed: count.tp + count.tn,
      accuracy: ratio(count.tp + count.tn, judged),
      precision: ratio(count.tp, count.tp + count.fp), // of the sentences it flagged, how many really had an error
      recall: ratio(count.tp, count.tp + count.fn), // of the sentences with an error, how many it flagged
      invented: count.fp,
      missed: count.fn,
      failed: golden.length - judged,
    };
    const { agreed, precision, recall, invented, failed } = corrections;
    correctionsText = `accuracy ${agreed}/${judged} (${percent(agreed, judged)}%)  ·  precision ${precision ?? 'n/a'}  ·  recall ${recall ?? 'n/a'}  ·  invented: ${invented}${failed ? `  ·  failed: ${failed}` : ''}`;
  }
}
console.log(`Corrections: ${correctionsText}`);
for (const line of disagreements) console.log(`      ${line}`);

/* ---------- The model calls of the whole run ---------- */

// A call counts when a model answered it: not the scripted partner, and not an answer that came from the cache.
const modelCalls = traces.filter((trace) => trace.mode === 'live' && !trace.cached);
const times = modelCalls.map((trace) => trace.ms).sort((a, b) => a - b);
/** The time that the given share of calls stayed at or under (nearest rank). */
const percentile = (share) => (times.length ? times[Math.max(0, Math.ceil(share * times.length) - 1)] : null);
const total = (pick) => modelCalls.reduce((n, trace) => n + pick(trace), 0);
const calls = {
  count: modelCalls.length,
  p50: percentile(0.5),
  p95: percentile(0.95),
  tokens: { input: total((trace) => trace.tokens.input), output: total((trace) => trace.tokens.output) },
  repairs: total((trace) => trace.repairs),
  cached: traces.filter((trace) => trace.cached).length,
};
const perCall = (n) => (calls.count ? Math.round(n / calls.count) : 0);
const latencyText = calls.count ? `p50 ${calls.p50}ms  ·  p95 ${calls.p95}ms` : '';
const tokensText = calls.count ? `in ${calls.tokens.input} (${perCall(calls.tokens.input)}/call), out ${calls.tokens.output} (${perCall(calls.tokens.output)}/call)` : '';
const waitedText = waited ? `  ·  waits for a busy API: ${waited}` : '';
/** What the report says where a number needs a model call that was answered. */
const unmeasured = live ? 'not measured (no model call was answered)' : 'not measured (no model calls)';
console.log(
  calls.count
    ? `Model calls: ${calls.count}  ·  ${latencyText}  ·  tokens ${tokensText}  ·  repairs ${calls.repairs}  ·  from cache ${calls.cached}${waitedText}`
    : live
      ? `Model calls: none was answered, so there is no latency and there are no tokens to report${waitedText}`
      : 'Model calls: none (nothing was sent to a model, so there is no latency and there are no tokens to report)',
);

/* ---------- The report on disk ---------- */

const run = {
  at: new Date().toISOString(),
  mode: tutor.mode,
  model: tutor.model,
  promptVersion: PROMPT_VERSION,
  notesVersion: NOTES_VERSION,
  cases: { passed, ran, skipped },
  retrieval: { hits: retrieval.hits, total: retrieval.total },
  offered,
  corrections,
  calls,
};

/** The earlier runs in history.jsonl, oldest first. A file that is missing gives none, and a line that cannot be read is left out. */
function readHistory(file) {
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return { earlier: [], text };
  }
  const earlier = text.split('\n').flatMap((line) => {
    try {
      const entry = JSON.parse(line);
      return entry?.at && entry.cases ? [entry] : [];
    } catch {
      return [];
    }
  });
  return { earlier, text };
}

const day = (at) => String(at).slice(0, 16).replace('T', ' ');
const row = (cells) => `| ${cells.join(' | ')} |`;

/** One earlier run as a row of the History table. Fields an older line does not have are shown as a dash. */
const historyRow = (entry) =>
  row([
    day(entry.at),
    entry.model ?? '-',
    entry.promptVersion ?? '-',
    `${entry.cases.passed}/${entry.cases.ran}`,
    entry.retrieval ? `${entry.retrieval.hits}/${entry.retrieval.total}` : '-',
    entry.corrections ? `${percent(entry.corrections.agreed, entry.corrections.judged)}%` : entry.mode === 'live' ? 'not measured' : 'skipped',
    entry.calls?.p50 != null ? `${entry.calls.p50}ms` : '-',
  ]);

function report(earlier) {
  const notMeasured = !live
    ? `Not measured in this run: everything that needs a model. That is the ${skipped} question and "how do I say this?" cases, the correction eval (${golden.length} labelled sentences), latency, tokens and repairs. The cases that ran were answered by the scripted partner, so they say nothing about a real model. Retrieval needs no model and was measured.`
    : calls.count
      ? 'Not measured in this run: whether an explanation is good, or a correction the best one. The checks here are ones a program can make; the rest needs a reader.'
      : 'Not measured in this run: everything that needs a model. No call to the model was answered, so only retrieval was measured.';
  const correctionRows = corrections
    ? [
        row(['Corrections: accuracy', `${corrections.agreed}/${corrections.judged} (${percent(corrections.agreed, corrections.judged)}%)`]),
        row(['Corrections: precision / recall of "flags an error"', `${corrections.precision ?? 'n/a'} / ${corrections.recall ?? 'n/a'}`]),
        row(['Corrections: invented (a correct sentence was corrected)', `${corrections.invented}`]),
      ]
    : [row(['Corrections', correctionsRow])];
  const lines = [
    '# Parlance eval report',
    '',
    `${day(run.at)} UTC · mode: ${run.mode} · model: ${run.model} · prompt ${PROMPT_VERSION} · notes ${NOTES_VERSION}`,
    '',
    '## This run',
    '',
    row(['Measure', 'Result']),
    row(['---', '---']),
    row(['Cases passed', `${passed}/${ran}${skipped ? ` (${skipped} skipped: they need a model)` : ''}`]),
    row(['Retrieval', retrievalText]),
    row(['A phrase alone brings up a note for', offeredText]),
    ...correctionRows,
    row(['Latency p50 / p95', calls.count ? `${calls.p50}ms / ${calls.p95}ms over ${calls.count} model calls` : unmeasured]),
    row(['Tokens', calls.count ? tokensText : unmeasured]),
    row(['Repairs', calls.count ? `${calls.repairs}` : unmeasured]),
    row(['Answers from the cache', `${calls.cached}`]),
    '',
    ...(misses.length ? ['Retrieval misses:', '', ...misses.map((miss) => `- ${miss}`), ''] : []),
    ...(disagreements.length
      ? [corrections ? 'Where the tutor and the labels disagree:' : 'Why the corrections were not measured:', '', ...disagreements.map((line) => `- ${line.replace(/\s+/g, ' ')}`), '']
      : []),
    '## History',
    '',
    ...(earlier.length
      ? [row(['Date (UTC)', 'Model', 'Prompt', 'Passed', 'Retrieval', 'Corrections', 'p50']), row(Array(7).fill('---')), ...[...earlier].reverse().slice(0, 15).map(historyRow)]
      : ['No earlier runs.']),
    '',
    notMeasured,
    '',
  ];
  return lines.join('\n');
}

if (outDir) {
  const historyFile = path.join(outDir, 'history.jsonl');
  const { earlier, text } = readHistory(historyFile);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'report.md'), report(earlier));
  // A file whose last line was cut off gets a line break first, so this run starts on a line of its own.
  appendFileSync(historyFile, `${text && !text.endsWith('\n') ? '\n' : ''}${JSON.stringify(run)}\n`);
  console.log(`Report: ${path.relative(process.cwd(), path.join(outDir, 'report.md')) || 'report.md'}  ·  earlier runs in the history: ${earlier.length}`);
} else {
  console.log('Report: not written (--no-write)');
}

// This line stays the last one and keeps its format: other scripts read it.
console.log(
  `\nSummary: ${passed}/${ran} passed  ·  repairs: ${repairs}  ·  avg: ${ran ? Math.round(totalMs / ran) : 0}ms${skipped ? `  ·  skipped: ${skipped} (need a model)` : ''}`,
);
process.exitCode = passed === ran ? 0 : 1;
