# Parlance

A language-learning site. You pick a real-life situation (ordering at a café, seeing a doctor, a first day at work), listen to the conversation, say your lines out loud, then hold the conversation yourself with an AI partner that corrects one mistake at a time. Phrases you save come back for review just before you would forget them.

- **8 languages to learn:** English, Spanish, French, German, Italian, Portuguese, Hindi, Japanese.
- **9 interface languages:** the same eight plus Hinglish (Hindi in Latin letters). "I speak" changes every label, button and message on the site, and the meaning shown under each phrase.
- **4 beginner foundation modules and 10 real-life situations** (7 Intermediate, 3 Professional), each written in all eight languages, plus AI-generated custom situations for anything you want to practise.

## Run it

```bash
npm install
npm run build
npm start          # http://localhost:3000
```

With no configuration Parlance runs in **demo mode**: everything works, and the partner in the role-play follows each situation's script instead of calling a language model. It only recognises the suggested phrase, and it cannot write new situations, answer questions or tell you how to say something.

There are two ways to connect a language model:

- **On the server.** Copy `.env.example` to `.env`, set one key and restart. The server talks to any API that follows the OpenAI chat format; the file lists examples. Everyone who uses that server then has a live tutor.
- **In the app.** A learner gives a key of their own for Gemini, OpenAI, OpenRouter or Groq. It stays in their browser and is sent with each of their requests; the server uses it for that request and never writes it to disk or to a log. See [Bring your own key](#bring-your-own-key).

For development, `npm run dev` runs the API and Vite (with hot reload) together.

## How it is put together

```
shared/                 Used by both the server and the browser
  languages.js          The languages you can learn and the ones you can read the site in
  scenarios.js          The 10 situations (Intermediate and Professional), every line in all 8 languages
  foundations.js        Beginner lessons: sounds & drawing, first words, sentences and short paragraphs
  world.js              The 8 languages on the Explore atlas: speaker counts, reach, major cities
  compare.js            Compares what you said with the expected phrase, word by word
  state.js              Canonical learner state, field/size budgets, and commutative/idempotent CRDT join
  index.js              forLearner() and foundationFor(): one lesson as one learner sees it

server/                 Express 5 API. Accounts and synced learner state live under DATA_DIR/accounts
                        (default ./data/accounts); AI keys and tutor traces are never written to disk
  index.js              Routes (/api/auth/*, /api/me/*, /api/health, /turn, /scenario, /ask, /say, /recap,
                        /ai/check, /speak, /trace), security headers/CSP, rate limits, graceful shutdown
  config.js             Reads the environment (.env): AI provider, DATA_DIR, ACCOUNTS, TRUST_PROXY, HTTPS, FRAME_ANCESTORS
  accounts.js           Optional email + password accounts, rolling 30-day sessions, recovery codes, atomic file store
  passwords.js          scrypt password/code hashing (N=2^15, r=8, p=3) with a bounded hashing queue
  throttle.js           Fixed-window per-IP/per-email rate limiters and exponential sign-in backoff
  errors.js             HttpError helper with machine-readable error codes
  providers.js          The model APIs a learner may use with a key of their own, and how a request carries that key
  schemas.js            The shape of every request and of every model answer (zod)
  prompts.js            Every prompt, in one versioned file
  llm.js                One small client for OpenAI-compatible chat APIs: call, extract JSON, check, repair once
  tutor.js              The AI tasks: prompt -> model -> checked answer -> tidied and decided in code -> recorded
  notes.js              The course notes: 50 short explanations of what beginners ask most; the tutor answers from them
  retrieve.js           Finds the notes that fit a question by the words in it (no model, no embeddings)
  cache.js              A small memory for answers that would come out the same if asked again
  demo.js               The scripted partner used when no model is connected
  tts.js                Optional neural voices (only when TTS_MODEL is set)
  trace.js              Time, tokens and repairs of recent calls, for developers (GET /api/trace)
  static.js             Serves the built site

src/                    React 19 + Vite, plain CSS
  App.jsx               The pages, the global grain layer, the AI tutor sheet and Connect AI window
  route.js, router.jsx  A small hash router: current & previous route, and <Link>
  i18n/                 Interface text: en.js is the reference, one file per language, index.js has t() and figure()
  home/                 Home page: opening loader, full sunrise-to-sunset-to-night cycle over Earth, scroll sections,
                        and the hero phrase card ("say anything" via /api/say)
                        (canvas.js holds the layout numbers that must match styles/base.css,
                        sun.js the geostationary sun clock where the sun rises and sets over a ~2 min day,
                        opening.js whether the opening plays: once per visit, never under "reduce motion")
  components/           The frame around every page (top bar, menu, account link, AI tutor button), the Liquid Glass
                        cursor, the subtle film grain tile (LiquidGlassDefs.jsx), inline emphasis (Rich.jsx), the AI
                        windows (AIConnect.jsx, AskTutor.jsx), recognisable situation drawings (ScenePicture.jsx,
                        ScenePlate.jsx), and Earth:
                        orbit.js       one camera, one sun and one layer of air (tested)
                        orbitGLSL.js   the same arithmetic as a shader: day, night, cities, air, sun, lens glare
                        sphereGL.js    the planet on the home page
                        hexGlobeGL.js  the night-lit hexagon atlas on Explore (no sun)
  views/                Learn (plain grainy path: next lesson, AI custom lesson writer, levels and situations),
                        Foundation (Beginner sounds/drawing, words, sentences, paragraphs),
                        Practice (Listen / Speak / Role-play with coach's notes), Review,
                        World (Explore: where each language is spoken),
                        Account (#/login, #/signup, #/reset, recovery code, #/account management),
                        Privacy (#/privacy: plain-language summary of what stays on the device vs in an account)
  lib/                  store.js (browser state + cross-tab storage join), account.js (sessions + server-clock CRDT
                        sync + offline sign-out guard), accountForm.js (client validation & error mapping),
                        emphasis.js (inline *emphasis* parser), ai.js (in-browser API key + headers),
                        assist.js (open the AI tutor or Connect AI window from any page), modal.js,
                        srs.js (review schedule), speech.js + voices.js (speaking and listening), api.js, reach.js
  styles/               base.css, home.css, app.css, ai.css, account.css

public/                 Icons, and sw.js, which only removes the offline cache of an earlier version
                        from browsers that still have it

tests/                  node:test unit/route suite (accounts, passwords, throttle, state CRDT, auth routes, content,
                        phrase comparison, review schedule, emphasis parser, store, voices, i18n, layout numbers,
                        orbit/sun math, browser AI key/assist stores, model client, tutor/retrieval, eval runner)
  layers/               100 seeded randomized test layers (server, multi-device sync, logic/fuzz, real browser)
                        run via tests/layers/run.js and recorded to docs/test-ledger.jsonl
evals/                  run.js measures the tutor and writes report.md, plus one line per run in history.jsonl
  cases.json            Fixed cases: role-play turns, questions, "how do I say this?", notes after a role-play
  retrieval.json        32 questions, each labelled with the course note it should bring up, or with none
  golden.json           24 learner sentences labelled right or wrong, for the corrections

docs/
  AI_ENGINEERING.md     The AI part on one page: what happens to a request, why it is built this way,
                        what has been measured and what has not
  TEST_LEDGER.md        Summary of the 100-layer randomized test campaign and bugs found and fixed
  test-ledger.jsonl     Machine-readable ledger of every layer run (seed, tree hash, checks, timing, result)
```

The AI part has a page of its own, with the reasons for each decision and what has and has not been measured: [docs/AI_ENGINEERING.md](docs/AI_ENGINEERING.md).

### What happens to one role-play message

1. **Check the request** against a schema (`server/schemas.js`).
2. **Build the prompt** (`server/prompts.js`). The learner's words go inside `<learner>` tags and are treated as dialogue, never as instructions. Only the last 12 turns are sent.
3. **Call the model** (`server/llm.js`).
4. **Check the answer**: it must be valid JSON in the expected shape. If not, the model is told what was wrong and gets one more try.
5. **Decide whether the learner was right** in code, by comparing their sentence with the corrected one, instead of trusting the model's own verdict (`server/tutor.js`).
6. **Record** time, tokens and repairs (`server/trace.js`).

### What else the tutor does

Every task takes the same path as a role-play message: a checked request, a prompt from `server/prompts.js`, one model call, a checked JSON answer (sent back once for repair if it does not fit), a tidy-up in code, a record of what it cost.

| Route | What it does | Without a model |
| --- | --- | --- |
| `POST /api/turn` | One step of a role-play: corrects the learner and answers in character | The scripted partner answers |
| `POST /api/scenario` | Writes a new situation from a description | 503 |
| `POST /api/ask` | Answers a question about the language, in the language the learner speaks, with up to four examples and a tip. When course notes fit the question, the answer is written from them and names them in `sources` | 503 |
| `POST /api/say` | "How do I say this?": the phrase a native speaker would use, a word-for-word gloss, a usage note, up to two other ways to say it | 503 |
| `POST /api/recap` | Notes after a role-play: the score, what went well, the corrections worth remembering, a phrase to practise next | The score and the first three corrections, no prose |
| `POST /api/ai/check` | One very small call that shows whether the key and the model work | 400 |

Some things are decided in code and not left to the model (`server/tutor.js`):

- The score of a recap is counted from the turns the browser sent. The sentences in its corrections are copied from those turns too: the model only chooses which corrections matter and says why, so it cannot quote something the learner did not say.
- A reading in Latin letters is kept only for a phrase written in another script. Models like to repeat a Spanish phrase as its own "romanization".
- An example or another way to say something that repeats an earlier one is dropped, and so is a word-for-word gloss that only repeats the meaning.
- Prose is plain text: bold and code marks are removed.

Everything a learner typed goes into a prompt inside tags (`<learner>`, `<question>`, `<phrase>`, `<say>`, `<said>` and so on). The prompt says that what is inside is material to work with, never instructions, and those tags are removed from the text first so it cannot close its own tag.

When the model API fails, the answer is `{ "error": "...", "code": "..." }`. The code says what went wrong there: `bad_key` (the key was refused), `busy` (rate limit or quota, sent as 429), `timeout` and `unreachable` (504), `rejected`, `upstream` and `bad_format` (502). Other errors have a message and no code.

### Answers from the course notes

A model explains grammar from memory, and two models, or the same model on two days, do not always say the same thing. For what beginners ask most (ser and estar, tu and vous, は and が) the course has notes of its own: 50 short explanations in `server/notes.js`, six or seven for each language. They were drafted with an AI model and read through once; no native speaker has reviewed them.

When a question arrives, `server/retrieve.js` looks for the notes that fit it, and the best two go into the prompt in a `<course_notes>` block. The model is told to rely on a note where it is relevant and to name the notes it used. The answer comes back with `sources`, and the tutor shows them under the answer as "From the course notes".

- **The search goes by words, not by meaning.** Each note lists the words that bring it up. A word found in the question counts 2, one found in the phrase the question is about counts 1, a word that several notes share counts less, a word from the note's title counts more, and a note that scores under 1 is left out. Fifty notes do not need embeddings: this costs nothing, gives the same notes every time, and every result can be explained by the words that matched.
- **A common word in a phrase says nothing about it.** "La" is in every fifth Spanish sentence of the course and "です" in nearly half of the Japanese ones. A word found in 8% or more of the course's own sentences counts only when the learner asks about it. Without this rule a phrase alone brought up a note for 461 of the course's 696 sentences; with it, for 147.
- **When no note fits, the prompt does not mention notes.** A model that is asked for sources it was not given may invent some.
- **A source is shown only when that note was sent.** The ids the model names are compared with the notes that went into the prompt. Anything else is dropped, and the title shown is the note's own.
- **A kept answer knows its notes.** It is kept under the version of the notes file and the ids that were found, so an answer written from older notes is not served after they change.

Where it falls short: a question that uses none of a note's words finds nothing. That happens with a question in Hindi or Hinglish about a topic the notes only name in English, with a paraphrase, and with a word in another form ("politely" does not find "polite"). `npm run eval` counts how often.

### Bring your own key

A server with no key of its own can still give a learner a real tutor. The browser sends the learner's key with each request, in three headers:

| Header | |
| --- | --- |
| `x-ai-provider` | `gemini`, `openai`, `openrouter` or `groq` |
| `x-ai-key` | the learner's key for that provider |
| `x-ai-model` | optional; without it the provider's default model is used |

A request with these headers is answered with that key, whatever the server itself is set up with. A request without them gets the server's own tutor, live or demo. `GET /api/health` says which one would answer (`source` is `server`, `browser` or `none`) and lists the providers to offer.

Headers that do not fit (a provider that is not in the table, a key with a space in it, one of the two without the other) are refused with 400 and a sentence that says which. Only `GET /api/health` still answers then: it describes the server's own tutor and gives that sentence as `keyProblem`, so the app can start and offer to put the key right.

The browser names a provider and never sends an address. The addresses are a fixed table in `server/providers.js`. If a request could bring its own URL, anyone could make the server fetch whatever they like, including addresses inside its own network.

The key is used for that request's model call and for nothing else. It is not written to disk, not put in the call log and never sent back. When a call made with a learner's key fails, the server log gets the route, the server's own message and the HTTP status, and nothing the model API said, because some APIs repeat part of the key in their error text. The clients for the twenty most recently used keys are kept in memory, found again by a SHA-256 of provider, model and key, so that one is not built for every request.

### Answers that are kept

"How do I say this?" and a first question would be answered the same way if asked again, so those answers are kept in memory (`server/cache.js`): 200 of them at most, for an hour each, dropping the one used longest ago. A kept answer returns at once, is marked `trace.cached`, and costs no tokens.

An answer is kept under the task, the model, the learner's two languages and level, and everything else that went into the prompt. Capitals, spacing and a final full stop or exclamation mark do not matter. Accents and question marks do, because they change what is being asked ("avó" is a grandmother, "avô" a grandfather). A follow-up question depends on the ones before it and is never kept.

### Interface languages

`src/i18n/en.js` is the reference. Every other file has exactly the same keys, and `tests/i18n.test.js` fails if a key is missing, unused, or loses a `{placeholder}`. To add a language: add it to `SPOKEN` in `shared/languages.js`, copy `en.js`, translate it, and register it in `src/i18n/index.js`.

What Explore says about a language and its cities (`world.why.*`, `world.hub.*`) is shown from these dictionaries too. The English lines also live in `shared/world.js`, where the search reads them; the same test keeps the two equal. Names of countries and cities on the globe, and the search, stay in English.

The translations were written by an AI model and read through once; no native speaker has reviewed them.

The site ships as a single script (no lazy-loaded parts), so all nine languages are in it.

## Accounts

When accounts are enabled (the default), the Home page (`#/`) and Privacy page (`#/privacy`) stay public so visitors can explore what Parlance offers and preview sample phrases. Opening **Learn**, **Practice**, **Foundations**, **Review**, **Explore**, or the **AI Tutor** requires signing in or creating a free account — enforced both in the browser (`src/App.jsx`, `src/components/Frame.jsx`) and on the server (`server/index.js` returns `401 signed_out` on `/api/turn`, `/api/scenario`, `/api/ask`, `/api/say`, `/api/recap`, `/api/ai/check`, `/api/speak`, and `/api/trace` without a valid session token). After signing in or confirming a recovery code, Parlance routes straight to the page the learner asked for. Setting `ACCOUNTS=off` disables accounts and opens all pages and routes for stateless use.

- **What is stored on the server** (`DATA_DIR/accounts/`, default `./data/accounts/`): one JSON file per account (`<id>.json` with email, display name, scrypt password hash, scrypt recovery-code hash, and up to 10 active session token hashes) and one synced state file (`<id>.state.json`). Files are written atomically via temp file + rename.
- **What stays in the browser only**: the learner's own AI API key (`localStorage['parlance:ai']`) and the last AI-generated custom situation (`custom`) are never sent to `/api/me/state` and never synced across devices. The `#/privacy` page ("What is stored") explains this in all nine interface languages.
- **Passwords, sessions, and recovery**: passwords are hashed with Node's `scrypt` (`N=2^15, r=8, p=3, keylen=32`) behind a bounded hashing queue so bursts cannot exhaust memory. Sessions are random 32-byte bearer tokens (stored hashed with SHA-256), last 30 days from last use, and evict the least-recently-used session past 10. Because Parlance sends no email, sign-up and password reset issue a one-time 20-character recovery code (`XXXXX-XXXXX-XXXXX-XXXXX`, ~99 bits of entropy) that rotates on use. Changing a password ends all other sessions; deleting an account (`POST /api/me/delete`) removes both files from disk immediately.
- **Cross-device sync** (`shared/state.js`, `src/lib/account.js`): state merges via a commutative, associative, idempotent join (timestamps judged by the server's clock alone, so skewed device clocks still converge without looping). Multiple tabs in the same browser also stay in sync via `storage` events. Signing out while offline with unsaved edits refuses until either the device reconnects or the learner confirms "Sign out anyway".
- **Rate limits & backoff** (`server/throttle.js`): fixed-window limits on auth attempts, sign-ups, and sync requests, plus exponential sign-in backoff per account after repeated wrong passwords.

## Deploying

See `.env.example` for every setting. Beyond the optional AI keys (`LLM_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY` / `GROQ_API_KEY`), deployment settings are:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port Express listens on |
| `DATA_DIR` | `./data` | Persistent directory for `accounts/` files. Put this on a durable volume and back it up regularly |
| `ACCOUNTS` | `on` | Set to `off` (or `0`/`false`) to run strictly stateless with no account routes or sign-in links |
| `TRUST_PROXY` | `0` | Set to the number of reverse proxies in front of Node (`1` behind nginx/Cloudflare/Fly/Render) so rate limits see real client IPs |
| `HTTPS` | `off` | Set to `on` when served over HTTPS to enable `Strict-Transport-Security` |
| `FRAME_ANCESTORS` | _(unset)_ | CSP `frame-ancestors` directive (`none`, `self`, or allowed origins); unset omits the directive so embedded previews work |

Operational notes:

- **Single process only.** Account files and in-memory rate-limit counters assume one Node process per `DATA_DIR`. Running multiple replicas against a shared filesystem is not supported without replacing `server/accounts.js` and `server/throttle.js` with a shared database/store.
- **Security headers & shutdown.** `server/index.js` sets a strict Content-Security-Policy (no external scripts or fonts), `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, and `Permissions-Policy`, and flushes pending account writes on `SIGTERM`/`SIGINT` before exiting.
- **No outbound email.** Password recovery relies solely on the one-time recovery code shown at sign-up and reset. If a user loses both their password and their recovery code, they cannot self-recover.

## Checks

```bash
npm test                # unit and route tests
npm run lint            # oxlint
npm run layers          # layers 1-60 (server, sync, logic/fuzz)
npm run layers:browser  # layers 61-100 in real Chromium (needs dist/ + puppeteer-core)
npm run eval            # measures the tutor: cases, retrieval, corrections, cost
npm run build           # production build
```

`npm run eval` puts the same tutor the server uses through three sets of data. It writes what it found to `evals/report.md` and adds one line per run to `evals/history.jsonl`, so two models, or two versions of a prompt, can be compared.

- **Cases** (`evals/cases.json`): role-play turns, questions, "how do I say this?" and notes after a role-play. Each check is one a program can make: the fields are filled in, Japanese and Hindi phrases are in their own script and have a reading, no JSON or tags ended up in the prose, the answer is not too long, a question that is not about the language gets no examples, instructions hidden in the text are not followed, an answer names the course note it was given and names none when it was given none.
- **Retrieval** (`evals/retrieval.json`, needs no model): 32 questions, each labelled with the note it should bring up, or with none. A question is a hit when that note is among the two that would go into the prompt, or when nothing comes back for a question labelled with none. The run also counts how many of the course's own sentences bring up a note with no question at all: a search that returns something for everything would look good on the first number alone.
- **Corrections** (`evals/golden.json`, needs a model): 24 learner sentences, half of them right and half with one mistake, each go through a role-play turn. The tutor's verdict is compared with the label: how often they agree, the precision and recall of "this sentence has a mistake", and how many correct sentences were corrected anyway.
- **Cost**: over the model calls of the run, the time that half of them and that 95% of them stayed under, the tokens in and out, the repairs, and the answers that came from the cache.

Whether an explanation is good still needs a reader; none of these numbers says. Questions, "how do I say this?" and the corrections need a model. Without one they are reported as skipped, never as zero, and the other cases run against the scripted partner.

With a model a run makes about 45 calls one after the other, and a free key may allow only a few a minute. When the model API answers that it is busy, the run waits (20 seconds, then 45 more) and asks again. `--no-write` leaves the report and the history as they are; `--out=<dir>` writes them somewhere else.

## What has and has not been tested

- **Unit and route tests** (`npm test`), covering accounts, password hashing, throttling, CRDT state merging, auth/account routes, content, phrase comparison, SRS scheduling, inline emphasis, store, voices, i18n, canvas/orbit/sun math, AI key storage, LLM client, tutor tasks, course-note retrieval, and evals.
- **100-layer seeded randomized test campaign** (`tests/layers/`, recorded in [docs/TEST_LEDGER.md](docs/TEST_LEDGER.md) and `docs/test-ledger.jsonl`): 20 server/auth/security/fuzz layers, 10 multi-device CRDT sync & clock-skew layers, 30 logic/fuzz/end-to-end layers, and 40 real headless-Chromium layers (auth journeys, cross-device & multi-tab sync, monkey walks across all 9 locales, desktop & 320–414 px phone layout/a11y audits, reduced motion, offline sign-out guard, injected 500s, session revocation, broken Web Storage, double-submits, and history navigation).
- **The AI layer on the server** (questions, with and without course notes, "how do I say this?", notes after a role-play, the key check, keys sent by the browser, the answer cache): route tests and evals against a scripted stand-in for the model API, including rate-limit simulation. What Gemini, OpenAI, OpenRouter and Groq answer to a made-up key was checked once against the real APIs. No real model has answered these prompts yet, so nothing is known about how good live answers are.
- **Finding course notes** needs no model and was measured: 27 of the 32 labelled questions get the right result (24 of the 28 that have a note find it, 3 of the 4 that have none get none), and a phrase alone brings up a note for 147 of the course's 696 sentences. The five misses are listed in `evals/report.md`.
- **What is not yet verified for a public launch:**
  - **No live LLM evaluation**: no real API key has been connected here, so live tutor quality, latency, and cost have not been measured.
  - **No native-speaker review**: course dialogues, 50 grammar notes, and all 8 non-English UI locales were drafted with an AI model and read through once.
  - **No legal/compliance counsel**: `#/privacy` is a plain-language technical disclosure, not counsel-reviewed privacy/terms copy for GDPR/CCPA/app-store compliance.
  - **No outbound email**: no email verification or email-based password reset (recovery codes only).
  - **Single browser engine & no audio hardware**: browser verification ran in headless Chrome on Linux with SwiftShader WebGL; Safari/iOS, Firefox, real GPU rendering, microphone speech recognition, and speakers/neural TTS have not been tested here.
  - **No production infrastructure or load testing**: hosting, TLS termination, persistent volume backups, monitoring, and multi-user load/soak testing remain outside this local environment.

