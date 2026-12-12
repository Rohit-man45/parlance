# Parlance — 100-Layer Randomized Test Ledger

- **Master campaign seed:** `20261202` (layer `i` receives deterministic FNV-1a seed `seedFor(20261202, i)`)
- **Final verified code tree hash:** `2ed08df254c5` (all 100 entries in [`docs/test-ledger.jsonl`](./test-ledger.jsonl) share this exact hash)
- **Node version:** `v22.23.5`
- **Final confirmation result:** **100 / 100 passed**, **0 failed**, **64,970 checks**, **722.8 s** cumulative layer runtime

| Kind | Layers | Passed | Checks | Runtime |
| --- | ---: | ---: | ---: | ---: |
| `server` (layers 1–20, 60) | 21 | 21 | 3,909 | 31.4 s |
| `sync` (layers 21–30) | 10 | 10 | 303 | 59.1 s |
| `logic` (layers 31–59) | 29 | 29 | 60,182 | 10.5 s |
| `browser` (layers 61–100) | 40 | 40 | 576 | 621.8 s |
| **Total** | **100** | **100** | **64,970** | **722.8 s** |

## Reproducing any entry

```bash
# Run layers 1–60 (server, sync, logic — no browser required)
npm run layers

# Run browser layers 61–100 (requires dist/ from npm run build + Chrome + puppeteer-core)
npm run layers:browser

# Reproduce any single ledger row with its exact seed
node tests/layers/run.js --only=36 --layer-seed=276099477
```

## Real bugs found and fixed during this rollout round

Every item below was a genuine defect in product code (not test harnesses), attributed honestly to the check that surfaced it:

### Caught by the 100-layer randomized campaign
1. **`src/lib/srs.js` (`schedule`) — Layer 36 (seed `276099477`):** Grading `good` after an `easy` first review shrank the interval backwards from 4 days to 3 days. Fixed to preserve non-decreasing intervals on passing grades, with a regression test in `tests/srs.test.js`.
2. **`src/lib/emphasis.js` (extracted from `src/components/Rich.jsx`) — Layer 50 (seed `377059381`):** Runs of 3+ unmatched asterisks (e.g. `***` before `*a*`) were misparsed as emphasized `*`. Fixed using odd split-index parsing, with a regression test in `tests/emphasis.test.js`.
3. **`src/styles/account.css` & `src/styles/home.css` (phone top-bar collision) — Layers 79, 92, 94 (seeds `2575221660`, `2354846947`, `2455512661`):** `.chrome-acct { display: inline-flex }` in `account.css` (imported after `home.css`) overrode `@media (max-width: 640px) { .chrome-link { display: none } }`, keeping `#nav-account` in `.chrome-tr` and colliding into `.chrome-tl` (`Parlance`) at 320–390 px; at 320–380 px, verbose native language names (`Français`, `Português`) in `.chrome-lang` also collided with `.chrome-tl`. Fixed by hiding `.chrome-acct` at `<= 640px`, tightening `.chrome-tr` gap to `10px` at `<= 640px`, and hiding `.chrome-lang` at `<= 380px` (both Account and language picker remain in the Menu drawer).
4. **`src/views/Account.jsx` (synchronous double-submit race) — Layer 100 (seed `720138195`):** `Entry.submit`, `useAction`, and `LeaveCard.leave` checked React state (`pending` / `state.busy` / `leaving`), which does not flip synchronously within the same event tick; rapid same-tick double-clicks fired duplicate `POST /api/auth/signup` requests and produced HTTP 409 console errors. Fixed with synchronous `useRef(false)` guards (`submitRef`, `busyRef`, `leavingRef`).
5. **`src/styles/ai.css` & `src/styles/app.css` (phone input auto-zoom risk) — Layer 94 (seed `2455512661`):** `#home-say` (`.phrase-say input`, 15 px at `<= 640px`) plus `.connect`, `.tutor-form`, `.custom-form`, `.speak-form`, `.composer`, and `.explore-search` inputs were 13–15 px on mobile widths, which causes iOS Safari to auto-zoom on focus. Fixed to `font-size: 16px` under `@media (max-width: 640px)`.

### Caught by the new account/sync unit tests (`tests/*.test.js`)
6. **`server/accounts.js`, `server/schemas.js`, `src/views/Account.jsx` (`tidyEmail` non-idempotence) — `tests/accounts.test.js`:** Single-pass `.normalize("NFKC").trim().toLowerCase()` was not idempotent for code points like `J\u030c` / `T\u0308` / `Ϊ́`, causing immediate 401 on login after sign-up. Fixed with a trailing `.normalize("NFKC")` (verified across U+0000..U+2FFFF).
7. **`server/accounts.js` (`logout` spurious disk write) — `tests/accounts.test.js`:** `logout(unknownToken)` rewrote `<id>.json` on disk even when no matching session existed. Fixed to skip writing when absent.
8. **`server/accounts.js` (concurrent login during hash renewal) — `tests/accounts.test.js`:** Concurrent logins during an scrypt parameter renewal rejected the second request with `401 wrong_login`. Fixed with an in-memory `passwordGen` map distinguishing hash renewal from password changes.
9. **`server/accounts.js` (sticky rejected `dummy` / `ready` promise) — `tests/accounts.test.js`:** `dummy ??= hashPassword(...)` permanently cached a rejected `503 busy` promise when the hashing queue saturated. Fixed to clear cached promises on error.
10. **`server/accounts.js` (concurrent sign-up `maxAccounts` bypass) — `tests/accounts.test.js`:** Concurrent sign-ups could exceed `maxAccounts` before files landed on disk. Fixed with a synchronous `creating` reservation map.
11. **`server/index.js` (`POST /api/auth/logout` with `ACCOUNTS=off`) — `tests/auth-routes.test.js`:** Returned `204` instead of `503 accounts_off` when accounts were disabled. Fixed.
12. **`server/passwords.js` (damaged scrypt records & hex comparison) — `tests/passwords.test.js`:** `verifyPassword` threw `RangeError` on damaged `N/r/p` parameters, and `sameHex("abc", "ab")` returned `true`. Fixed with strict parameter validation and even-length `/^[0-9a-f]+$/i` hex checks.
13. **`shared/state.js` (trim-before-slice & prototype-chain keys) — `tests/state.test.js`:** `cleanCards` checked `.trim()` before slicing to `LIMITS.text` (non-idempotent on leading spaces), and `joinStates`/`settle` did plain lookups without `Object.hasOwn` (breaking on keys like `toString` or `__defineSetter__`). Fixed with slice-before-trim and `Object.hasOwn` everywhere.

### Caught by first headless visual pass & design review
14. **`server/index.js` (CSP blocked Vite-inlined font) — first headless Chrome pass of `#/login`:** `font-src 'self'` blocked a small Vite-inlined `data:` woff2 font, producing a CSP error on every page. Fixed to `font-src 'self' data:`.
15. **`shared/state.js`, `src/lib/store.js`, `src/lib/account.js` (clock-skew infinite sync loop) — review + mutation-confirmed by Layer 24 (593 requests in 10 s, never settled):** Devices skewed > 1 day clamped timestamps by their own clock and looped forever against the server. Fixed so the server returns `now` and clients clamp strictly by the server clock (`latest = serverNow + AHEAD`).
16. **`shared/state.js` & `server/index.js` (field limits & body size mismatch) — review:** Old per-field limits truncated AI-generated phrases while max valid state could exceed the 1 MB JSON body cap. Aligned field limits with `server/schemas.js`, added `cardChars` / `goneChars` budgets + `STATE_BYTES = 4_000_000`, gzipped state responses >= 2 kB, and checked auth before reading large `PUT` bodies.
17. **`src/lib/account.js` (guest profile overwriting account profile) — review:** A passing guest browser could overwrite an existing account's chosen languages/level on first sign-in. Fixed so the account profile wins at first meeting and new accounts stamp `profileAt`.
18. **`src/lib/account.js` & `src/views/Account.jsx` (silent offline data loss on sign-out) — review:** Signing out while offline silently discarded unsaved edits. Fixed so `signOut()` refuses with `code: "unsaved"` unless confirmed with `{ force: true }`.
19. **`src/lib/store.js` (two-tab `localStorage` clobbering) — review:** Two tabs of one browser overwrote each other's state. Fixed with cross-tab `storage`-event CRDT joins and monotonic `epoch` bumps on reset.
20. **`server/accounts.js` (session eviction order) — review:** The 11th session evicted the oldest sign-in (`createdAt`) instead of the least-recently-used session (`seenAt`). Fixed to sort by `seenAt`.
21. **`server/index.js` (stale route comment) — review:** Header comment still referenced `DELETE /api/me` after moving to `POST /api/me/delete`. Fixed.

## All 100 layers (final run on tree `2ed08df254c5`)

| # | Kind | Result | Checks | Time | Seed | Layer & Notes |
| ---: | --- | --- | ---: | ---: | ---: | --- |
| 1 | `server` | pass | 265 | 777 ms | `348509659` | random account operations stay in step with a model of accounts, passwords, codes and sessions — _115 operations across 4 addresses, 2 accounts alive, 9 ended tokens verified_ |
| 2 | `server` | pass | 85 | 653 ms | `365287278` | sessions roll forward with use, expire after 30 idle days, and evict least-recently-used past 10 — _rolling session lived 108d across 7 hops; 4 LRU evictions verified against exact seenAt order_ |
| 3 | `server` | pass | 109 | 484 ms | `382064897` | accounts, sessions and progress survive restarts, stray tmp files clear, and one corrupt file isolates — _6 restarts with stray .tmp cleanup and corrupt-file isolation verified_ |
| 4 | `server` | pass | 350 | 1963 ms | `398842516` | email spellings fold to one account, Unicode addresses work, and malformed ones fail on field email — _20 random accounts x 3 variants, 5 Unicode addresses, 14 malformed addresses x 3 routes_ |
| 5 | `server` | pass | 102 | 472 ms | `415620135` | password rules hold across signup, change and reset, and NFKC-equivalent passwords sign in — _11 valid passwords accepted, 29 weak passwords rejected, NFKC + change/reset checked_ |
| 6 | `server` | pass | 372 | 1808 ms | `432397754` | recovery codes have unambiguous format, work once in casual spellings, rotate, and wrong codes change nothing — _80 unique codes checked, 12 full casual-reset + regeneration cycles verified_ |
| 7 | `server` | pass | 49 | 408 ms | `449175373` | guessing brakes double waits, isolate other accounts and IPs, enforce crowd limits, and recover with time — _free=3, base=20s, max=80s, crowd=12: login/reset/confirm/signup brakes verified_ |
| 8 | `server` | pass | 17 | 464 ms | `197511088` | concurrent signups, sign-ins, renames, state joins and deletes leave consistent files and zero 5xx — _9 racing signups, 8 parallel state PUTs joined cleanly, delete race left 2 valid JSON files_ |
| 9 | `server` | pass | 274 | 660 ms | `214288707` | random malformed and revoked Authorization headers never pass auth or mutate an account — _144 fuzzed auth requests across 18 bad headers and 8 routes_ |
| 10 | `server` | pass | 22 | 311 ms | `2658124017` | ACCOUNTS=off disables all account routes cleanly, and maxAccounts caps signups across restarts — _ACCOUNTS=off checked on 11 routes; maxAccounts=2 verified across restart and delete_ |
| 11 | `server` | pass | 324 | 1379 ms | `2641346398` | random JSON bodies on auth and account routes never 5xx, never pollute prototypes, and keep the account intact — _160 random JSON bodies sent across 7 routes; zero 5xx, account intact_ |
| 12 | `server` | pass | 251 | 492 ms | `2624568779` | malformed raw bodies, bogus encodings, deep JSON and wrong content types return 4xx JSON quickly — _85 hostile raw requests across 17 payload classes; all 4xx JSON within timeout_ |
| 13 | `server` | pass | 553 | 624 ms | `2607791160` | random and hostile states sent to PUT /api/me/state stay clean, within limits, and match the join model — _60 hostile state PUTs verified against join model, final rev 10_ |
| 14 | `server` | pass | 11 | 592 ms | `2725234493` | body size limits hold for small routes and maximal states, and unauthenticated large PUTs fail 401 — _32 kB & 4.0 MB limits verified; 1055 kB 3-byte-UTF8 state round-tripped (400 cards)_ |
| 15 | `server` | pass | 192 | 289 ms | `2708456874` | random methods and hostile /api paths never 5xx, carry no-store, and answer 404 JSON when unknown — _85 raw method/path requests checked; zero 5xx, no-store enforced_ |
| 16 | `server` | pass | 263 | 8515 ms | `2691679255` | every response sends strict security headers, HSTS follows HTTPS=on, and FRAME_ANCESTORS resists injection — _verified headers across 6 status classes and 5 HTTPS/FRAME_ANCESTORS configs_ |
| 17 | `server` | pass | 267 | 9766 ms | `2674901636` | static file serving blocks path traversal, serves exact compressed assets, and enforces cache headers — _9 traversal probes blocked; 39 built assets verified (identity, HEAD, br, gzip)_ |
| 18 | `server` | pass | 166 | 464 ms | `2523903065` | demo tutor enforces sign-in, completes random role-plays, counts recaps, and refuses invalid inputs — _unauth gate + 8 random demo conversations (40 turns), recaps + 503/404/400 guards verified_ |
| 19 | `server` | pass | 160 | 486 ms | `2507125446` | misbehaving upstream models and hostile X-AI headers never produce 500 or break /api/health — _36 misbehaving-model probes + markup sanitization + 5 hostile X-AI header sets verified_ |
| 20 | `server` | pass | 31 | 613 ms | `2758936826` | general tutor rate limiter caps POSTs per IP, spares GET and account routes, and honors TRUST_PROXY — _RATE_LIMIT_PER_MIN=4 verified with and without TRUST_PROXY_ |
| 21 | `sync` | pass | 3 | 6468 ms | `2775714445` | moving between devices that are in step gives exactly what one device alone would hold — _56 actions with 0 resets; 13 progress keys, 5 phrases, 2 removals remembered_ |
| 22 | `sync` | pass | 39 | 3731 ms | `2725381588` | two devices used at the same time end with the same state, and nothing either did is lost — _108 actions, 13 progress keys, 8 phrases, rev 26_ |
| 23 | `sync` | pass | 46 | 3988 ms | `2742159207` | three devices with a network that comes and goes lose nothing and agree once it is back — _114 actions, 5 outages, "offline" was shown; 14 progress keys, 9 phrases, rev 15_ |
| 24 | `sync` | pass | 36 | 6397 ms | `2691826350` | devices with wrong clocks still end with the same state and then stop sending — _clocks off by 400d, -400d, -2d; 69 actions, 27 saves, rev 27_ |
| 25 | `sync` | pass | 54 | 21306 ms | `2708603969` | starting over reaches every device, nothing from before returns, and a visitor cannot wipe an account — _3 devices, 4 resets, then a visitor who had pressed it 8 times_ |
| 26 | `sync` | pass | 32 | 5289 ms | `2658271112` | a visitor's progress joins the account they sign in to, and never leaks into anybody else's — _15 things done as a visitor joined; 13 traces in Ana's account, 3 in Ben's_ |
| 27 | `sync` | pass | 9 | 2824 ms | `2675048731` | safe sign-out guards unsaved offline progress, and reloads resume sessions and recover or expire cleanly — _offline unsaved guard, force sign-out, reload sync, and revoked-on-resume verified_ |
| 28 | `sync` | pass | 6 | 4680 ms | `2624715874` | incremental edits send small deltas, and two devices over cardChars converge cleanly and stop — _delta 327 B vs full 59814 B; over-limit merge settled at 272 cards (699544 chars)_ |
| 29 | `sync` | pass | 67 | 882 ms | `2641493493` | two tabs sharing localStorage join concurrent edits without losing work and reload on session change — _31 concurrent dual-tab rounds joined cleanly, reset + session-change reload verified_ |
| 30 | `sync` | pass | 11 | 3576 ms | `175433763` | rename, password change, recovery, deletion and blocked storage all behave cleanly alongside sync — _rename, changePassword, recover, deleteAccount, and storage-blocked sync all verified_ |
| 31 | `logic` | pass | 400 | 213 ms | `158656144` | joinStates is commutative across random states, epochs, ties and inherited property names — _400 random pairs checked_ |
| 32 | `logic` | pass | 490 | 279 ms | `208989001` | joinStates is associative and order-independent across multi-device folds — _250 triples + 60 x 4 five-way permutations checked_ |
| 33 | `logic` | pass | 790 | 3651 ms | `192211382` | joinStates is idempotent and repeated clean+join exchanges converge under card and removal limits — _250 idempotence triples + 8 over-limit 3-party sync exchanges converged cleanly_ |
| 34 | `logic` | pass | 3003 | 110 ms | `242544239` | cleanState turns any JSON garbage and worst-case states into canonical bounded objects under STATE_BYTES — _300 random JSON trees + worst-case 3-byte state (1.71 MB < 4.0 MB)_ |
| 35 | `logic` | pass | 4832 | 30 ms | `225766620` | cleanState enforces latest timestamp bounds, Infinity preserves times, and settle applies exact >= rule — _250 randomized latest-bound and settle() checks passed_ |
| 36 | `logic` | pass | 7406 | 17 ms | `276099477` | SRS schedule keeps ease and interval bounded, grows monotonically on passes, and survives garbage inputs — _1099 random reviews across 80 cards + 150 garbage cards checked_ |
| 37 | `logic` | pass | 1851 | 12 ms | `259321858` | dueCards filters and orders overdue cards accurately, and preview matches schedule — _150 random decks for dueCards + 600 preview/schedule checks passed_ |
| 38 | `logic` | pass | 169 | 477 ms | `309654715` | random store action sequences match an independent model of profile, progress, cards, removals and epoch — _90 random store actions verified against model (final epoch 1)_ |
| 39 | `logic` | pass | 27 | 751 ms | `292877096` | joining two real stores unions steps, keeps latest card edit, and orders removals against re-saves — _60 strictly ordered dual-store events verified against independent truth table_ |
| 40 | `logic` | pass | 21 | 2812 ms | `276246572` | store survives reloads identically, boots cleanly from hostile localStorage, and works when writes throw — _reload round-trip + 9 hostile storage payloads + throwing storage verified_ |
| 41 | `logic` | pass | 3004 | 48 ms | `293024191` | normalise is idempotent, ignores case/punctuation/Latin accents, preserves non-Latin marks, and never throws — _400 random texts + 696 course lines across 8 languages verified_ |
| 42 | `logic` | pass | 2570 | 346 ms | `309801810` | similarity is symmetric in [0,1], self-matches at 1.0 in every language, and wordsHeard handles arbitrary text — _416 course-line self-matches + 300 random symmetric pairs + 4 kB paste checked_ |
| 43 | `logic` | pass | 714 | 166 ms | `326579429` | retrieveNotes obeys language, limit, determinism and score order, and retrieves notes by their own keys — _300 random queries + all 50 course notes verified_ |
| 44 | `logic` | pass | 1280 | 33 ms | `209136096` | extractJSON recovers embedded JSON from prose/fences, and untag/plain strip smuggling idempotently — _200 wrapped JSON recoveries, 80 invalid rejections, 250 smuggled-tag & plain() checks passed_ |
| 45 | `logic` | pass | 216 | 3 ms | `225913715` | createCache matches an exact LRU + TTL model over random gets, sets and clock advances — _limit=9, ttl=30000ms: 400 ops (52 hits, 164 misses) matched model_ |
| 46 | `logic` | pass | 1509 | 63 ms | `242691334` | tutor output tidiers strip markup, keep romanization script-accurate, deduplicate and stay idempotent — _120 randomized tidyPhrase / tidyAsk / tidySay / tidyRecap cycles verified_ |
| 47 | `logic` | pass | 390 | 9 ms | `259468953` | demoTurn walks every situation cleanly for random learners and always finishes on scripted lines — _30 conversations (120 turns) across all 10 scenarios verified_ |
| 48 | `logic` | pass | 8032 | 14 ms | `410467524` | forLearner and foundationFor produce complete unique items for random pairs, Hinglish and custom scenes — _120 random learner x scenario x foundation x custom packs verified_ |
| 49 | `logic` | pass | 1308 | 119 ms | `427245143` | translate fills placeholders verbatim (including $& and braces), falls back safely, and duration/figure never throw — _300 translations + 200 $-token placeholder checks + 150 duration/figure/cap checks passed_ |
| 50 | `logic` | pass | 8586 | 38 ms | `377059381` | emphasisParts reconstructs any random string with asterisks and validates every locale entry — _400 random asterisk strings + 4545 locale entries verified_ |
| 51 | `logic` | pass | 193 | 1072 ms | `360281762` | password hashing verifies random/NFKC passwords, rejects near misses & damaged records, and caps queue cleanly — _20 random hashes + 60 damaged records + 52-way queue burst (42 ok, 10 busy)_ |
| 52 | `logic` | pass | 418 | 1 ms | `343504143` | createLimiter and createBackoff match exact mathematical models across random keys and clock jumps — _300 limiter steps (max=3) + 300 backoff steps (free=3, base=30s) matched models_ |
| 53 | `logic` | pass | 1500 | 50 ms | `326726524` | all 13 request schemas accept random valid inputs with exact transforms and reject single-field violations — _60 random rounds across all 13 Zod request schemas verified_ |
| 54 | `logic` | pass | 4208 | 56 ms | `309948905` | tidyEmail, idOf and tidyName are idempotent, Unicode-safe, collision-free, and never split surrogate pairs — _600 distinct email ids + 300 hostile Unicode names around the 60-char boundary verified_ |
| 55 | `logic` | pass | 858 | 2 ms | `293171286` | readCredentials validates X-AI headers strictly, fingerprints hide keys, and providerList hides baseUrls — _120 random credential sets + 8 hostile header checks passed_ |
| 56 | `logic` | pass | 1904 | 8 ms | `276393667` | readConfig handles arbitrary environment values safely and sanitizes FRAME_ANCESTORS — _250 random and hostile environment configurations checked_ |
| 57 | `logic` | pass | 341 | 2 ms | `259616048` | client router tracks hash changes, popstate events, no-op navigation, and previousRoute accurately — _150 random navigate/hashchange/popstate steps matched router model (90 pushStates)_ |
| 58 | `logic` | pass | 2180 | 35 ms | `511280333` | orbital and solar math keep unit vectors normalized, stay finite, and repeat smoothly every day cycle — _250 orbital unit/projection checks + 160 solar periodicity checks across all 8 views passed_ |
| 59 | `logic` | pass | 1982 | 51 ms | `494502714` | client accountForm rules match server schemas and password limits, and every error maps to a real translation — _414 email checks, 300 password length checks, and 96 error mappings verified_ |
| 60 | `server` | pass | 46 | 177 ms | `477872190` | every real account failure flows from server through api.js to its exact localized form message — _all 12 real server-to-form account error codes mapped to exact localized messages_ |
| 61 | `browser` | pass | 9 | 14261 ms | `494649809` | browser sign-up shows recovery code, survives reload before confirmation, and opens Account cleanly — _locale=ja, 1440x900, code survived reload & account page verified_ |
| 62 | `browser` | pass | 7 | 16918 ms | `444316952` | browser sign-out clears local phrases while keeping them in the account for the next sign-in — _4 phrases synced, cleared & gated on sign-out, and restored on sign-in_ |
| 63 | `browser` | pass | 11 | 18336 ms | `461094571` | auth validation focuses invalid fields, toggles password visibility, and shows localized errors — _locale=ja: empty, wrong-login, short, common, duplicate & show/hide all verified_ |
| 64 | `browser` | pass | 8 | 21633 ms | `544982666` | browser password reset rejects wrong codes, accepts casual code spelling, rotates code and updates password — _wrong code refused, casual code rotated code & password, old password dead_ |
| 65 | `browser` | pass | 9 | 20009 ms | `561760285` | browser Account page renames safely (even with *) and changes password cleanly — _renamed to "María sfervqtzq" and rotated password cleanly_ |
| 66 | `browser` | pass | 5 | 14145 ms | `511427428` | browser Account page generates a fresh recovery code and deletes the account with confirmation — _recovery code regenerated, account deleted with notice, 0 accounts left on disk_ |
| 67 | `browser` | pass | 7 | 13631 ms | `528205047` | signing in as a visitor merges local phrases into the account while keeping the account profile — _4 guest phrases merged while account profile (de -> ja B1) won_ |
| 68 | `browser` | pass | 7 | 18921 ms | `343651238` | two browser devices stay in step across adding phrases, removing a phrase, and starting over — _two browser contexts synced add (4), remove (3), and reset (0)_ |
| 69 | `browser` | pass | 12 | 12909 ms | `360428857` | privacy page renders cleanly in random locales, and ACCOUNTS=off hides sign-in chrome cleanly — _locale=fr privacy page + ACCOUNTS=off UI hiding verified_ |
| 70 | `browser` | pass | 13 | 9804 ms | `2726220231` | keyboard navigation, ARIA links, html lang, and Escape closing work across auth, drawer and modals — _locale=fr: Enter submit, ARIA links, Tab traversal, AI gate, drawer & modal Escape verified_ |
| 71 | `browser` | pass | 7 | 11062 ms | `2709442612` | Home page renders cleanly at random viewports and locales with interactive language pickers and phrase demo — _Home (1440x900, de->en) rendered cleanly, zero overflow_ |
| 72 | `browser` | pass | 9 | 7276 ms | `2759775469` | Learn page and random Beginner Foundations render and interact cleanly across random language pairs — _Learn (hi->en B1) + foundation/words verified_ |
| 73 | `browser` | pass | 7 | 8028 ms | `2742997850` | Practice view switches tabs, saves phrases, and runs a demo role-play turn without errors — _Practice #/learn/friends: Listen/Speak/Role-play + save + demo turn verified_ |
| 74 | `browser` | pass | 6 | 6882 ms | `2659109755` | Review page adds starters, reveals and grades cards, removes phrases, and cancels/confirms reset — _level=B1: added 4, graded 3, removed 1, reset cancel+confirm verified_ |
| 75 | `browser` | pass | 7 | 17284 ms | `2642332136` | Explore atlas renders, filters and selects random languages, and transitions to Learn without overflow — _Explore (1280x900, locale=ja): 8 language tiles verified_ |
| 76 | `browser` | pass | 3 | 10314 ms | `2692664993` | AIConnect validates and saves a browser key against a stand-in model, and AskTutor answers and saves examples — _AIConnect key validation + live check + AskTutor answer verified end-to-end_ |
| 77 | `browser` | pass | 23 | 12587 ms | `2675887374` | guest desktop monkey walk across random routes and UI language switches stays clean with zero overflow — _desktop 1024x768: 10 randomized route hops + language switches clean_ |
| 78 | `browser` | pass | 17 | 12253 ms | `2591999279` | guest tablet monkey walk across breakpoints stays clean with working drawer and zero overflow — _tablet 840x1024: 7 routes + drawer verified_ |
| 79 | `browser` | pass | 17 | 11051 ms | `2575221660` | guest phone monkey walk at narrow touch viewports navigates via drawer with zero overflow — _phone 390x844: 7 routes + drawer sign-in link clean_ |
| 80 | `browser` | pass | 39 | 9938 ms | `140054144` | cycling all 9 interface locales updates html lang and renders cleanly with zero leaked keys or overflow — _all 9 locales cycled cleanly across auth, privacy and learn_ |
| 81 | `browser` | pass | 8 | 20422 ms | `156831763` | signed-in desktop walk saves and grades phrases across routes and syncs identically to the server — _signed-in desktop walk synced 4 cards cleanly_ |
| 82 | `browser` | pass | 5 | 13097 ms | `173609382` | signed-in phone walk signs up, adds phrases, navigates via drawer, and syncs cleanly with zero overflow — _signed-in phone 414x844: 4 phrases synced cleanly via drawer_ |
| 83 | `browser` | pass | 7 | 22430 ms | `190387001` | two signed-in browser contexts making distinct progress converge to the union of both — _converged to union of 4 + 1 = 5 phrases across 2 browser contexts_ |
| 84 | `browser` | pass | 4 | 17182 ms | `207164620` | signed-in session resumes cleanly across hard page reloads on Review, Account and Learn — _reloaded on review, account, learn; session resumed with 4 phrases_ |
| 85 | `browser` | pass | 4 | 18261 ms | `223942239` | two real browser tabs sync live via storage events and reload cleanly when one tab signs out — _tab 2 received 4 phrases live and reloaded signed out on tab 1 sign-out_ |
| 86 | `browser` | pass | 9 | 18364 ms | `240719858` | profile changes (speaks, learns, level) sync across two signed-in browser contexts — _synced profile en->es A1 => it->fr B1_ |
| 87 | `browser` | pass | 10 | 14577 ms | `257497477` | expired session data from account A never leaks into account B on the same browser — _4 expired-session phrases from A were isolated and wiped before B signed in_ |
| 88 | `browser` | pass | 17 | 15526 ms | `274275096` | device-only AI key and custom scenario never leave the browser or sync to another device — _verified 2 sync uploads, server state, and device B excluded AI key & custom scene_ |
| 89 | `browser` | pass | 11 | 17889 ms | `291052715` | login gate returns Back-to-Home cleanly and routes sign-in or sign-up straight to the intended page — _origin=#/foundation/sounds: gate banner, #auth-home, sign-in return, and signup-tab return all verified_ |
| 90 | `browser` | pass | 28 | 18257 ms | `2388402185` | hard login gate blocks all protected routes and AI tutor when signed out, and unlocks cleanly on sign-in — _verified signed-out hard gate on 7 routes + #nav-ai, public #/ & #/privacy, and signed-in deep links_ |
| 91 | `browser` | pass | 60 | 18070 ms | `2371624566` | desktop layout audit of all auth, recovery, account, and privacy views across random locales — _audited 6 auth/account screens x hi-Latn@1280x900, en@1920x860_ |
| 92 | `browser` | pass | 72 | 14785 ms | `2354846947` | phone layout audit (320-414px) of auth, recovery, account, and privacy views in verbose locales — _audited 6 phone auth/account screens x ja@414x896, fr@320x568_ |
| 93 | `browser` | pass | 33 | 19794 ms | `2338069328` | desktop layout audit of core routes (Home, Learn, Practice, Foundations, Review, Explore) — _audited 6 core routes at 1920x860 in locale=ja_ |
| 94 | `browser` | pass | 36 | 29947 ms | `2455512661` | phone layout audit (320-414px) of core routes across random locales — _audited 6 core phone routes at 320x568 in locale=fr_ |
| 95 | `browser` | pass | 10 | 18953 ms | `2438735042` | prefers-reduced-motion renders every route visibly with zero CSP or console errors — _locale=es, prefers-reduced-motion=reduce verified across 7 routes with 0 CSP/console errors_ |
| 96 | `browser` | pass | 6 | 14700 ms | `2421957423` | offline sign-out refuses unsaved loss, recovers on reconnect, and then signs out cleanly — _offline sign-out guarded unsaved phrases, recovered on reconnect, synced 4 phrases, then signed out cleanly_ |
| 97 | `browser` | pass | 6 | 15618 ms | `2405179804` | injected 500s on login and state sync recover cleanly via banner and automatic retry — _recovered from injected 500 on login and PUT /api/me/state with all 4 phrases synced_ |
| 98 | `browser` | pass | 6 | 12989 ms | `2522623137` | revoked session surfaces expiry warning without losing local phrases and merges on re-sign-in — _revoked session showed .has-notice + .auth-note.is-warn, kept all 5 local phrases, and synced them after re-login_ |
| 99 | `browser` | pass | 6 | 14662 ms | `2505845518` | app boots, signs up, confirms recovery code, and syncs cleanly when Web Storage throws — _Web Storage throwing QuotaExceededError: boot, sign-up, code, review, and server sync all succeeded with 0 errors_ |
| 100 | `browser` | pass | 15 | 18994 ms | `720138195` | rapid double-submit on auth/account forms and rapid back/forward history hops stay clean — _triple-submit signup created 1 account, double-submit rename settled, and 10 back/forward history hops stayed clean_ |
