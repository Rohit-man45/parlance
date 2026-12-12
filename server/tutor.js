/**
 * The tutor: the things the app asks an AI to do.
 *
 *   turn()           one step of a role-play: correct the learner, answer in character
 *   buildScenario()  write a new practice dialogue for a situation the learner describes
 *   ask()            answer a question about the language
 *   say()            how to say something in the language being learned
 *   recap()          coaching notes after a role-play
 *   check()          one very small call that shows the key and the model work
 *
 * Each call follows the same path:
 *   request -> prompt (prompts.js) -> model (llm.js) -> schema check (schemas.js)
 *           -> tidy the result here -> record what it cost (trace.js)
 *
 * say() and a first ask() would answer the same thing the same way again, so
 * those answers are kept for a while (cache.js). ask() first looks up the
 * course notes that fit the question (retrieve.js) and sends them along, and
 * the answer names the ones it used.
 *
 * With no model, turn() is answered by the scripted demo tutor (demo.js) and
 * recap() by counting, in exactly the same shapes. The other tasks cannot be
 * scripted and say that they need a model.
 */
import { forLearner, normalise, scenarioById } from '../shared/index.js';
import { createCache, fold } from './cache.js';
import { demoTurn } from './demo.js';
import { HttpError } from './errors.js';
import { createClient } from './llm.js';
import { NOTES_VERSION } from './notes.js';
import {
  CHECK,
  PROMPT_VERSION,
  askMessages,
  askSystem,
  recapMessages,
  recapSystem,
  sayMessages,
  saySystem,
  scenarioMessages,
  scenarioSystem,
  tutorMessages,
  tutorSystem,
  untag,
} from './prompts.js';
import { retrieveNotes } from './retrieve.js';
import { runCoach } from './agent.js';
import { AskOutput, RecapOutput, SayOutput, ScenarioOutput, TurnOutput } from './schemas.js';
import { record } from './trace.js';

/** The key check needs one word back, so the reply is cut short. */
const CHECK_TOKENS = 16;

/** How many course notes go with a question. Two short notes cost about 200 tokens; more would mostly add notes that do not fit. */
const NOTES_LIMIT = 2;

/**
 * Turns validated model output into what the browser shows.
 * Whether the learner was right is decided here by comparing the two
 * sentences, not by trusting a flag from the model: models regularly say
 * "correct" while changing the sentence, or the reverse.
 */
export function tidyTurn(data, message) {
  let feedback = null;
  if (message && data.feedback) {
    const corrected = data.feedback.corrected.trim() || message;
    const ok = normalise(corrected) === normalise(message);
    feedback = { ok, corrected: ok ? message : corrected, note: ok ? '' : data.feedback.note.trim() };
  }
  return {
    feedback,
    reply: { text: data.reply.trim(), roman: data.romanization.trim(), meaning: data.translation.trim() },
    hint: data.hint ? { text: data.hint.text, roman: data.hint.romanization.trim(), meaning: data.hint.translation.trim() } : null,
    done: data.done,
  };
}

/** Models sometimes give one speaker two lines in a row. Join them so speakers always alternate. */
export function alternate(lines) {
  const out = [];
  for (const line of lines) {
    const last = out.at(-1);
    if (last?.who !== line.who) {
      out.push({ ...line });
      continue;
    }
    last.text = `${last.text} ${line.text}`;
    last.meaning = `${last.meaning} ${line.meaning}`;
    last.roman = [last.roman, line.roman].filter(Boolean).join(' ');
  }
  return out;
}

/**
 * Prose from the model as plain text. Asked for plain text, models still mark
 * words in bold or as code, and now and then repeat a tag from the prompt.
 */
export function plain(text) {
  return untag(text)
    .replace(/\*\*(.+?)\*\*/gs, '$1')
    .replace(/`/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The same on a single line, for a phrase or a short note. */
const oneLine = (text) => plain(text).replace(/\s+/g, ' ');

// A letter that is not a Latin letter: the text is written in another script.
const OTHER_SCRIPT = /[^\P{L}\p{Script=Latin}]/u;

/**
 * A phrase as the browser shows it. The reading in Latin letters is kept only
 * when the phrase is in another script and the reading is not: models often
 * repeat a Spanish phrase there, or put kana where the reading belongs.
 */
export function tidyPhrase(phrase) {
  const text = oneLine(phrase.text);
  const roman = oneLine(phrase.roman);
  return { text, roman: OTHER_SCRIPT.test(text) && !OTHER_SCRIPT.test(roman) ? roman : '', meaning: oneLine(phrase.meaning) };
}

/** Phrases without the ones that repeat an earlier one. */
function distinct(phrases) {
  const seen = new Set();
  return phrases.filter((phrase) => {
    const key = normalise(phrase.text);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The answer to a question: plain text, at most four examples, none of them
 * twice, and the course notes it relies on. `notes` are the ones that were
 * sent with the question. A source is kept only when it is one of them, so an
 * id the model made up never reaches the browser, and the title shown is the
 * note's own.
 */
export function tidyAsk(data, notes = []) {
  const cited = new Set(data.sources ?? []);
  return {
    answer: plain(data.answer),
    examples: distinct(data.examples.map(tidyPhrase)).slice(0, 4),
    tip: oneLine(data.tip),
    sources: notes.filter((note) => cited.has(note.id)).map(({ id, title }) => ({ id, title })),
  };
}

/**
 * "How do I say this?" as the browser shows it. The word-for-word gloss is
 * dropped when it only repeats the meaning, and so is another way to say it
 * that is the same phrase again.
 */
export function tidySay(data) {
  const phrase = tidyPhrase(data.phrase);
  const literal = oneLine(data.literal);
  const same = normalise(phrase.text);
  return {
    phrase,
    literal: normalise(literal) === normalise(phrase.meaning) ? '' : literal,
    note: oneLine(data.note),
    alternatives: distinct(data.alternatives.map(tidyPhrase))
      .filter((other) => normalise(other.text) !== same)
      .slice(0, 2),
  };
}

/** How many turns were right. Counted here, never asked of the model. */
export const scoreOf = (turns) => ({ ok: turns.filter((turn) => turn.ok).length, total: turns.length });

/** The corrections to show when no model chose any: the first three, without an explanation. */
export const firstFixes = (turns) =>
  turns
    .filter((turn) => turn.corrected)
    .slice(0, 3)
    .map((turn) => ({ said: turn.said, better: turn.corrected, why: '' }));

/**
 * Coaching notes as the browser shows them. The model chooses which
 * corrections matter and explains them; the sentences are copied from the
 * turns the browser sent, so a correction can only quote what was really said.
 * A number that points at no turn, at a turn that was right, or at the same
 * turn twice is ignored.
 */
export function tidyRecap(data, turns) {
  const used = new Set();
  const fixes = [];
  for (const { turn, why } of data.fixes) {
    const said = turns[turn - 1];
    if (!said?.corrected || used.has(turn)) continue;
    used.add(turn);
    fixes.push({ said: said.said, better: said.corrected, why: oneLine(why) });
  }
  return {
    summary: plain(data.summary),
    strengths: data.strengths.map(oneLine).filter(Boolean).slice(0, 2),
    fixes: fixes.length ? fixes.slice(0, 3) : firstFixes(turns),
    next: data.next ? tidyPhrase(data.next) : null,
  };
}

/** What a task that cannot be scripted answers when there is no model. */
const needsModel = (task) => new HttpError(503, `${task} needs a language model. Add an API key in the app, or to .env on the server (see .env.example).`);

/**
 * `source` says whose key pays for the calls: 'server' for the server's own,
 * 'browser' for one sent with the request. `cache` can be shared between
 * tutors, since an answer is kept under the model that wrote it. `retrieve`
 * finds the course notes for a question; tests replace it with their own.
 */
export function createTutor(config, client = config.live ? createClient(config.llm) : null, { source = 'server', cache = createCache(), retrieve = retrieveNotes } = {}) {
  const mode = client ? 'live' : 'demo';
  const model = client ? client.model : 'scripted demo';
  const base = { mode, model, promptVersion: PROMPT_VERSION, source: client ? source : 'demo' };

  /** Records work that cost nothing: the demo tutor, a counted recap, an answer from the cache. */
  const free = (task, ms, extra) => record({ ...base, task, ok: true, ms, tokens: { input: 0, output: 0 }, repairs: 0, ...extra });

  /** Runs one model call and records its cost, whether it succeeds or fails. `extra` is added to the record either way. */
  async function metered(task, run, extra = {}) {
    const started = performance.now();
    try {
      const out = await run();
      return { out, trace: record({ ...base, task, ok: true, ms: out.ms, tokens: out.tokens, repairs: out.repairs ?? 0, ...extra }) };
    } catch (err) {
      record({ ...base, task, ok: false, ms: Math.round(performance.now() - started), tokens: { input: 0, output: 0 }, repairs: 0, ...extra });
      throw err;
    }
  }

  /** A model call that must come back as JSON in a given shape. The trace sent to the browser also shows what was asked and answered. */
  async function call(task, schema, request, extra) {
    const { out, trace } = await metered(task, () => client.generateJSON(schema, request), extra);
    return { data: out.data, trace: { ...trace, system: request.system, messages: request.messages, raw: out.raw } };
  }

  /**
   * Keeps an answer that would come out the same if asked again. It is kept
   * under the task, the model, the learner and what was asked; the next time
   * it returns at once, marked as cached, and costs no tokens.
   */
  async function remembered(task, learner, asked, produce, extra = {}) {
    const key = JSON.stringify([task, model, learner.speaks, learner.learns, learner.level, ...asked.map(fold)]);
    const kept = cache.get(key);
    if (kept) return { ...kept, trace: free(task, 0, { cached: true, ...extra }) };
    const { trace, ...answer } = await produce();
    cache.set(key, answer);
    return { ...answer, trace };
  }

  function situationFor({ learner, scenarioId, scenario }) {
    if (scenario) return forLearner({ ...scenario, id: 'custom', custom: true }, learner);
    const builtIn = scenarioById(scenarioId);
    if (!builtIn) throw new HttpError(404, 'That situation does not exist.');
    return forLearner(builtIn, learner);
  }

  async function turn(input) {
    const scenario = situationFor(input);
    const { learner, history, message } = input;

    if (!client) {
      if (scenario.custom) throw needsModel('Practising your own situation');
      const started = performance.now();
      const result = demoTurn({ scenario, history, message });
      return { ...result, trace: free('turn', Math.round(performance.now() - started)) };
    }

    const { data, trace } = await call('turn', TurnOutput, {
      system: tutorSystem({ learner, scenario }),
      messages: tutorMessages({ history, message }),
      temperature: 0.4,
    });
    return { ...tidyTurn(data, message), trace };
  }

  async function buildScenario({ learner, situation }) {
    if (!client) throw needsModel('Writing a new situation');
    const { data, trace } = await call('scenario', ScenarioOutput, {
      system: scenarioSystem({ learner }),
      messages: scenarioMessages({ situation }),
      temperature: 0.6,
    });
    const lines = alternate(data.lines);
    if (lines.filter((line) => line.who === 'you').length < 2) {
      throw new HttpError(502, 'The model wrote a dialogue that cannot be practised. Try describing the situation differently.');
    }
    return {
      scenario: { id: 'custom', custom: true, level: learner.level, blurb: situation, title: data.title, role: data.role, goal: data.goal, lines },
      trace,
    };
  }

  async function ask(input) {
    if (!client) throw needsModel('Answering a question');
    const { learner, question, about, situation, history } = input;
    // The course notes that fit the question, or the phrase it is about, go into the prompt with it.
    const notes = retrieve({ learns: learner.learns, question, about: about?.text, limit: NOTES_LIMIT });
    const found = { notes: notes.map((note) => note.id) };
    const answer = async () => {
      const { data, trace } = await call(
        'ask',
        AskOutput,
        { system: askSystem({ learner, notes }), messages: askMessages({ question, about, situation, history, notes }), temperature: 0.3 },
        found,
      );
      return { ...tidyAsk(data, notes), trace };
    };
    // A follow-up depends on the questions before it, so only a first question is kept. Everything that
    // goes into the prompt is part of what it is kept under: an answer written for one meaning of a
    // phrase must not be found by a request that gives another. That includes the notes: the version
    // of the notes file and the ids that were found, so an answer written from older notes is not served.
    if (history.length) return answer();
    return remembered('ask', learner, [question, about?.text, about?.meaning, situation, NOTES_VERSION, ...found.notes], answer, found);
  }

  async function say({ learner, text }) {
    if (!client) throw needsModel('Finding how to say something');
    return remembered('say', learner, [text], async () => {
      const { data, trace } = await call('say', SayOutput, {
        system: saySystem({ learner }),
        messages: sayMessages({ text }),
        temperature: 0.3,
      });
      return { ...tidySay(data), trace };
    });
  }

  async function recap(input) {
    const scenario = situationFor(input);
    const { learner, turns } = input;
    const score = scoreOf(turns);

    // Without a model no prose is invented: the browser writes its own sentence from the score.
    if (!client) return { score, summary: '', strengths: [], fixes: firstFixes(turns), next: null, trace: free('recap', 0) };

    const { data, trace } = await call('recap', RecapOutput, {
      system: recapSystem({ learner, scenario }),
      messages: recapMessages({ turns }),
      temperature: 0.4,
    });
    return { score, ...tidyRecap(data, turns), trace };
  }

  async function check() {
    if (!client) throw new HttpError(400, 'No API key was sent and the server has none.');
    const { out } = await metered('check', () => client.chat({ ...CHECK, maxTokens: CHECK_TOKENS }));
    return { ok: true, model, ms: out.ms };
  }

  async function coach({ learner, message, history = [], memory = {} }) {
    if (!client) throw needsModel('Asking the AI coach');
    const started = performance.now();
    let result;
    try {
      result = await runCoach({ client, learner, message, history, memory, retrieve });
    } catch (err) {
      record({ ...base, task: 'coach', ok: false, ms: Math.round(performance.now() - started), tokens: { input: 0, output: 0 }, repairs: 0 });
      throw err;
    }
    const trace = record({
      ...base,
      task: 'coach',
      ok: true,
      ms: result.ms,
      tokens: result.tokens,
      repairs: 0,
      notes: result.sources.map((s) => s.id),
      tools: result.toolCalls.map((c) => c.name),
    });
    return {
      answer: plain(result.answer),
      actions: result.actions,
      toolCalls: result.toolCalls,
      sources: result.sources,
      trace,
    };
  }

  return { mode, model, source: base.source, turn, buildScenario, ask, say, recap, check, coach };
}
