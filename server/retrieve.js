/**
 * Finds the course notes (notes.js) that fit a learner's question, so the
 * tutor can answer from what the course itself teaches and not only from
 * what the model remembers.
 *
 * The matching is lexical on purpose: about fifty short notes need no
 * embeddings, and every result can be explained by the words that matched.
 *
 *   - Text is folded with normalise() (shared/compare.js): lower case,
 *     punctuation to spaces, Latin accents removed.
 *   - A key in Latin letters matches as a whole word, or as a whole phrase when
 *     it has several words: "es" is not found inside "estar", "esta" finds "está".
 *   - A key in Devanagari or Japanese script matches anywhere in the text:
 *     Japanese is written without spaces, and Hindi joins a postposition to a
 *     pronoun (आप inside आपको).
 *   - A key found in the question counts 2, one found in the phrase being asked
 *     about counts 1.
 *   - A key that is common in the course's own sentences ("la" is in every fifth
 *     Spanish line, "です" in nearly half of the Japanese ones) says nothing about one
 *     phrase: it counts when the learner asks about it, not when it merely
 *     occurs in the phrase. Without this rule a phrase alone brought up a note,
 *     mostly the ones on articles, particles and "to be", for two thirds of the
 *     course's sentences (461 of 696); with it, for 147.
 *   - That is divided by the number of notes of the same language that have the
 *     key, so a word many notes share ("polite") counts less than a rare one.
 *   - A key that is one of the terms in the note's title counts one and a half times.
 *   - A note that scores less than MIN_SCORE is left out. Equal scores keep the
 *     order of NOTES.
 *
 * Nothing here reads a file or the clock: the same request always gives the same notes.
 */
import { SCENARIOS, lineIn, normalise } from '../shared/index.js';
import { NOTES } from './notes.js';

const QUESTION = 2;
const ABOUT = 1;
const TITLE = 1.5;

/** One rare key found in the phrase, or a key two notes share found in the question. */
const MIN_SCORE = 1;

/** A key found in this share of the course's sentences, or more, is too common to say what one phrase is about. */
const COMMON = 0.08;

// Letters of the scripts whose keys are looked for anywhere in the text.
const UNSPACED = /[\u0900-\u097f\u3040-\u30ff\u4e00-\u9fff]/;

const found = (key, text) => (key.anywhere ? text.includes(key.text) : ` ${text} `.includes(` ${key.text} `));

// The sentences of the built-in situations in one language, folded once: the measure of how common a key is.
const sentences = new Map();
function sentencesIn(lang) {
  if (!sentences.has(lang)) {
    sentences.set(
      lang,
      SCENARIOS.flatMap((scenario) => scenario.lines.map((line) => normalise(lineIn(line, lang).text))),
    );
  }
  return sentences.get(lang);
}

// Every note with its keys folded once, when the server starts.
const INDEX = NOTES.map((note) => {
  const terms = new Set(note.title.split(' · ').map(normalise));
  const lines = sentencesIn(note.lang);
  const keys = [...new Set(note.keys.map(normalise))].filter(Boolean).map((text) => {
    const key = { text, anywhere: UNSPACED.test(text), boost: terms.has(text) ? TITLE : 1 };
    return { ...key, common: lines.filter((line) => found(key, line)).length >= COMMON * lines.length };
  });
  return { note, keys };
});

// How many notes of one language have a key.
const SHARED = new Map();
const shareOf = (note, key) => `${note.lang}|${key.text}`;
for (const { note, keys } of INDEX) {
  for (const key of keys) SHARED.set(shareOf(note, key), (SHARED.get(shareOf(note, key)) ?? 0) + 1);
}

/**
 * The notes for one question, best first: [{ id, title, text, score }].
 * `learns` is the language being learned, `about` the phrase the question refers to.
 */
export function retrieveNotes({ learns, question = '', about = '', limit = 2 }) {
  const asked = normalise(question);
  const phrase = normalise(about);
  return INDEX.filter(({ note }) => note.lang === learns)
    .map(({ note, keys }) => {
      let score = 0;
      for (const key of keys) {
        const hit = (found(key, asked) ? QUESTION : 0) + (!key.common && found(key, phrase) ? ABOUT : 0);
        if (hit) score += (hit * key.boost) / SHARED.get(shareOf(note, key));
      }
      return { id: note.id, title: note.title, text: note.text, score: Math.round(score * 100) / 100 };
    })
    .filter((note) => note.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score) // a stable sort: equal scores stay in the order of NOTES
    .slice(0, Math.max(0, limit));
}

export const noteById = (id) => NOTES.find((note) => note.id === id);
