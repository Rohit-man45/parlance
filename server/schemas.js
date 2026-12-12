/**
 * The shapes of everything that crosses a boundary:
 *   - what the browser may send (requests)
 *   - what the model must return (outputs)
 * Requests that do not fit are refused with a 400; model output that does not
 * fit is sent back to the model once for repair (see llm.js).
 */
import { z } from 'zod';
import { LANGUAGES, LEVELS, SPOKEN } from '../shared/index.js';

const text = (max) => z.string().trim().min(1).max(max);

/** Text that may be left out: missing or null arrives as an empty string. */
const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value ?? '');

/* ---------- Requests ---------- */

export const Learner = z
  .object({
    speaks: z.enum(SPOKEN.map((l) => l.code)),
    learns: z.enum(LANGUAGES.map((l) => l.code)),
    level: z.enum(LEVELS.map((l) => l.id)),
  })
  .refine((l) => l.speaks.split('-')[0] !== l.learns, { path: ['learns'], message: 'must differ from the language you speak' });

const Line = z.object({
  who: z.enum(['them', 'you']),
  text: text(240),
  roman: z.string().max(360).catch(''),
  meaning: text(360),
});

/** A situation the model wrote earlier. The browser sends it back each turn, so the server keeps no state. */
const CustomScenario = z.object({
  title: text(80),
  role: text(300),
  goal: text(300),
  lines: z.array(Line).min(4).max(12),
});

export const TurnRequest = z
  .object({
    learner: Learner,
    scenarioId: z.string().max(40).optional(),
    scenario: CustomScenario.optional(),
    history: z.array(z.object({ role: z.enum(['them', 'you']), text: text(600) })).max(40).default([]),
    message: z.string().trim().max(600).default(''), // empty = the other person opens the scene
  })
  .refine((r) => r.scenarioId || r.scenario, { path: ['scenarioId'], message: 'is required (or send a scenario)' });

export const ScenarioRequest = z.object({
  learner: Learner,
  situation: z.string().trim().min(8, 'describe the situation in a few words').max(300),
});

export const SpeakRequest = z.object({
  text: text(300),
});

/**
 * A question about the language. `about` is a phrase in the language being
 * learned that the question refers to, `situation` the title of the situation
 * being practised, and `history` the last few questions with their answers.
 * An answer is accepted up to the length the server itself may return, so the
 * browser can send back exactly what it was given; a pair with nothing in it
 * is left out.
 */
export const AskRequest = z.object({
  learner: Learner,
  question: text(400),
  about: z.object({ text: z.string().trim().max(240), meaning: optionalText(360) }).nullish(),
  situation: optionalText(120),
  history: z
    .array(z.object({ q: z.string().trim().max(400), a: z.string().trim().max(1200) }))
    .max(4)
    .default([])
    .transform((pairs) => pairs.filter((pair) => pair.q && pair.a)),
});

/** Something the learner wants to say, written in any language. */
export const SayRequest = z.object({
  learner: Learner,
  text: text(300),
});

export const CoachRequest = z.object({
  learner: Learner,
  message: text(400),
  history: z
    .array(z.object({ q: z.string().trim().max(400), a: z.string().trim().max(1200) }))
    .max(4)
    .default([])
    .transform((pairs) => pairs.filter((pair) => pair.q && pair.a)),
  memory: z
    .object({
      cards: z
        .array(
          z.object({
            text: text(240),
            meaning: optionalText(360),
            roman: optionalText(240),
            lapses: z.number().int().min(0).max(999).catch(0),
          }),
        )
        .max(60)
        .default([]),
      done: z.array(z.string().max(40)).max(40).default([]),
    })
    .default({ cards: [], done: [] }),
});

/** One thing the learner said in a role-play. A turn that was right carries no correction, whatever was sent. */
const SaidTurn = z
  .object({ said: text(600), corrected: optionalText(600), ok: z.boolean() })
  .transform((turn) => (turn.ok ? { ...turn, corrected: '' } : turn));

export const RecapRequest = z
  .object({
    learner: Learner,
    scenarioId: z.string().max(40).optional(),
    scenario: CustomScenario.optional(),
    turns: z.array(SaidTurn).min(1).max(20),
  })
  .refine((r) => r.scenarioId || r.scenario, { path: ['scenarioId'], message: 'is required (or send a scenario)' });

/* ---------- Model outputs ---------- */

/**
 * One turn of the role-play. Required fields are the ones the app cannot work
 * without; the rest fall back to something harmless instead of failing the turn.
 */
export const TurnOutput = z.object({
  feedback: z
    .object({ corrected: z.string(), note: z.string().catch('') })
    .nullable()
    .catch(null),
  reply: z.string().trim().min(1),
  romanization: z.string().catch(''),
  translation: z.string().catch(''),
  hint: z
    .object({ text: z.string().trim().min(1), romanization: z.string().catch(''), translation: z.string().catch('') })
    .nullable()
    .catch(null),
  done: z.boolean().catch(false),
});

export const ScenarioOutput = z.object({
  title: text(80),
  role: text(300),
  goal: text(300),
  lines: z.array(Line).min(4).max(12),
});

/** A phrase in the language being learned, how to read it, and what it means. */
const Phrase = z.object({
  text: text(1500),
  roman: z.string().max(2400).catch(''),
  meaning: text(1500),
});

/** A list from the model. An item that does not fit is left out instead of failing the whole answer. */
const listOf = (item) =>
  z
    .array(item.nullable().catch(null))
    .catch([])
    .transform((items) => items.filter((entry) => entry !== null));

/**
 * The answer to a question about the language. Only the answer itself is
 * required. `sources` are the ids of the course notes the model says it used:
 * four short strings at most, and nothing when it is left out. Which of them
 * are real is decided in tutor.js.
 */
export const AskOutput = z.object({
  answer: z.string().trim().min(1).max(1200),
  examples: listOf(Phrase),
  tip: z.string().max(600).catch(''),
  sources: listOf(z.string().trim().min(1).max(60)).transform((ids) => ids.slice(0, 4)),
});

/** How to say something. The phrase is required; the extras fall back to nothing. */
export const SayOutput = z.object({
  phrase: Phrase,
  literal: z.string().max(1500).catch(''),
  note: z.string().max(600).catch(''),
  alternatives: listOf(Phrase),
});

/**
 * Coaching notes after a role-play. The model points at a turn by its number
 * and does not repeat the sentences: those are copied from the request (see
 * tidyRecap in tutor.js), so a correction can only quote what was really said.
 */
export const RecapOutput = z.object({
  summary: z.string().trim().min(1).max(800),
  strengths: listOf(z.string().trim().min(1).max(300)),
  fixes: listOf(z.object({ turn: z.coerce.number().int().min(1), why: z.string().max(400).catch('') })),
  next: Phrase.nullable().catch(null),
});

/* ---------- Accounts ---------- */

// Deliberately loose: one @, no spaces, a domain with a dot. Addresses in other scripts are let through;
// whether an address exists is not something a pattern can tell.
const EMAIL = /^[^\s@]{1,64}@[^\s@.]+(?:\.[^\s@.]+)*\.[^\s@.]{2,}$/u;

const Email = z
  .string()
  .max(254)
  .transform((value) => value.normalize('NFKC').trim().toLowerCase().normalize('NFKC'))
  .refine((value) => value.length <= 254 && EMAIL.test(value), { message: 'is not an email address' });

/** Any password that could have been set. Whether a new one is good enough is decided by weakness() in passwords.js. */
const Password = z.string().min(1).max(1000);

const Name = z
  .string()
  .max(400)
  .nullish()
  .transform((value) => value ?? '');

export const SignupRequest = z.object({ email: Email, password: Password, name: Name });
export const LoginRequest = z.object({ email: Email, password: Password });
export const ResetRequest = z.object({ email: Email, code: z.string().min(1).max(80), password: Password });
export const RenameRequest = z.object({ name: Name });
export const PasswordRequest = z.object({ current: Password, password: Password });
export const ConfirmRequest = z.object({ password: Password });

/** What a browser sends to be joined with the account's copy. Its contents are put in shape by cleanState() in shared/state.js. */
export const StateRequest = z.object({ state: z.record(z.string(), z.unknown()) });
