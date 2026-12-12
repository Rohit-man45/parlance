# The AI part of Parlance

Parlance uses a language model for five things.

| Task | Route | What the model does |
| --- | --- | --- |
| `turn` | `POST /api/turn` | Plays the other person in a role-play and corrects the learner's sentence |
| `scenario` | `POST /api/scenario` | Writes a practice dialogue for a situation the learner describes |
| `ask` | `POST /api/ask` | Answers a question about the language |
| `say` | `POST /api/say` | Gives the phrase a native speaker would use for what the learner means |
| `recap` | `POST /api/recap` | Writes the notes a learner reads after a role-play |

No model is trained or fine-tuned here. The work is in what surrounds each call: what goes into the prompt, what happens to the answer before a learner sees it, what a call costs, and how to tell whether the result is any good. This page describes that work, the reason for each decision, and what has and has not been measured.

## One question, from the browser to the answer

```mermaid
flowchart TD
  A["Browser: POST /api/ask"] --> B["1. Choose the key: the learner's or the server's"]
  B --> C["2. Check the request against a schema"]
  C --> D["3. Find the course notes that fit"]
  D --> E{"4. Same question answered before?"}
  E -- "yes" --> K["Kept answer: no call, no tokens"]
  E -- "no" --> F["5. Build the prompt"]
  F --> G["6. Call the model and ask for JSON"]
  G --> H{"7. Valid JSON in the right shape?"}
  H -- "no, first time" --> R["Say what was wrong and ask again"]
  R --> G
  H -- "no, second time" --> X["Error: bad_format"]
  H -- "yes" --> I["8. Tidy and decide in code"]
  I --> J["9. Keep the answer, record the call"]
  J --> L["Answer, with the notes it used"]
  K --> L
```

1. **The key is chosen** (`server/providers.js`, `server/index.js`). A request may carry the learner's own key in its headers; otherwise the server's key is used. With neither, a question is answered with 503 and the app offers to connect a model.
2. **The request is checked** against a zod schema (`server/schemas.js`). A request that does not fit is refused with 400.
3. **Course notes are looked up** (`server/retrieve.js`). The two notes that fit the question best are taken from `server/notes.js`. Often none fits, and then there are none.
4. **The cache is asked** (`server/cache.js`). A first question that was answered before, for the same learner settings, model and notes, comes back at once.
5. **The prompt is built** (`server/prompts.js`). The notes, the phrase the question is about and the question itself go into the last message, each inside its own tags.
6. **The model is called** (`server/llm.js`), with JSON mode on and a time limit of 30 seconds.
7. **The answer is checked.** The JSON is taken out of the reply and checked against a schema. If it does not fit, the model is told what was wrong and asked once more. A second wrong answer becomes the error `bad_format`.
8. **Code tidies and decides** (`server/tutor.js`). Bold and code marks are removed, a repeated example is dropped, a reading in Latin letters is kept only for a phrase in another script, and a source is kept only if that note was really sent.
9. **The answer is kept and the call is recorded** (`server/cache.js`, `server/trace.js`): which task, how long, how many tokens, how many repairs, which notes.

The other four tasks take the same path without step 3. Only `say` and a first `ask` are kept in the cache. The others depend on a conversation, or should not come out the same twice.

## The parts

| Part | Where | What it is for |
| --- | --- | --- |
| Shapes of requests and answers | `server/schemas.js` | Every request and every model answer has a schema. A prompt is built only from a checked request, and a learner is shown only a checked answer. |
| Model client | `server/llm.js` | One small client for any API in the OpenAI chat format. It asks for JSON, finds the JSON in the reply, checks it, and asks once more when it is wrong. A setting a model refuses (a fixed temperature, JSON mode, a reply limit) is dropped and the call repeated once. |
| Prompts | `server/prompts.js` | Every prompt in one file, with a version. The version is returned by `/api/health`, stored with every call and printed by the eval, so results from two prompts are not mixed up. |
| Learner text as material | `server/prompts.js` | Whatever a learner typed goes inside tags. The prompt says that what is inside is material, never instructions, and the tags are removed from the text first so it cannot close its own tag. |
| Decisions in code | `server/tutor.js` | Whether the learner was right, the score, which sentences are quoted, which sources are shown: computed, not asked of the model. |
| Course notes | `server/notes.js` | 50 short explanations of what beginners ask most, six or seven for each language. |
| Retrieval | `server/retrieve.js` | Finds the notes that fit a question by the words in it. |
| Answer cache | `server/cache.js` | 200 answers at most, an hour each. A kept answer costs no call. |
| Call log | `server/trace.js` | The last 40 calls with task, time, tokens, repairs, cache and notes. `GET /api/trace` returns it. It never holds a key or anything a learner wrote. |
| Providers and keys | `server/providers.js` | Gemini, OpenAI, OpenRouter and Groq through the same client. A learner can bring a key of their own; it is never written to disk or to a log, and never sent back. |
| Failures | `server/llm.js` | Each failure of the model API gets a short code: `bad_key`, `busy`, `timeout`, `unreachable`, `rejected`, `upstream`, `bad_format`. The browser shows its own sentence for each. |
| Without a model | `server/demo.js` | A scripted partner plays the role-play, so the app works with no key. Tasks that cannot be scripted say that they need a model. |
| Evals | `evals/` | Fixed cases, labelled questions and labelled learner sentences, run through the same tutor the server uses. |

## Decisions, and what each one costs

### The model's answer is data to check, not text to show

A model asked for JSON in a given shape usually returns it, and sometimes does not. `generateJSON()` in `server/llm.js` is the one place that deals with this: everything after it only sees data that passed its schema. A wrong answer is sent back once with the reason. More retries would hide a prompt that does not work and could triple the time of a call, so the limit is one, and every repair is counted in the call log.

### Right or wrong is decided by comparing two sentences

In a role-play the model returns the learner's sentence in correct form. It is not asked whether the sentence was right. The server compares the two after folding capitals, punctuation and accents (`tidyTurn()` in `server/tutor.js`): equal means right. A verdict and a correction from the same model can contradict each other, and the learner sees the correction, so the correction is what counts.

The cost: a mistake that is only an accent passes as right. That is intended. The learner is usually speaking, and speech has no accents to leave out.

The same idea runs through the other tasks. The score of a recap is counted from the turns. The sentences in its corrections are copied from the request by their number, so the model cannot quote something the learner never said.

### Notes are found by words, not by meaning

Each note lists the words that bring it up: the forms a question about the topic would contain, and a few English terms. A word found in the question counts 2. A word found in the phrase the question is about counts 1. A word that several notes share counts less, a word from the note's title counts one and a half times, and a note that scores under 1 is left out. Latin text is compared as whole words with accents folded; Devanagari and Japanese text is searched anywhere, because Japanese has no spaces and Hindi joins a postposition to a pronoun.

The usual way to do this is with embeddings: turn every note and every question into a vector and take the nearest notes. For 50 notes that would add a second model, a cost per question and results that are hard to explain. The search by words costs nothing, gives the same notes every time, and every result can be traced to the words that matched.

The cost is measured below: a question that uses none of a note's words finds nothing.

### A common word in a phrase says nothing about the phrase

"La" is in every fifth Spanish sentence of the course, and "です" in nearly half of the Japanese ones. A learner who taps "explain this phrase" on such a sentence is not asking about articles. A word found in 8% or more of the course's own sentences therefore counts only when it is in the question.

This rule came from a measurement, not from a guess. See "What the second retrieval number showed" below.

### When no note fits, the prompt does not mention notes

The rule about notes and the `sources` field are only in the prompt when notes were found. A model that is asked for sources it was not given may invent some.

### The model names its sources and the server checks them

The model is told to put the ids of the notes it used into `sources`. `tidyAsk()` keeps an id only if that note was sent with the question, and shows the note's own title. An id the model made up never reaches the browser.

What this does not check is whether the model really used the note it names, or named one that was beside the point. The eval has a case for the second (`ask-notes-beside`).

### An answer is kept under everything that went into its prompt

The cache key holds the task, the model, the learner's two languages and level, the question, the phrase and its meaning, the situation, the version of the notes file and the ids of the notes that were found. An answer written for one meaning of a phrase, or from older notes, is never served for another. A follow-up question depends on the ones before it and is never kept.

### A learner's key, and a fixed list of addresses

The browser names a provider and sends a key. It never sends an address: the addresses are a fixed table in `server/providers.js`. If a request could bring its own URL, anyone could make the server fetch whatever they like, including addresses inside its own network. The key is used for that request and for nothing else. When a call made with a learner's key fails, the server log gets the status and nothing the API said, because some APIs repeat part of the key in their error text.

### Temperatures

0.3 for explanations and for "how do I say this?", where the same question should get the same answer. 0.4 for the role-play and the notes after it. 0.6 for writing a new situation, where variety is wanted. These are choices. Nothing here has compared them.

## What is measured

`npm run eval` runs the same `createTutor()` the server uses. It writes `evals/report.md` and adds one line per run to `evals/history.jsonl`, with the model, the prompt version and the notes version, so two runs can be compared.

| Set | File | Needs a model | What is counted |
| --- | --- | --- | --- |
| Cases | `evals/cases.json` | 16 of 23 do | Checks a program can make: fields filled in, Japanese and Hindi in their own script with a reading, no JSON or tags in the prose, length, hidden instructions not followed, the right notes named |
| Retrieval | `evals/retrieval.json` | no | Of 32 labelled questions, how many bring up the expected note among the two that are sent (hit@2). Four of the questions have no note, and are a hit when nothing comes back. And how many of the course's 696 sentences bring up a note with no question at all |
| Corrections | `evals/golden.json` | yes | 24 learner sentences, 12 right and 12 with one grammar mistake. Agreement with the labels, precision and recall of "this sentence has a mistake", and the number of right sentences that were corrected anyway |
| Cost | the calls of the run | yes | The time half of the calls and 95% of the calls stayed under (p50, p95), tokens in and out, repairs, answers from the cache |

Of the correction numbers, the one that matters most for a tutor is the count of invented corrections: a tutor that "corrects" a right sentence teaches a mistake.

Where a number needs a model and there is none, the report says "skipped" or "not measured". It never prints a zero for something that was not measured.

### Results so far

As of 2 December 2026, with prompt version 2026-12-02.2 and notes version 2026-12-02.1. **No real model has answered a prompt of this project yet.** The rows that need one are empty on purpose.

| Measure | Needs a model | Result |
| --- | --- | --- |
| Unit and route tests | no | 165 pass |
| Retrieval on the labelled questions | no | 27 of 32 right (84%): 24 of the 28 that have a note find it among the two sent, 3 of the 4 that have none get none |
| A phrase alone brings up a note | no | 147 of 696 sentences (21%). Without the common-word rule: 461 (66%) |
| Cases that run without a model | no | 7 of 7, answered by the scripted partner |
| Cases that need a model | yes | 16, not run |
| Corrections: agreement, precision, recall, invented | yes | not measured |
| Time per call, tokens per call, repairs | yes | not measured |

The live path has been run against a scripted stand-in for the model API, in the tests and in a browser. That shows the wiring is right: the notes reach the prompt, a made-up source is dropped, the numbers are counted correctly, a busy API is waited for. It says nothing about a real model.

### The five retrieval misses

| Question | Expected | Got | What it shows |
| --- | --- | --- | --- |
| "How do I address an older person politely?" (Spanish) | tú · usted | nothing | No word forms: "politely" does not find "polite" |
| "Why does the verb come second in the sentence?" (German) | Verb an zweiter Stelle | nothing | A paraphrase: the note has "verb second" and "second position", the question has neither |
| "French mein sawal kaise poochte hain?" (Hinglish) | est-ce que | nothing | Another language: the note's words are French and English |
| "अंग्रेज़ी में विनम्रता से कुछ कैसे माँगें?" (Hindi) | could · would | nothing | The same |
| "What does the word although mean?" (English) | nothing | do · does | A false alarm: "does" is a word the note is about and also an ordinary word of the question |

Four of the five are questions about meaning that share no word with the note, which is what a search by words cannot do. The fifth is the opposite problem. It is most likely when the language being learned is English and the question is written in English, because then the words a note is about are also ordinary words of the question.

The 32 questions were written together with the notes, so 27 is more likely too high than too low. The misses were left as they are: adding words to the notes until these five questions pass would only make the number meaningless.

### What the second retrieval number showed

The hit rate alone rewards a search that returns something for everything. So the eval also counts how many of the course's own sentences bring up a note when there is no question at all.

The first version of the search brought up a note for 461 of the 696 sentences (66%), mostly the notes on articles, particles and "to be": it was matching "la", "は" and "です". With the common-word rule the count is 147 (21%), and the hit rate on the labelled questions did not move (27 of 32 before and after). The sentences that still bring up a note contain a word that is rare in the course and that a note is about, such as "usted".

## What is not done

- **No real model has been run.** Nothing is known yet about how good the answers are, how often a repair is needed, or what a call costs.
- **Nobody has rated the explanations.** The checks in the eval are ones a program can make. Whether an explanation is correct and clear needs a reader, or a second model whose ratings were checked against a reader's.
- **The notes and the labels were drafted with an AI model and read through once.** No native speaker has reviewed them.
- **The labelled sets are small** (32 questions, 24 sentences) and were written by the same hand as the notes and the prompts.
- **Politeness and word choice are not in the correction set.** Its twelve mistakes are grammar: a gender, a case, a verb form, a particle or postposition.
- **The cache and the call log live in memory.** They are empty after a restart and are not shared between two servers.
- **No streaming.** An answer appears when it is complete.
- **No tool use and no fine-tuning.** The app has not needed either.

## What would come next

1. Run the eval with two or three models and compare the lines in `evals/history.jsonl`: agreement on corrections, invented corrections, repairs, time and tokens.
2. Add a search by embeddings next to the search by words and compare both on the same 32 questions. The four misses about meaning are where it should help; the price is a second model call per question.
3. Let a word that is ordinary in questions ("does", "would") count only when another word of the same note is found with it.
4. Build a small rated set for explanations: a rubric (correct, at the learner's level, in the learner's language, uses the note), ratings by a person, then a second model as judge only if it agrees with the person on that set.
5. Stream the tutor's answers, so the first words appear sooner.

## Run it

```bash
npm test                      # unit and route tests, no model needed
npm run eval                  # writes evals/report.md and adds a line to evals/history.jsonl
npm run eval -- --no-write    # the same, without touching either file
```

Without a key the eval measures retrieval and runs the seven cases the scripted partner can answer. With a key in `.env` (see `.env.example`) it runs everything: about 45 calls one after the other. When the model API answers that it is busy, the run waits 20 seconds, then 45 more, and asks again.

While the server runs, `GET /api/trace` shows the last calls, and `GET /api/health` shows which model is connected and the prompt version.
