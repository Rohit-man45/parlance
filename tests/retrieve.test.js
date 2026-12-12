/**
 * Tests for the course notes and for the retrieval that picks the ones that
 * fit a question. Nothing here uses a model or the network: retrieval is a
 * pure function of the notes, the question and the phrase it is about.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NOTES, NOTES_VERSION } from '../server/notes.js';
import { noteById, retrieveNotes } from '../server/retrieve.js';
import { LANGUAGES } from '../shared/index.js';

const LANGS = LANGUAGES.map((language) => language.code);
const SCRIPT = { hi: /[\u0900-\u097f]/, ja: /[\u3040-\u30ff\u4e00-\u9fff]/ };

const ids = (request) => retrieveNotes(request).map((note) => note.id);
const first = (learns, question, about) => ids({ learns, question, about })[0];

/* ---------- The notes ---------- */

test('every note has an id, a language, a short title, keys and a short text on one line', () => {
  assert.match(NOTES_VERSION, /^\d{4}-\d{2}-\d{2}\.\d+$/);
  assert.equal(new Set(NOTES.map((note) => note.id)).size, NOTES.length, 'no id is used twice');

  for (const note of NOTES) {
    assert.deepEqual(Object.keys(note), ['id', 'lang', 'title', 'keys', 'text'], note.id);
    assert.ok(LANGS.includes(note.lang), `${note.id}: ${note.lang} is not a language that is taught`);
    assert.match(note.id, new RegExp(`^${note.lang}-[a-z0-9-]+$`), 'an id starts with its language and can be quoted as [id] in a prompt');

    assert.ok(note.title.length > 0 && [...note.title].length <= 28, `${note.id}: the title has ${[...note.title].length} characters`);
    assert.equal(note.title, note.title.trim());

    assert.ok(note.keys.length >= 6 && note.keys.length <= 16, `${note.id}: ${note.keys.length} keys`);
    assert.equal(new Set(note.keys).size, note.keys.length, `${note.id}: a key is listed twice`);
    for (const key of note.keys) {
      assert.equal(key, key.trim().toLowerCase(), `${note.id}: the key "${key}" is lower case without spaces around it`);
      assert.ok(key.length > 0);
    }

    assert.ok(note.text.length >= 80 && note.text.length <= 420, `${note.id}: the text has ${note.text.length} characters`);
    assert.ok(!/[\n\r\t]/.test(note.text), `${note.id}: the text is one line`);
    assert.ok(!/\*\*|`|^#/.test(note.text), `${note.id}: the text is plain, without markdown`);
  }
});

test('each of the eight languages has six or seven notes', () => {
  for (const lang of LANGS) {
    const count = NOTES.filter((note) => note.lang === lang).length;
    assert.ok(count === 6 || count === 7, `${lang} has ${count} notes`);
  }
  assert.equal(LANGS.length, 8);
});

test('a title is written in the language being learned: Hindi and Japanese in their own script, no English words elsewhere', () => {
  for (const note of NOTES) {
    if (SCRIPT[note.lang]) {
      assert.match(note.title, SCRIPT[note.lang], `${note.id}: ${note.title}`);
      assert.ok(!/[a-z]/i.test(note.title), `${note.id}: no Latin letters in the title`);
      // A learner who cannot read the script yet finds the reading next to each example.
      assert.match(note.text, SCRIPT[note.lang], `${note.id}: the examples are in the script`);
      assert.match(note.text, /\([A-Za-zāīūēō' ,?-]+\)/, `${note.id}: an example has a reading in brackets`);
    }
    // Words that would only be in a title written in English ("Verb" is left out: it is German too).
    if (note.lang !== 'en') assert.ok(!/\b(the|and|or|vs|gender|polite|sounds?|letters?|order|word)\b/i.test(note.title), `${note.id}: ${note.title}`);
  }
});

test('noteById finds a note, and nothing for an id that does not exist', () => {
  assert.equal(noteById('es-ser-estar').title, 'ser · estar');
  assert.equal(noteById('es-made-up'), undefined);
});

/* ---------- Retrieval ---------- */

test('a typical question finds the right note first, in every language', () => {
  const wanted = [
    ['es', 'What is the difference between ser and estar?', 'es-ser-estar'],
    ['es', 'When should I use usted?', 'es-tu-usted'],
    ['es', 'por or para?', 'es-por-para'],
    ['fr', 'When do I use tu and when vous?', 'fr-tu-vous'],
    ['fr', 'Where do ne and pas go?', 'fr-ne-pas'],
    ['fr', 'How do I use est-ce que?', 'fr-est-ce-que'],
    ['de', 'Is it der or das?', 'de-der-die-das'],
    ['de', 'When do I use kein and when nicht?', 'de-nicht-kein'],
    ['de', 'What is an umlaut?', 'de-umlauts'],
    ['it', 'When do I use Lei?', 'it-tu-lei'],
    ['it', 'essere or avere?', 'it-essere-avere'],
    ['pt', 'obrigado or obrigada?', 'pt-obrigado'],
    ['pt', 'ser or estar?', 'pt-ser-estar'],
    ['hi', 'आप और तुम में क्या फ़र्क है?', 'hi-aap-tum-tu'], // written in Devanagari
    ['hi', 'When do I say aap and when tum?', 'hi-aap-tum-tu'], // the same words in Latin letters
    ['hi', 'What does ji mean after a name?', 'hi-ji'],
    ['ja', 'はとがの違いは何ですか？', 'ja-wa-ga'], // written in Japanese, with no spaces
    ['ja', 'When do I use desu and masu?', 'ja-desu-masu'], // romaji
    ['ja', 'What is hiragana?', 'ja-scripts'],
    ['en', 'When do I use the present continuous?', 'en-present'],
    ['en', 'How do I pronounce th?', 'en-th'],
  ];
  for (const [learns, question, id] of wanted) assert.equal(first(learns, question), id, `${learns}: ${question}`);
  for (const lang of LANGS) assert.ok(wanted.filter(([learns]) => learns === lang).length >= 2, `${lang} has at least two questions here`);
});

test('a result has the id, the title, the text and a score, best first', () => {
  const found = retrieveNotes({ learns: 'es', question: 'Why por here?', about: 'Estoy cansada.' });
  assert.deepEqual(
    found.map((note) => note.id),
    ['es-por-para', 'es-ser-estar'],
    'a word in the question counts more than a word in the phrase',
  );
  assert.deepEqual(Object.keys(found[0]), ['id', 'title', 'text', 'score']);
  assert.equal(found[0].title, 'por · para');
  assert.equal(found[0].text, noteById('es-por-para').text);
  assert.ok(found[0].score > found[1].score && found[1].score > 0);
});

test('the phrase a question is about can bring up a note on its own', () => {
  assert.deepEqual(ids({ learns: 'es', question: 'Why is it written like this?' }), []);
  assert.deepEqual(ids({ learns: 'es', question: 'Why is it written like this?', about: 'Estoy cansada.' }), ['es-ser-estar']);
});

test("a word that is common in the course's own sentences counts in the question, not in the phrase", () => {
  // "は" is in almost half of the Japanese lines, "आप" in a quarter of the Hindi ones, "la" in a fifth of the Spanish ones.
  assert.deepEqual(ids({ learns: 'ja', question: 'Why is it written like this?', about: '駅はどこですか？' }), []);
  assert.deepEqual(ids({ learns: 'hi', question: 'What is going on here?', about: 'आपका साइज़ क्या है?' }), []);
  assert.deepEqual(ids({ learns: 'es', question: 'What is going on here?', about: 'La cuenta, por favor.' }), []);
  // Asked about, the same words find their notes.
  assert.equal(first('ja', 'Why は and not が?', '駅はどこですか？'), 'ja-wa-ga');
  assert.equal(first('hi', 'Why आप here?', 'आपका साइज़ क्या है?'), 'hi-aap-tum-tu', 'आप is found inside आपका');
  assert.equal(first('es', 'Why la and not el?', 'La cuenta, por favor.'), 'es-el-la');
});

test('a question with none of the words returns nothing', () => {
  for (const learns of LANGS) {
    assert.deepEqual(ids({ learns, question: 'What time is it in Tokyo?' }), [], learns);
    assert.deepEqual(ids({ learns, question: '' }), [], learns);
    assert.deepEqual(ids({ learns }), [], learns);
  }
  assert.deepEqual(ids({ learns: 'xx', question: 'ser or estar?' }), [], 'a language without notes');
});

test('only notes of the language being learned are returned', () => {
  const everything = NOTES.flatMap((note) => note.keys).join(' ');
  for (const learns of LANGS) {
    const found = ids({ learns, question: everything, about: everything, limit: 50 });
    assert.equal(found.length, NOTES.filter((note) => note.lang === learns).length, `${learns}: every note of the language, and no other`);
    assert.ok(found.every((id) => id.startsWith(`${learns}-`)));
  }
  assert.deepEqual(ids({ learns: 'fr', question: 'ser or estar?' }), [], 'Spanish words bring up no French note');
});

test('limit is respected, and two is the default', () => {
  const question = 'der, kein, den, umlaut and word order';
  assert.equal(ids({ learns: 'de', question }).length, 2);
  assert.equal(ids({ learns: 'de', question, limit: 1 }).length, 1);
  assert.equal(ids({ learns: 'de', question, limit: 5 }).length, 5);
  assert.deepEqual(ids({ learns: 'de', question, limit: 0 }), []);
  assert.deepEqual(ids({ learns: 'de', question, limit: 1 }), ids({ learns: 'de', question, limit: 5 }).slice(0, 1), 'a smaller limit gives the start of the same list');
});

test('the same request gives the same notes, and equal scores keep the order of the notes file', () => {
  const request = { learns: 'ja', question: 'Why は and not が?', about: '駅はどこですか？' };
  assert.deepEqual(retrieveNotes(request), retrieveNotes(request));
  assert.deepEqual(retrieveNotes({ ...request }), retrieveNotes(request));

  // "gender" is a key of two Portuguese notes, so each gets half of it and they tie.
  const tied = retrieveNotes({ learns: 'pt', question: 'gender' });
  assert.deepEqual(
    tied.map((note) => [note.id, note.score]),
    [
      ['pt-o-a', 1],
      ['pt-obrigado', 1],
    ],
  );
  assert.ok(NOTES.indexOf(noteById('pt-o-a')) < NOTES.indexOf(noteById('pt-obrigado')));
});

test('a key shared by several notes counts less than a rare one, and a key from the title counts extra', () => {
  // "tu" is in the title and belongs to one French note; "formal" is an ordinary key of the same note.
  const [title] = retrieveNotes({ learns: 'fr', question: 'tu' });
  const [ordinary] = retrieveNotes({ learns: 'fr', question: 'formal' });
  assert.deepEqual([title.id, ordinary.id], ['fr-tu-vous', 'fr-tu-vous']);
  assert.equal(ordinary.score, 2);
  assert.equal(title.score, 3);

  // One rare word beats one shared word: obrigado is in one note, gender in two.
  assert.equal(first('pt', 'the gender of obrigado'), 'pt-obrigado');
});

test('a key in Latin letters matches whole words and whole phrases only', () => {
  assert.deepEqual(ids({ learns: 'es', question: 'Estaremos' }), [], '"es" and "estar" are not found inside a longer word');
  assert.deepEqual(ids({ learns: 'es', question: 'porque' }), [], '"por" is not found inside "porque"');
  assert.deepEqual(ids({ learns: 'de', question: 'dieser' }), [], '"die" and "der" are not found inside "dieser"');

  // "estar" on its own scores for the key "estar" and not also for "es".
  const alone = retrieveNotes({ learns: 'es', question: 'estar' })[0].score;
  const both = retrieveNotes({ learns: 'es', question: 'es, estar' })[0].score;
  assert.ok(both > alone);

  // A key of several words must be found as that phrase.
  assert.equal(first('fr', "Qu'est-ce que c'est ?"), 'fr-est-ce-que');
  assert.deepEqual(ids({ learns: 'hi', question: 'order a word' }), [], '"word order" is not found in "order a word"');
  assert.equal(first('hi', 'What is the word order?'), 'hi-word-order');
});

test('accents, capitals and punctuation do not matter in Latin letters', () => {
  assert.equal(first('es', 'esta'), 'es-ser-estar', '"esta" finds the key "está"');
  assert.equal(first('es', 'ESTÁ?'), 'es-ser-estar');
  assert.equal(first('es', 'tu o usted'), 'es-tu-usted');
  assert.equal(first('pt', 'voce'), 'pt-voce-tu');
  assert.equal(first('pt', 'How do I say nao?'), 'pt-nasal');
  assert.equal(first('fr', 'etre'), 'fr-etre-avoir');
  assert.equal(first('de', 'Wie schreibt man ß?'), 'de-umlauts');
  assert.equal(first('fr', 'ne ... pas'), 'fr-ne-pas');
});

/* ---------- The labelled questions of the eval ---------- */

test('evals/retrieval.json: every case names a language and notes that exist', () => {
  const cases = JSON.parse(readFileSync(new URL('../evals/retrieval.json', import.meta.url), 'utf8'));
  assert.ok(cases.length >= 24 && cases.length <= 32, `${cases.length} cases`);
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  for (const lang of LANGS) {
    const count = cases.filter((c) => c.learns === lang).length;
    assert.ok(count === 3 || count === 4 || count === 5, `${lang} has ${count} cases`);
  }
  for (const c of cases) {
    assert.ok(c.question.trim(), c.id);
    assert.ok(Array.isArray(c.expect), c.id);
    for (const id of c.expect) assert.equal(noteById(id)?.lang, c.learns, `${c.id}: ${id} is a note of the language being learned`);
  }
  const empty = cases.filter((c) => c.expect.length === 0).length;
  assert.ok(empty >= 3 && empty <= 4, `${empty} cases must return nothing`);
});
