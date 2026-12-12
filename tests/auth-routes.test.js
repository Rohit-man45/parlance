/**
 * Tests for the account routes of the server (server/index.js) over HTTP:
 * signing up, in and out, the password and the recovery code, the learner's
 * state, and what stands in front of all of it: validation, body limits, the
 * brakes on guessing, and the headers that every answer carries.
 *
 * Each test starts a server of its own on a free port of this machine, with
 * an account store in a temporary folder and a clock that stands still until
 * the test moves it. Nothing leaves this machine and no model is called.
 *
 * Every request goes through one helper that keeps what was sent and what
 * came back. When a test has passed its own checks, checkEveryExchange() goes
 * through all of them once more: no answer repeats a secret it was sent,
 * every answer has the security headers, every refusal has the shape of one.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { createAccounts, idOf } from '../server/accounts.js';
import { readConfig } from '../server/config.js';
import { ACCOUNT_LIMITS, createApp } from '../server/index.js';
import { hashPassword } from '../server/passwords.js';
import { LIMITS, STATE_BYTES, cleanState, sameState } from '../shared/state.js';

/* ---------- Helpers ---------- */

const CHEAP = { N: 1024, r: 8, p: 1, keylen: 32 };
const START = Date.UTC(2026, 0, 15, 12);
const MINUTE = 60_000;
const DAY = 86_400_000;

const ANA = 'ana@example.com';
const BEN = 'ben@example.com';
const NOBODY = 'nobody@example.com';
// Made-up passwords. Each is unlike anything a response says, so finding one in a response means it was repeated.
const PASSWORD = 'correct horse 41 staple';
const OTHER_PASSWORD = 'seven tall ships 1905';
const THIRD_PASSWORD = 'lantern under the 9 oaks';
const WRONG_PASSWORD = 'not this one, whatever 7';

const LEARNER = { speaks: 'en', learns: 'es', level: 'A1' };
const CODE_SHAPE = /^[2-9A-HJKMNP-Z]{5}(?:-[2-9A-HJKMNP-Z]{5}){3}$/;
const TOKEN_SHAPE = /^[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/;
/** A token of the right shape that no account ever gave out. */
const MADE_UP_TOKEN = `${'0'.repeat(32)}.${'A'.repeat(43)}`;
const NOT_A_CODE = 'ABCDE-FGHJK-MNPQR-23456';

/** The short names a refusal may carry. */
const CODES = ['wrong_login', 'wrong_code', 'wrong_password', 'signed_out', 'email_taken', 'weak_short', 'weak_long', 'weak_common', 'slow_down', 'accounts_off', 'accounts_full', 'busy'];
/** What the reader of request bodies says when it refuses one itself, before any route is reached. */
const BODY_REFUSALS = ['Invalid request: the body is not valid JSON.', 'Request body is too large.', 'Invalid request.'];

/** Limits that no test reaches, for the tests that are about something else. */
const ROOMY = {
  attempts: { max: 100_000, windowMs: 10 * MINUTE },
  signups: { max: 100_000, windowMs: 60 * MINUTE },
  sync: { max: 100_000, windowMs: 10 * MINUTE },
  backoff: { free: 100_000 },
};
/** Three misses are free, then a wait of ten seconds that doubles up to forty. */
const BRAKE = { free: 3, baseMs: 10_000, maxMs: 40_000, forgetMs: 10 * MINUTE };

/** Every account route, with a body it would accept. */
const ACCOUNT_ROUTES = [
  ['POST', '/api/auth/signup', { email: ANA, password: PASSWORD, name: 'Ana' }],
  ['POST', '/api/auth/login', { email: ANA, password: PASSWORD }],
  ['POST', '/api/auth/reset', { email: ANA, code: NOT_A_CODE, password: OTHER_PASSWORD }],
  ['POST', '/api/auth/logout', undefined],
  ['GET', '/api/me', undefined],
  ['PATCH', '/api/me', { name: 'Ana' }],
  ['POST', '/api/me/password', { current: PASSWORD, password: OTHER_PASSWORD }],
  ['POST', '/api/me/recovery', { password: PASSWORD }],
  ['POST', '/api/me/delete', { password: PASSWORD }],
  ['GET', '/api/me/state', undefined],
  ['PUT', '/api/me/state', { state: {} }],
];

/** The same text as a keyboard set to full width types it. */
const fullwidth = (text) => [...text].map((ch) => String.fromCodePoint(ch.codePointAt(0) + 0xfee0)).join('');

/** The directives of a Content-Security-Policy: { name: [values] }. A name that comes twice fails the test. */
function directivesOf(policy) {
  const directives = {};
  for (const part of policy.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    assert.ok(name && !Object.hasOwn(directives, name), `the directive ${name} comes once`);
    directives[name] = values;
  }
  return directives;
}

/** The secrets a request carried: passwords, a recovery code, the token of its session. */
function secretsOf(exchange) {
  const secrets = [];
  if (exchange.token) secrets.push(exchange.token);
  const body = exchange.body;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    for (const field of ['password', 'current', 'code']) {
      if (typeof body[field] === 'string' && body[field].length >= 6) secrets.push(body[field]);
    }
  }
  return secrets;
}

/**
 * What has to be true of every exchange in every test, whatever the test was about.
 * `seen` are the exchanges, `logged` the lines the server wrote to its error log, and
 * `stored` the texts of the account files as they are when the test ends.
 */
function checkEveryExchange(seen, logged, stored) {
  // What an account file holds for checking a password, a session or a code. None of it is for the browser.
  const kept = [];
  for (const text of stored) {
    let record = null;
    try {
      record = JSON.parse(text);
    } catch {
      /* a file that a test damaged on purpose */
    }
    if (!record?.password || !Array.isArray(record.sessions)) continue;
    kept.push(record.password.hash, record.password.salt, record.recovery, ...record.sessions.map((session) => session.id));
  }

  for (const exchange of seen) {
    const where = `${exchange.method} ${exchange.route} -> ${exchange.status}`;
    const answer = `${exchange.text}\n${JSON.stringify(exchange.headers)}`;

    // No answer repeats a secret that was sent to it, and none gives out what the files hold.
    for (const secret of secretsOf(exchange)) assert.ok(!answer.includes(secret), `${where} repeats a secret it was sent`);
    for (const value of kept) assert.ok(!answer.includes(value), `${where} gives out something an account file holds`);

    // Every answer says how the page may be used, and none says what the server is built with.
    assert.ok(exchange.headers['content-security-policy'], `${where} has a Content-Security-Policy`);
    assert.equal(exchange.headers['x-content-type-options'], 'nosniff', where);
    assert.ok(exchange.headers['referrer-policy'], `${where} has a Referrer-Policy`);
    assert.ok(exchange.headers['permissions-policy'], `${where} has a Permissions-Policy`);
    assert.equal(exchange.headers['x-powered-by'], undefined, where);
    // No answer invites a page from another site to read it.
    assert.equal(exchange.headers['access-control-allow-origin'], undefined, where);
    assert.equal(exchange.headers['access-control-allow-credentials'], undefined, where);

    const refusedByReader = [400, 413, 415].includes(exchange.status) && BODY_REFUSALS.includes(exchange.json?.error) && Object.keys(exchange.json).length === 1;
    // Nothing between the server and the browser may keep an answer of the API.
    if (exchange.route.startsWith('/api/') && !refusedByReader) assert.equal(exchange.headers['cache-control'], 'no-store', where);

    // A refusal is { error, code?, retryAfter?, field? } and nothing else.
    if (exchange.status >= 400 && exchange.json) {
      const refusal = exchange.json;
      assert.ok(Object.keys(refusal).every((key) => ['error', 'code', 'retryAfter', 'field'].includes(key)), `${where}: ${exchange.text}`);
      assert.ok(typeof refusal.error === 'string' && refusal.error.length > 0, where);
      if ('code' in refusal) assert.ok(CODES.includes(refusal.code), `${where}: the code ${refusal.code}`);
      if ('field' in refusal) assert.equal(exchange.status, 400, where);
      if ('retryAfter' in refusal) {
        assert.equal(exchange.status, 429, where);
        assert.ok(Number.isInteger(refusal.retryAfter) && refusal.retryAfter >= 1, where);
        assert.equal(exchange.headers['retry-after'], String(refusal.retryAfter), where);
      }
    }
  }

  // The log may say what went wrong; it never holds a password, a code or a token.
  const sent = new Set(seen.flatMap(secretsOf));
  for (const line of logged) {
    for (const secret of sent) assert.ok(!line.includes(secret), 'the log holds a secret that was sent');
  }
}

/**
 * Runs a test against a server of its own: fn({ call, store, clock, dir, folder, seen, logged }).
 *
 *   env       the environment the configuration is read from
 *   limits    replaces parts of ROOMY
 *   accounts  false for a server that has no account store
 *   wrap      (store) => what the server is given in place of the store, for a test that holds a call back
 *   store     more settings for the store, such as maxAccounts
 *
 * call(method, route, { body, raw, token, headers }) sends `body` as JSON or `raw` as it is, and
 * resolves to { status, headers, text, json }. What the server writes to its error log is kept in
 * `logged` and stays out of the test output.
 */
async function withApp(fn, { env = {}, limits = {}, accounts = true, wrap = (store) => store, store: storeSettings = {} } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'parlance-'));
  const folder = path.join(dir, 'accounts');
  const clock = { t: START };
  const now = () => clock.t;
  const store = accounts ? createAccounts({ dir, now, scrypt: CHEAP, ...storeSettings }) : null;
  const app = createApp(readConfig(env), { ...(store && { accounts: wrap(store) }), limits: { ...ROOMY, ...limits }, now });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  const seen = [];
  const logged = [];
  const realError = console.error;
  console.error = (...args) => logged.push(args.join(' '));

  const call = async (method, route, { body, raw, token, headers = {} } = {}) => {
    const sent = raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined;
    const res = await fetch(`${base}${route}`, {
      method,
      headers: { ...(sent !== undefined && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }), ...headers },
      body: sent,
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON: an answer without a body, or a page */
    }
    const exchange = { method, route, body, token, status: res.status, headers: Object.fromEntries(res.headers), text, json };
    seen.push(exchange);
    return exchange;
  };

  try {
    await fn({ call, store, clock, dir, folder, seen, logged });
    await store?.flush();
    const names = store ? readdirSync(folder).filter((name) => /^[0-9a-f]{32}\.json$/.test(name)) : [];
    checkEveryExchange(
      seen,
      logged,
      names.map((name) => readFileSync(path.join(folder, name), 'utf8')),
    );
  } finally {
    console.error = realError;
    await new Promise((resolve) => server.close(resolve));
    await store?.flush();
    rmSync(dir, { recursive: true, force: true });
  }
}

const signUp = (call, email = ANA, password = PASSWORD, more = {}) => call('POST', '/api/auth/signup', { body: { email, password, ...more } });
const logIn = (call, email = ANA, password = PASSWORD, options = {}) => call('POST', '/api/auth/login', { body: { email, password }, ...options });
const reset = (call, email, code, password, options = {}) => call('POST', '/api/auth/reset', { body: { email, code, password }, ...options });
/** A request as it arrives through one proxy from this address (the server is started with TRUST_PROXY=1). */
const from = (address) => ({ headers: { 'x-forwarded-for': address } });

/** Checks that an answer is the refusal with this status and code. */
function assertRefused(res, status, code) {
  assert.deepEqual([res.status, res.json?.code], [status, code], `${res.method} ${res.route} answered ${res.status} ${res.text.slice(0, 200)}`);
}

/** Checks that an answer says "wait this many seconds", in the body and in the Retry-After header. */
function assertSlowDown(res, seconds) {
  assertRefused(res, 429, 'slow_down');
  assert.equal(res.json.retryAfter, seconds);
  assert.equal(res.headers['retry-after'], String(seconds));
}

/** Checks that a body was refused for its shape, and that the refusal names the field. */
function assertInvalid(res, field) {
  assert.equal(res.status, 400, `${res.method} ${res.route} answered ${res.status} ${res.text.slice(0, 200)}`);
  assert.equal(res.json.field, field, res.text);
  assert.match(res.json.error, /^Invalid request: /);
  assert.equal(res.json.code, undefined);
}

/** The headers of an answer without the one that changes from second to second. */
const lasting = (headers) => Object.fromEntries(Object.entries(headers).filter(([name]) => name !== 'date'));

/** A saved phrase. */
const phrase = (text, at) => ({ lang: 'es', locale: 'es-ES', text, roman: '', meaning: `(${text})`, from: 'Café', ease: 2.5, interval: 0, reps: 0, due: at, at });

/* ---------- A server without accounts ---------- */

test('without an account store the account routes answer 503 accounts_off, health says so, and the rest of the API works', async () => {
  await withApp(
    async ({ call }) => {
      const health = await call('GET', '/api/health');
      assert.equal(health.status, 200);
      assert.equal(health.json.accounts, false);

      for (const [method, route, body] of ACCOUNT_ROUTES) {
        if (route === '/api/auth/logout') continue; // see the next test
        for (const token of [undefined, MADE_UP_TOKEN]) {
          const res = await call(method, route, { body, token });
          assert.deepEqual([res.status, res.json], [503, { error: 'This server has no accounts.', code: 'accounts_off' }], `${method} ${route}`);
        }
      }

      // The tutor needs no accounts.
      const turn = await call('POST', '/api/turn', { body: { learner: LEARNER, scenarioId: 'cafe', history: [], message: '' } });
      assert.equal(turn.status, 200);
      assert.match(turn.json.reply.text, /Hola/);
      assert.equal((await call('GET', '/api/trace')).status, 200);
      assert.equal((await call('GET', '/api/nothing-here')).status, 404);
    },
    { accounts: false },
  );
});

test('signing out is an account route like the others: without an account store it answers 503 accounts_off', async () => {
  await withApp(
    async ({ call }) => {
      for (const token of [undefined, MADE_UP_TOKEN]) {
        const res = await call('POST', '/api/auth/logout', { token });
        assert.deepEqual([res.status, res.json], [503, { error: 'This server has no accounts.', code: 'accounts_off' }]);
      }
    },
    { accounts: false },
  );
});

/* ---------- Signing up ---------- */

test('signing up makes an account and signs it in', async () => {
  await withApp(async ({ call, store }) => {
    assert.equal((await call('GET', '/api/health')).json.accounts, true);

    const res = await signUp(call, '  Ana@Example.COM ', PASSWORD, { name: ' Ana\u0000\tMaría \n' });
    assert.equal(res.status, 201);
    assert.deepEqual(Object.keys(res.json).sort(), ['recoveryCode', 'token', 'user']);
    assert.deepEqual(res.json.user, { id: idOf(ANA), email: ANA, name: 'Ana María', createdAt: START });
    assert.match(res.json.token, TOKEN_SHAPE);
    assert.match(res.json.recoveryCode, CODE_SHAPE);
    assert.match(res.headers['content-type'], /^application\/json/);
    assert.equal(res.headers['cache-control'], 'no-store');

    const me = await call('GET', '/api/me', { token: res.json.token });
    assert.deepEqual([me.status, me.json], [200, { user: res.json.user }]);
    assert.equal(await store.count(), 1);

    // A name is not needed, and may be sent as nothing.
    const plain = await signUp(call, BEN);
    assert.deepEqual([plain.status, plain.json.user.name], [201, '']);
    const nameless = await signUp(call, 'cleo@example.com', PASSWORD, { name: null });
    assert.deepEqual([nameless.status, nameless.json.user.name], [201, '']);
    // A long name is cut, not refused: four hundred characters may be sent, sixty are kept.
    const long = await signUp(call, 'dana@example.com', PASSWORD, { name: 'n'.repeat(400) });
    assert.deepEqual([long.status, long.json.user.name], [201, 'n'.repeat(60)]);
    assert.equal(await store.count(), 4);
  });
});

test('addresses are taken in the forms people type them, also in other scripts, and kept in one form', async () => {
  await withApp(async ({ call }) => {
    const accepted = [
      ['  Ana@Example.COM ', ANA],
      [fullwidth('Ben@Example.com'), BEN],
      ['Jürgen.Müller@Bücher.example', 'jürgen.müller@bücher.example'],
      ['ユーザー@例え.jp', 'ユーザー@例え.jp'],
      ['Иван@Почта.рф', 'иван@почта.рф'],
      ['first.last+tag@sub.example.org', 'first.last+tag@sub.example.org'],
      ['a@b.co', 'a@b.co'],
    ];
    for (const [typed, kept] of accepted) {
      const made = await signUp(call, typed);
      assert.equal(made.status, 201, typed);
      assert.equal(made.json.user.email, kept);

      // The same address signs in, in capitals and in the form it is kept in.
      for (const spelling of [typed.toUpperCase(), kept]) {
        const session = await logIn(call, spelling);
        assert.equal(session.status, 200, spelling);
        assert.equal(session.json.user.id, made.json.user.id);
      }
      assertRefused(await signUp(call, typed.toUpperCase(), OTHER_PASSWORD), 409, 'email_taken');
    }
  });
});

test('signing up is refused for an address that has an account, and for a password that is too easy', async () => {
  await withApp(async ({ call, store }) => {
    assert.equal((await signUp(call, ANA)).status, 201);
    for (const email of [ANA, 'ANA@EXAMPLE.COM', `  ${ANA}  `, fullwidth(ANA)]) {
      const taken = await signUp(call, email, OTHER_PASSWORD);
      assert.deepEqual([taken.status, taken.json], [409, { error: 'There is already an account with this email.', code: 'email_taken' }]);
    }
    // The refused sign-ups did not touch the account.
    assert.equal((await logIn(call, ANA, PASSWORD)).status, 200);
    assertRefused(await logIn(call, ANA, OTHER_PASSWORD), 401, 'wrong_login');

    const tooEasy = [
      ['short7!', 'weak_short'],
      ['x'.repeat(7), 'weak_short'],
      [`${'xy'.repeat(100)}z`, 'weak_long'],
      ['xy'.repeat(500), 'weak_long'],
      ['password123', 'weak_common'],
      ['QWERTYUIOP', 'weak_common'],
      ['zzzzzzzzzz', 'weak_common'],
      ['new.learner@example.com', 'weak_common'], // the address itself
      ['New.Learner', 'weak_common'], // the part of it before the @
    ];
    for (const [password, code] of tooEasy) {
      const res = await signUp(call, 'New.Learner@example.com', password);
      assert.deepEqual([res.status, res.json], [400, { error: 'That password cannot be used.', code }], password.slice(0, 30));
    }
    assert.equal(await store.count(), 1);

    // The shortest and the longest password that may be used, and they sign in.
    for (const [email, password] of [
      ['short@example.com', 'kiwi-42!'],
      ['long@example.com', 'xy'.repeat(100)],
    ]) {
      assert.equal((await signUp(call, email, password)).status, 201);
      assert.equal((await logIn(call, email, password)).status, 200);
    }
  });
});

test('a sign-up that does not have the shape of one is refused with a 400 that names the field', async () => {
  await withApp(async ({ call, store }) => {
    const good = { email: ANA, password: PASSWORD, name: 'Ana' };
    const bad = [
      [{}, 'email'],
      [{ password: PASSWORD }, 'email'],
      [{ ...good, email: 5 }, 'email'],
      [{ ...good, email: null }, 'email'],
      [{ ...good, email: [ANA] }, 'email'],
      [{ ...good, email: { address: ANA } }, 'email'],
      [{ ...good, email: '' }, 'email'],
      [{ ...good, email: 'ana' }, 'email'],
      [{ ...good, email: 'ana@' }, 'email'],
      [{ ...good, email: '@example.com' }, 'email'],
      [{ ...good, email: 'ana@example' }, 'email'],
      [{ ...good, email: 'ana@@example.com' }, 'email'],
      [{ ...good, email: 'a na@example.com' }, 'email'],
      [{ ...good, email: 'ana@exa mple.com' }, 'email'],
      [{ ...good, email: 'ana@example.c' }, 'email'],
      [{ ...good, email: 'ana@.com' }, 'email'],
      [{ ...good, email: 'ana@example..com' }, 'email'],
      [{ ...good, email: 'ana@example.com.' }, 'email'],
      [{ ...good, email: 'Ana <ana@example.com>' }, 'email'],
      [{ ...good, email: 'ana@example.com\nbcc: someone@example.com' }, 'email'],
      [{ ...good, email: `${'a'.repeat(65)}@example.com` }, 'email'], // more than 64 characters before the @
      [{ ...good, email: `${'a'.repeat(64)}@${'b'.repeat(186)}.com` }, 'email'], // 255 characters in all
      [{ email: ANA }, 'password'],
      [{ ...good, password: '' }, 'password'],
      [{ ...good, password: 12345678 }, 'password'],
      [{ ...good, password: null }, 'password'],
      [{ ...good, password: [PASSWORD] }, 'password'],
      [{ ...good, password: { value: PASSWORD } }, 'password'],
      [{ ...good, password: 'p'.repeat(1001) }, 'password'],
      [{ ...good, name: 5 }, 'name'],
      [{ ...good, name: ['Ana'] }, 'name'],
      [{ ...good, name: 'n'.repeat(500) }, 'name'],
      [[], ''],
      [[good], ''],
    ];
    for (const [body, field] of bad) assertInvalid(await call('POST', '/api/auth/signup', { body }), field);
    assert.equal(await store.count(), 0, 'none of them made an account');

    // A body that is not sent as JSON is not read at all, so the first field is missing.
    const form = `email=${encodeURIComponent(ANA)}&password=${encodeURIComponent(PASSWORD)}`;
    assertInvalid(await call('POST', '/api/auth/signup', { raw: form, headers: { 'content-type': 'application/x-www-form-urlencoded' } }), 'email');
    assertInvalid(await call('POST', '/api/auth/signup', { raw: JSON.stringify(good), headers: { 'content-type': 'text/plain' } }), 'email');
    assertInvalid(await call('POST', '/api/auth/signup'), 'email');
    assert.equal(await store.count(), 0);
  });
});

/* ---------- Signing in ---------- */

test('signing in gives a session; a wrong password and an unknown address get the very same answer', async () => {
  await withApp(async ({ call }) => {
    const made = (await signUp(call, ANA, PASSWORD, { name: 'Ana' })).json;

    const res = await logIn(call, ANA);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.json).sort(), ['token', 'user']);
    assert.deepEqual(res.json.user, made.user);
    assert.match(res.json.token, TOKEN_SHAPE);
    assert.notEqual(res.json.token, made.token);
    assert.equal((await call('GET', '/api/me', { token: res.json.token })).status, 200);
    assert.equal((await call('GET', '/api/me', { token: made.token })).status, 200, 'the first session stays open');

    const wrong = await logIn(call, ANA, WRONG_PASSWORD);
    const unknown = await logIn(call, NOBODY, WRONG_PASSWORD);
    assert.deepEqual([wrong.status, wrong.json], [401, { error: 'Email or password is not right.', code: 'wrong_login' }]);
    assert.equal(unknown.status, wrong.status);
    assert.equal(unknown.text, wrong.text);
    assert.deepEqual(lasting(unknown.headers), lasting(wrong.headers), 'no header tells the two apart');

    // Nothing that belongs to the account is its password.
    for (const guess of [made.recoveryCode, made.token, ANA, ' ', PASSWORD.toUpperCase(), `${PASSWORD} `]) assertRefused(await logIn(call, ANA, guess), 401, 'wrong_login');
    // A thousand characters is the longest password that is looked at; it is wrong like any other.
    assertRefused(await logIn(call, ANA, 'p'.repeat(1000)), 401, 'wrong_login');
    assertRefused(await logIn(call, NOBODY, 'p'.repeat(1000)), 401, 'wrong_login');
    assert.equal((await logIn(call, ANA)).status, 200);
  });
});

test('a sign-in that does not have the shape of one is refused with a 400 that names the field', async () => {
  await withApp(async ({ call }) => {
    await signUp(call, ANA);
    const bad = [
      [{}, 'email'],
      [{ password: PASSWORD }, 'email'],
      [{ email: 5, password: PASSWORD }, 'email'],
      [{ email: 'ana.example.com', password: PASSWORD }, 'email'],
      [{ email: 'ana@example', password: PASSWORD }, 'email'],
      [{ email: ANA }, 'password'],
      [{ email: ANA, password: '' }, 'password'],
      [{ email: ANA, password: 5 }, 'password'],
      [{ email: ANA, password: null }, 'password'],
      [{ email: ANA, password: [PASSWORD] }, 'password'],
      [{ email: ANA, password: 'p'.repeat(1001) }, 'password'],
      [[], ''],
    ];
    for (const [body, field] of bad) assertInvalid(await call('POST', '/api/auth/login', { body }), field);
    assert.equal((await logIn(call, ANA)).status, 200);
  });
});

/* ---------- A forgotten password ---------- */

test('a recovery code and a new password reset an account: every session ends, and the code is used up', async () => {
  await withApp(async ({ call }) => {
    const made = (await signUp(call, ANA, PASSWORD, { name: 'Ana' })).json;
    const phone = (await logIn(call, ANA)).json;

    // The code typed in lower case with spaces, the address in capitals.
    const res = await reset(call, 'ANA@EXAMPLE.COM', `  ${made.recoveryCode.toLowerCase().replaceAll('-', ' ')} `, OTHER_PASSWORD);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.json).sort(), ['recoveryCode', 'token', 'user']);
    assert.deepEqual(res.json.user, made.user);
    assert.match(res.json.token, TOKEN_SHAPE);
    assert.match(res.json.recoveryCode, CODE_SHAPE);
    assert.notEqual(res.json.recoveryCode, made.recoveryCode);

    for (const token of [made.token, phone.token]) assertRefused(await call('GET', '/api/me', { token }), 401, 'signed_out');
    assert.equal((await call('GET', '/api/me', { token: res.json.token })).status, 200);
    assertRefused(await logIn(call, ANA, PASSWORD), 401, 'wrong_login');
    assert.equal((await logIn(call, ANA, OTHER_PASSWORD)).status, 200);

    // The code that was used does nothing more; the one that came back works once.
    assertRefused(await reset(call, ANA, made.recoveryCode, THIRD_PASSWORD), 401, 'wrong_code');
    assert.equal((await reset(call, ANA, res.json.recoveryCode, THIRD_PASSWORD)).status, 200);
    assertRefused(await reset(call, ANA, res.json.recoveryCode, PASSWORD), 401, 'wrong_code');
    assert.equal((await logIn(call, ANA, THIRD_PASSWORD)).status, 200);
  });
});

test('a wrong recovery code and an unknown address get the very same answer; a password that is too easy is refused first', async () => {
  await withApp(async ({ call }) => {
    const made = (await signUp(call, ANA)).json;

    const wrong = await reset(call, ANA, NOT_A_CODE, OTHER_PASSWORD);
    const unknown = await reset(call, NOBODY, NOT_A_CODE, OTHER_PASSWORD);
    assert.deepEqual([wrong.status, wrong.json], [401, { error: 'Email or recovery code is not right.', code: 'wrong_code' }]);
    assert.equal(unknown.status, wrong.status);
    assert.equal(unknown.text, wrong.text);
    assert.deepEqual(lasting(unknown.headers), lasting(wrong.headers));
    assertRefused(await reset(call, NOBODY, made.recoveryCode, OTHER_PASSWORD), 401, 'wrong_code');
    assertRefused(await reset(call, ANA, PASSWORD, OTHER_PASSWORD), 401, 'wrong_code');

    // The new password is judged before the code is looked at, with the right code and with a wrong one.
    for (const code of [made.recoveryCode, NOT_A_CODE]) {
      assertRefused(await reset(call, ANA, code, 'short7!'), 400, 'weak_short');
      assertRefused(await reset(call, ANA, code, `${'xy'.repeat(100)}z`), 400, 'weak_long');
      assertRefused(await reset(call, ANA, code, 'password123'), 400, 'weak_common');
      assertRefused(await reset(call, ANA, code, ANA), 400, 'weak_common');
    }

    const bad = [
      [{}, 'email'],
      [{ code: made.recoveryCode, password: OTHER_PASSWORD }, 'email'],
      [{ email: 'ana', code: made.recoveryCode, password: OTHER_PASSWORD }, 'email'],
      [{ email: ANA, password: OTHER_PASSWORD }, 'code'],
      [{ email: ANA, code: '', password: OTHER_PASSWORD }, 'code'],
      [{ email: ANA, code: 5, password: OTHER_PASSWORD }, 'code'],
      [{ email: ANA, code: 'A'.repeat(81), password: OTHER_PASSWORD }, 'code'],
      [{ email: ANA, code: made.recoveryCode }, 'password'],
      [{ email: ANA, code: made.recoveryCode, password: 'p'.repeat(1001) }, 'password'],
    ];
    for (const [body, field] of bad) assertInvalid(await call('POST', '/api/auth/reset', { body }), field);

    // None of that used the code up or changed the password.
    assert.equal((await logIn(call, ANA, PASSWORD)).status, 200);
    assert.equal((await reset(call, ANA, made.recoveryCode, OTHER_PASSWORD)).status, 200);
  });
});

/* ---------- Signing out ---------- */

test('signing out ends the session of the token that was sent, and no other', async () => {
  await withApp(async ({ call }) => {
    const first = (await signUp(call, ANA)).json;
    const second = (await logIn(call, ANA)).json;

    const out = await call('POST', '/api/auth/logout', { token: second.token });
    assert.deepEqual([out.status, out.text], [204, '']);
    assertRefused(await call('GET', '/api/me', { token: second.token }), 401, 'signed_out');
    assert.equal((await call('GET', '/api/me', { token: first.token })).status, 200);

    // Signing out twice, with nothing, or with something that never was a token is answered the same way.
    for (const token of [second.token, undefined, MADE_UP_TOKEN, 'garbage']) {
      const again = await call('POST', '/api/auth/logout', { token });
      assert.deepEqual([again.status, again.text], [204, '']);
    }
    assert.equal((await call('GET', '/api/me', { token: first.token })).status, 200);
    assert.equal((await logIn(call, ANA)).status, 200);
  });
});

/* ---------- The signed-in routes ---------- */

test('GET /api/me says who is signed in, and only to a whole token in the Authorization header', async () => {
  await withApp(async ({ call }) => {
    const made = (await signUp(call, ANA, PASSWORD, { name: 'Ana' })).json;
    const ben = (await signUp(call, BEN)).json;
    const [id, secret] = made.token.split('.');

    const me = await call('GET', '/api/me', { token: made.token });
    assert.deepEqual([me.status, me.json], [200, { user: { id, email: ANA, name: 'Ana', createdAt: START } }]);
    const head = await call('HEAD', '/api/me', { token: made.token });
    assert.deepEqual([head.status, head.text], [200, '']);

    const signedOut = { error: 'You are signed out. Sign in again.', code: 'signed_out' };
    const notSessions = [
      {},
      { token: MADE_UP_TOKEN },
      { token: `${id}.${secret.slice(0, -1)}${secret.endsWith('A') ? 'B' : 'A'}` }, // one character changed
      { token: `${ben.user.id}.${secret}` }, // the secret of one account with the id of another
      { token: `${made.token}A` },
      { token: id },
      { token: 'garbage' },
      { headers: { authorization: made.token } }, // no scheme
      { headers: { authorization: `Basic ${Buffer.from(`${ANA}:${PASSWORD}`).toString('base64')}` } },
      { headers: { authorization: `Bearer  ${made.token}` } }, // two spaces
      { headers: { authorization: `Bearer ${made.token} ${made.token}` } },
      { headers: { cookie: `token=${made.token}; session=${made.token}` } },
      { headers: { 'x-token': made.token } },
    ];
    for (const options of notSessions) {
      const res = await call('GET', '/api/me', options);
      assert.deepEqual([res.status, res.json], [401, signedOut], JSON.stringify(options).slice(0, 60));
    }
    // A token in the address of the request is not read either.
    assert.equal((await call('GET', `/api/me?token=${made.token}&access_token=${made.token}`)).status, 401);

    // Every signed-in route asks for the session before it looks at anything else, a body that is wrong included.
    for (const [method, route] of ACCOUNT_ROUTES.filter(([, r]) => r.startsWith('/api/me'))) {
      for (const body of [undefined, {}, { name: 5, password: 5, current: 5, state: 5 }]) {
        if (method === 'GET' && body) continue;
        const res = await call(method, route, { body, token: MADE_UP_TOKEN });
        assert.deepEqual([res.status, res.json], [401, signedOut], `${method} ${route}`);
      }
    }
    assert.equal((await call('GET', '/api/me', { token: made.token })).status, 200);
  });
});

test('PATCH /api/me gives the account a new name', async () => {
  await withApp(async ({ call }) => {
    const made = (await signUp(call, ANA, PASSWORD, { name: 'Ana' })).json;
    const other = (await logIn(call, ANA)).json;

    const res = await call('PATCH', '/api/me', { token: made.token, body: { name: '  Ana\u0007 María\r\nLópez ' } });
    assert.deepEqual([res.status, res.json], [200, { user: { ...made.user, name: 'Ana María López' } }]);
    assert.equal((await call('GET', '/api/me', { token: other.token })).json.user.name, 'Ana María López', 'the other session sees it');

    assert.equal((await call('PATCH', '/api/me', { token: made.token, body: { name: 'n'.repeat(400) } })).json.user.name, 'n'.repeat(60));
    assert.equal((await call('PATCH', '/api/me', { token: made.token, body: { name: '' } })).json.user.name, '');
    assert.equal((await call('PATCH', '/api/me', { token: made.token, body: {} })).json.user.name, '', 'no name is a name taken away');

    assertInvalid(await call('PATCH', '/api/me', { token: made.token, body: { name: 'n'.repeat(401) } }), 'name');
    assertInvalid(await call('PATCH', '/api/me', { token: made.token, body: { name: 5 } }), 'name');
    assertInvalid(await call('PATCH', '/api/me', { token: made.token, body: { name: ['Ana'] } }), 'name');
    assertRefused(await call('PATCH', '/api/me', { body: { name: 'Nobody' } }), 401, 'signed_out');
  });
});

test('POST /api/me/password sets a new password and signs the other devices out', async () => {
  await withApp(async ({ call }) => {
    const made = (await signUp(call, ANA)).json;
    const other = (await logIn(call, ANA)).json;
    const change = (body, token = made.token) => call('POST', '/api/me/password', { token, body });

    const wrong = await change({ current: WRONG_PASSWORD, password: OTHER_PASSWORD });
    assert.deepEqual([wrong.status, wrong.json], [403, { error: 'That password is not right.', code: 'wrong_password' }]);

    assertRefused(await change({ current: PASSWORD, password: 'short7!' }), 400, 'weak_short');
    assertRefused(await change({ current: PASSWORD, password: `${'xy'.repeat(100)}z` }), 400, 'weak_long');
    assertRefused(await change({ current: PASSWORD, password: 'password123' }), 400, 'weak_common');
    assertRefused(await change({ current: PASSWORD, password: 'ANA@Example.com' }), 400, 'weak_common');

    assertInvalid(await change({}), 'current');
    assertInvalid(await change({ password: OTHER_PASSWORD }), 'current');
    assertInvalid(await change({ current: PASSWORD }), 'password');
    assertInvalid(await change({ current: 5, password: OTHER_PASSWORD }), 'current');
    assertInvalid(await change({ current: PASSWORD, password: 'p'.repeat(1001) }), 'password');
    assertRefused(await call('POST', '/api/me/password', { body: { current: PASSWORD, password: OTHER_PASSWORD } }), 401, 'signed_out');

    // Nothing so far changed anything.
    assert.equal((await call('GET', '/api/me', { token: other.token })).status, 200);
    assert.equal((await logIn(call, ANA, PASSWORD)).status, 200);

    const done = await change({ current: PASSWORD, password: OTHER_PASSWORD });
    assert.deepEqual([done.status, done.text], [204, '']);
    assert.equal((await call('GET', '/api/me', { token: made.token })).status, 200, 'the session that asked stays');
    assertRefused(await call('GET', '/api/me', { token: other.token }), 401, 'signed_out');
    assertRefused(await logIn(call, ANA, PASSWORD), 401, 'wrong_login');
    assert.equal((await logIn(call, ANA, OTHER_PASSWORD)).status, 200);
    assertRefused(await change({ current: PASSWORD, password: THIRD_PASSWORD }), 403, 'wrong_password');
  });
});

test('POST /api/me/recovery gives a new recovery code for the password, and the old code stops working', async () => {
  await withApp(async ({ call }) => {
    const made = (await signUp(call, ANA)).json;
    const ask = (body, token = made.token) => call('POST', '/api/me/recovery', { token, body });

    assertRefused(await ask({ password: WRONG_PASSWORD }), 403, 'wrong_password');
    assertInvalid(await ask({}), 'password');
    assertInvalid(await ask({ password: 5 }), 'password');
    assertRefused(await call('POST', '/api/me/recovery', { body: { password: PASSWORD } }), 401, 'signed_out');

    const res = await ask({ password: PASSWORD });
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.json), ['recoveryCode']);
    assert.match(res.json.recoveryCode, CODE_SHAPE);
    assert.notEqual(res.json.recoveryCode, made.recoveryCode);
    assert.equal((await call('GET', '/api/me', { token: made.token })).status, 200, 'the session stays');

    assertRefused(await reset(call, ANA, made.recoveryCode, OTHER_PASSWORD), 401, 'wrong_code');
    assert.equal((await reset(call, ANA, res.json.recoveryCode, OTHER_PASSWORD)).status, 200);
  });
});

test('POST /api/me/delete deletes the account for its password; DELETE /api/me is not a route', async () => {
  await withApp(async ({ call, store, folder }) => {
    const made = (await signUp(call, ANA)).json;
    const ben = (await signUp(call, BEN)).json;
    await call('PUT', '/api/me/state', { token: made.token, body: { state: { progress: { 'es:cafe': { roleplay: true } } } } });
    assert.equal(readdirSync(folder).length, 3);

    // The password travels in a body, so the route is a POST.
    const notARoute = await call('DELETE', '/api/me', { token: made.token, body: { password: PASSWORD } });
    assert.deepEqual([notARoute.status, notARoute.json], [404, { error: 'Not found.' }]);

    assertRefused(await call('POST', '/api/me/delete', { token: made.token, body: { password: WRONG_PASSWORD } }), 403, 'wrong_password');
    assertInvalid(await call('POST', '/api/me/delete', { token: made.token, body: {} }), 'password');
    assertRefused(await call('POST', '/api/me/delete', { body: { password: PASSWORD } }), 401, 'signed_out');
    assert.equal(await store.count(), 2);

    const gone = await call('POST', '/api/me/delete', { token: made.token, body: { password: PASSWORD } });
    assert.deepEqual([gone.status, gone.text], [204, '']);
    assert.deepEqual(readdirSync(folder), [`${ben.user.id}.json`]);
    assertRefused(await call('GET', '/api/me', { token: made.token }), 401, 'signed_out');
    assertRefused(await logIn(call, ANA, PASSWORD), 401, 'wrong_login');
    assertRefused(await reset(call, ANA, made.recoveryCode, OTHER_PASSWORD), 401, 'wrong_code');
    assert.equal((await call('GET', '/api/me', { token: ben.token })).status, 200);

    // The address is free again, and the new account has nothing of the old one.
    const again = await signUp(call, ANA, OTHER_PASSWORD);
    assert.equal(again.status, 201);
    assert.equal((await call('GET', '/api/me/state', { token: again.json.token })).json.state, null);
    assertRefused(await call('GET', '/api/me', { token: made.token }), 401, 'signed_out');
  });
});

/* ---------- The learner's state ---------- */

test('GET and PUT /api/me/state: nothing at first, then the join of what every device sent', async () => {
  await withApp(async ({ call, clock }) => {
    const phone = (await signUp(call, ANA)).json.token;
    const laptop = (await logIn(call, ANA)).json.token;
    const ben = (await signUp(call, BEN)).json.token;

    const nothing = await call('GET', '/api/me/state', { token: phone });
    assert.equal(nothing.status, 200);
    assert.deepEqual(Object.keys(nothing.json).sort(), ['now', 'rev', 'state']);
    assert.equal(nothing.json.state, null);
    assert.equal(nothing.json.rev, 0);
    assert.equal(nothing.json.now, START);

    clock.t = START + MINUTE;
    const one = await call('PUT', '/api/me/state', { token: phone, body: { state: { progress: { 'es:cafe': { listen: true } }, cards: { 'es:cafe:1': phrase('Un café, por favor.', START) } } } });
    assert.equal(one.status, 200);
    assert.deepEqual(Object.keys(one.json).sort(), ['now', 'rev', 'state']);
    assert.equal(one.json.rev, 1);
    assert.equal(one.json.now, START + MINUTE, 'the time of the server that judged the state');
    assert.deepEqual(one.json.state.progress, { 'es:cafe': { listen: true } });

    // The other device has not seen that, and sends what it did itself.
    const two = await call('PUT', '/api/me/state', { token: laptop, body: { state: { progress: { 'es:cafe': { roleplay: true }, 'es:hotel': { listen: true } }, cards: { 'es:hotel:2': phrase('Tengo una reserva.', START + 30_000) } } } });
    assert.equal(two.json.rev, 2);
    assert.deepEqual(two.json.state.progress, { 'es:cafe': { listen: true, roleplay: true }, 'es:hotel': { listen: true } });
    assert.deepEqual(Object.keys(two.json.state.cards), ['es:cafe:1', 'es:hotel:2']);
    assert.ok(sameState(cleanState(two.json.state, clock.t), two.json.state), 'what comes back is in the one canonical form');

    // The same again changes nothing, and reading gives what was last answered.
    const again = await call('PUT', '/api/me/state', { token: phone, body: { state: one.json.state } });
    assert.equal(again.json.rev, 2);
    assert.deepEqual(again.json.state, two.json.state);
    const read = await call('GET', '/api/me/state', { token: phone });
    assert.deepEqual([read.json.state, read.json.rev], [two.json.state, 2]);

    // Another account has a state of its own.
    assert.equal((await call('GET', '/api/me/state', { token: ben })).json.state, null);

    // A state has to be an object. What is inside it is put in shape, not refused.
    for (const body of [{}, { state: null }, { state: [] }, { state: 'everything' }, { state: 5 }, []]) {
      assertInvalid(await call('PUT', '/api/me/state', { token: phone, body }), Array.isArray(body) ? '' : 'state');
    }
    const odd = await call('PUT', '/api/me/state', { token: phone, body: { state: { cards: 'none', progress: 7, gone: [], epoch: 'two', profile: null, extra: { anything: true } } } });
    assert.deepEqual([odd.status, odd.json.rev, odd.json.state], [200, 2, two.json.state]);

    // Times are judged by the clock of the server: a phrase dated ten days ahead is pulled back to one day ahead.
    const ahead = await call('PUT', '/api/me/state', { token: phone, body: { state: { cards: { 'es:taxi:1': phrase('Al aeropuerto.', clock.t + 10 * DAY) } } } });
    assert.equal(ahead.json.state.cards['es:taxi:1'].at, ahead.json.now + DAY);
    assert.equal(ahead.json.rev, 3);
  });
});

test('a state with keys that could reach into every object is cleaned, and changes nothing in the server', async () => {
  await withApp(async ({ call }) => {
    const { token } = (await signUp(call, ANA)).json;
    // Written as text: an object in this file cannot have these keys the way JSON can.
    const payload = '{"polluted":"yes","toString":"yes","constructor":{"prototype":{"polluted":"yes"}}}';
    const raw = `{"__proto__":${payload},"state":{"__proto__":{"cards":{"from-proto":{"text":"x","at":5}},"polluted":"yes"},"constructor":${payload},
      "progress":{"__proto__":${payload},"constructor":{"done":true},"es:cafe":{"__proto__":true,"constructor":true,"roleplay":true}},
      "cards":{"__proto__":{"text":"a","at":5},"prototype":{"text":"b","at":5},"es:cafe:1":{"text":"Hola.","at":5,"__proto__":${payload}}},
      "gone":{"__proto__":9,"constructor":9,"es:old:1":9}}}`;

    const res = await call('PUT', '/api/me/state', { token, raw });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.state.progress, { 'es:cafe': { roleplay: true } });
    assert.deepEqual(Object.keys(res.json.state.cards), ['es:cafe:1']);
    assert.deepEqual(res.json.state.gone, { 'es:old:1': 9 });
    assert.ok(!res.text.includes('polluted') && !res.text.includes('from-proto'));

    // The server runs in this process: had anything reached Object.prototype, it would show here.
    assert.equal({}.polluted, undefined);
    assert.equal([].polluted, undefined);
    assert.equal(String({}), '[object Object]');

    // The same keys in the other bodies are of no interest to anyone.
    const signup = await call('POST', '/api/auth/signup', { raw: `{"__proto__":${payload},"constructor":${payload},"email":"${BEN}","password":"${PASSWORD}","name":"Ben"}` });
    assert.equal(signup.status, 201);
    assert.deepEqual(Object.keys(signup.json.user), ['id', 'email', 'name', 'createdAt']);
    assert.equal({}.polluted, undefined);
  });
});

test('a large state is sent compressed to a browser that reads gzip, and as it is to one that does not', async () => {
  await withApp(async ({ call }) => {
    const { token } = (await signUp(call, ANA)).json;
    const cards = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`es:cafe:${i}`, phrase(`Frase número ${i}.`, START - i)]));

    // fetch asks for gzip unless it is told otherwise, and unpacks the answer itself.
    const packed = await call('PUT', '/api/me/state', { token, body: { state: { cards } } });
    assert.equal(packed.status, 200);
    assert.equal(packed.headers['content-encoding'], 'gzip');
    assert.match(packed.headers.vary, /accept-encoding/i);
    assert.equal(Object.keys(packed.json.state.cards).length, 60);

    const plain = await call('GET', '/api/me/state', { token, headers: { 'accept-encoding': 'identity' } });
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.match(plain.headers['content-type'], /^application\/json/);
    assert.deepEqual(plain.json.state, packed.json.state);
  });
});

/* ---------- Bodies ---------- */

test('a body that is too large for its route is refused with a 413, and only the state route takes a large one', async () => {
  await withApp(async ({ call }) => {
    const { token } = (await signUp(call, ANA)).json;
    const tooLarge = { error: 'Request body is too large.' };
    const padding = 'x'.repeat(40_000);

    // Forty thousand characters are too many for every route but one.
    const small = [
      ['POST', '/api/auth/login', { email: ANA, password: PASSWORD, padding }],
      ['POST', '/api/auth/signup', { email: BEN, password: PASSWORD, padding }],
      ['POST', '/api/auth/reset', { email: ANA, code: NOT_A_CODE, password: OTHER_PASSWORD, padding }],
      ['PATCH', '/api/me', { name: 'Ana', padding }],
      ['POST', '/api/me/password', { current: PASSWORD, password: OTHER_PASSWORD, padding }],
      ['POST', '/api/me/recovery', { password: PASSWORD, padding }],
      ['POST', '/api/me/delete', { password: PASSWORD, padding }],
    ];
    for (const [method, route, body] of small) {
      const res = await call(method, route, { token, body });
      assert.deepEqual([res.status, res.json], [413, tooLarge], `${method} ${route}`);
    }
    assert.equal((await logIn(call, ANA)).status, 200, 'none of them was carried out');
    assertRefused(await logIn(call, BEN), 401, 'wrong_login');

    // A state of 300 kB: fifteen hundred phrases, all kept.
    const phrases = (count, length) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`es:scene:${i}`, { text: 'x'.repeat(length), at: START - i }]));
    const medium = { state: { cards: phrases(1_500, 150) } };
    assert.ok(JSON.stringify(medium).length > 270_000);
    const kept = await call('PUT', '/api/me/state', { token, body: medium });
    assert.equal(kept.status, 200);
    assert.equal(Object.keys(kept.json.state.cards).length, 1_500);

    // A state of 1.2 MB is read too. It holds more than an account keeps, so the oldest phrases are left out; nothing is refused.
    const large = { state: { cards: phrases(1_500, 800) } };
    assert.ok(JSON.stringify(large).length > 1_200_000);
    const cut = await call('PUT', '/api/me/state', { token, body: large });
    assert.equal(cut.status, 200);
    const count = Object.keys(cut.json.state.cards).length;
    assert.ok(count > 0 && count < 1_500, `${count} phrases were kept`);
    assert.ok(JSON.stringify(cut.json.state.cards).length <= LIMITS.cardChars + 2);
    assert.ok(Object.hasOwn(cut.json.state.cards, 'es:scene:0'), 'the newest is among them');

    // Past STATE_BYTES the body is not read to the end.
    const huge = await call('PUT', '/api/me/state', { token, body: { state: { padding: 'x'.repeat(STATE_BYTES) } } });
    assert.deepEqual([huge.status, huge.json], [413, tooLarge]);
    // And only for someone who is signed in: anyone else is turned away whatever they send.
    assertRefused(await call('PUT', '/api/me/state', { body: { state: { padding: 'x'.repeat(STATE_BYTES) } } }), 401, 'signed_out');
    assertRefused(await call('PUT', '/api/me/state', { token: MADE_UP_TOKEN, body: large }), 401, 'signed_out');

    // A compressed body is measured as what it unpacks to.
    const bomb = gzipSync(Buffer.alloc(2_000_000, 0x20));
    assert.ok(bomb.length < 4_000);
    const unpacked = await call('POST', '/api/auth/login', { raw: bomb, headers: { 'content-encoding': 'gzip' } });
    assert.deepEqual([unpacked.status, unpacked.json], [413, tooLarge]);
    const stateBomb = await call('PUT', '/api/me/state', { token, raw: gzipSync(Buffer.alloc(STATE_BYTES + 1_000, 0x20)), headers: { 'content-encoding': 'gzip' } });
    assert.deepEqual([stateBomb.status, stateBomb.json], [413, tooLarge]);

    assert.equal((await call('GET', '/api/me/state', { token })).json.rev, cut.json.rev, 'the refused bodies changed nothing');
  });
});

test('a body that cannot be read is the mistake of the sender: a 4xx with a refusal in JSON, never a 5xx', async () => {
  await withApp(async ({ call, logged }) => {
    const { token } = (await signUp(call, ANA)).json;
    const good = JSON.stringify({ email: ANA, password: PASSWORD });

    // JSON that is cut off, or is not an object or a list.
    for (const raw of ['{"email": "ana@example.com", "password": ', '{email: ana}', 'null', '"text"', '5', 'true', `${good}${good}`, '\u0000']) {
      const res = await call('POST', '/api/auth/login', { raw });
      assert.deepEqual([res.status, res.json], [400, { error: 'Invalid request: the body is not valid JSON.' }], raw.slice(0, 20));
    }

    // A body that says it is compressed and is not, in an encoding nobody reads, or in a character set JSON is not sent in.
    const unreadable = [
      { raw: 'this is not brotli', headers: { 'content-encoding': 'br' } },
      { raw: 'this is not gzip', headers: { 'content-encoding': 'gzip' } },
      { raw: 'this is not deflate', headers: { 'content-encoding': 'deflate' } },
      { raw: good, headers: { 'content-encoding': 'br' } },
      { raw: gzipSync(good).subarray(0, 20), headers: { 'content-encoding': 'gzip' } },
      { raw: good, headers: { 'content-encoding': 'compress' } },
      { raw: good, headers: { 'content-encoding': 'made-up' } },
      { raw: good, headers: { 'content-type': 'application/json; charset=latin1' } },
      { raw: good, headers: { 'content-type': 'application/json; charset=made-up' } },
      { raw: good, headers: { 'content-type': 'application/json; charset=utf-16' } },
    ];
    for (const options of unreadable) {
      for (const [method, route] of [
        ['POST', '/api/auth/login'],
        ['PUT', '/api/me/state'],
      ]) {
        const res = await call(method, route, { token, ...options });
        assert.ok(res.status >= 400 && res.status < 500, `${method} ${route} with ${JSON.stringify(options.headers)} answered ${res.status}`);
        assert.equal(typeof res.json?.error, 'string');
      }
    }

    // A body that is compressed properly is read.
    assert.equal((await call('POST', '/api/auth/login', { raw: gzipSync(good), headers: { 'content-encoding': 'gzip' } })).status, 200);

    // Thousands of lists or objects inside one another are read without the server falling over.
    const lists = await call('POST', '/api/auth/login', { raw: `${'['.repeat(15_000)}${']'.repeat(15_000)}` });
    assertInvalid(lists, '');
    const objects = await call('PUT', '/api/me/state', { token, raw: `{"state":${'{"a":'.repeat(20_000)}1${'}'.repeat(20_000)}}` });
    assert.equal(objects.status, 200);

    assert.deepEqual(logged, [], 'none of it was an error of the server');
  });
});

test('an address under /api that is no route answers 404 in JSON', async () => {
  await withApp(async ({ call }) => {
    const { token } = (await signUp(call, ANA)).json;
    const unknown = [
      ['GET', '/api/nothing'],
      ['POST', '/api/nothing'],
      ['GET', '/api/auth'],
      ['GET', '/api/auth/login'], // the routes under /auth are POSTs
      ['GET', '/api/auth/signup'],
      ['PUT', '/api/auth/login'],
      ['POST', '/api/auth/nothing'],
      ['POST', '/api/me'],
      ['DELETE', '/api/me'],
      ['GET', '/api/me/nothing'],
      ['POST', '/api/me/state'],
      ['DELETE', '/api/me/state'],
      ['GET', '/api/me/password'],
      ['GET', '/api/accounts'],
      ['GET', `/api/accounts/${idOf(ANA)}.json`],
    ];
    for (const [method, route] of unknown) {
      const res = await call(method, route, { token, body: method === 'GET' ? undefined : {} });
      assert.deepEqual([res.status, res.json], [404, { error: 'Not found.' }], `${method} ${route}`);
      assert.match(res.headers['content-type'], /^application\/json/);
    }
  });
});

/* ---------- The brakes ---------- */

test('one address gets so many tries at signing in, signing up and resetting together; then it is told how long to wait', async () => {
  await withApp(
    async ({ call, clock }) => {
      // Three tries of three kinds.
      const made = await signUp(call, ANA);
      assert.equal(made.status, 201);
      assertRefused(await logIn(call, NOBODY, WRONG_PASSWORD), 401, 'wrong_login');
      assertRefused(await reset(call, NOBODY, NOT_A_CODE, OTHER_PASSWORD), 401, 'wrong_code');

      // The fourth, whatever it is and however right, has to wait for the minute to end.
      const refused = await logIn(call, ANA);
      assert.deepEqual([refused.status, refused.json.code, refused.json.retryAfter, refused.headers['retry-after']], [429, 'slow_down', 60, '60']);
      assert.match(refused.json.error, /60 seconds/);
      assertSlowDown(await signUp(call, BEN), 60);
      assertSlowDown(await reset(call, ANA, made.json.recoveryCode, OTHER_PASSWORD), 60);

      // The routes of someone who is signed in are not part of that count.
      assert.equal((await call('GET', '/api/me', { token: made.json.token })).status, 200);
      assert.equal((await call('PATCH', '/api/me', { token: made.json.token, body: { name: 'Ana' } })).status, 200);

      clock.t += 20_000;
      assertSlowDown(await logIn(call, ANA), 40);
      clock.t += 39_999;
      assertSlowDown(await logIn(call, ANA), 1);

      // The minute is over: three more.
      clock.t += 1;
      assert.equal((await logIn(call, ANA)).status, 200);
      assert.equal((await signUp(call, BEN)).status, 201);
      assert.equal((await reset(call, ANA, made.json.recoveryCode, OTHER_PASSWORD)).status, 200);
      assertSlowDown(await logIn(call, ANA, OTHER_PASSWORD), 60);
    },
    { limits: { attempts: { max: 3, windowMs: MINUTE } } },
  );
});

test('one address makes so many accounts in an hour; a refused password is not counted, and signing in is not held up', async () => {
  await withApp(
    async ({ call, clock, store }) => {
      // Too easy a password makes no account and uses nothing up.
      for (let i = 0; i < 5; i += 1) assertRefused(await signUp(call, ANA, 'password123'), 400, 'weak_common');

      assert.equal((await signUp(call, ANA)).status, 201);
      assert.equal((await signUp(call, BEN)).status, 201);
      assertSlowDown(await signUp(call, 'cleo@example.com'), 3_600);
      assert.equal(await store.count(), 2);
      assert.equal((await logIn(call, ANA)).status, 200);

      clock.t += 59 * MINUTE;
      assertSlowDown(await signUp(call, 'cleo@example.com'), 60);
      clock.t += MINUTE;
      assert.equal((await signUp(call, 'cleo@example.com')).status, 201);
      assert.equal((await signUp(call, 'dana@example.com')).status, 201);
      assertSlowDown(await signUp(call, 'emil@example.com'), 3_600);
      assert.equal(await store.count(), 4);
    },
    { limits: { signups: { max: 2, windowMs: 60 * MINUTE } } },
  );
});

test('after three wrong passwords the next try has to wait, the right password included; when the wait is over it gets in', async () => {
  await withApp(
    async ({ call, clock }) => {
      await signUp(call, ANA);
      for (let i = 0; i < 3; i += 1) assertRefused(await logIn(call, ANA, WRONG_PASSWORD), 401, 'wrong_login');

      const held = await logIn(call, ANA, PASSWORD);
      assert.deepEqual([held.status, held.json.code, held.json.retryAfter, held.headers['retry-after']], [429, 'slow_down', 10, '10']);
      assertSlowDown(await logIn(call, ANA, WRONG_PASSWORD), 10);

      clock.t += 4_000;
      assertSlowDown(await logIn(call, ANA, PASSWORD), 6);
      clock.t += 5_999;
      assertSlowDown(await logIn(call, ANA, PASSWORD), 1);
      clock.t += 1;
      const session = await logIn(call, ANA, PASSWORD);
      assert.equal(session.status, 200);
      assert.equal((await call('GET', '/api/me', { token: session.json.token })).status, 200);
    },
    { limits: { backoff: BRAKE } },
  );
});

test('every wrong password after that doubles the wait, up to the longest; an address without an account is braked in the same way', async () => {
  await withApp(
    async ({ call, clock }) => {
      await signUp(call, ANA);
      // The same tries at an account that exists and at an address that has none: the answers are the same all the way.
      for (const email of [ANA, NOBODY]) {
        for (let i = 0; i < 3; i += 1) assertRefused(await logIn(call, email, WRONG_PASSWORD), 401, 'wrong_login');
        for (const wait of [10, 20, 40, 40]) {
          assertSlowDown(await logIn(call, email, WRONG_PASSWORD), wait);
          clock.t += wait * 1_000;
          // The wait is over: one more wrong password is looked at, and the next wait is longer.
          assertRefused(await logIn(call, email, WRONG_PASSWORD), 401, 'wrong_login');
        }
        assertSlowDown(await logIn(call, email, WRONG_PASSWORD), 40);
      }

      // Ten minutes without a miss and it is all forgotten.
      clock.t += 10 * MINUTE + 1;
      for (let i = 0; i < 3; i += 1) assertRefused(await logIn(call, ANA, WRONG_PASSWORD), 401, 'wrong_login');
      assertSlowDown(await logIn(call, ANA, PASSWORD), 10);
    },
    { limits: { backoff: BRAKE } },
  );
});

test('signing in with the right password wipes the misses before it', async () => {
  await withApp(
    async ({ call }) => {
      await signUp(call, ANA);
      // Two misses and a hit, three times over: six misses in all, and never three in a row.
      for (let round = 0; round < 3; round += 1) {
        assertRefused(await logIn(call, ANA, WRONG_PASSWORD), 401, 'wrong_login');
        assertRefused(await logIn(call, ANA, WRONG_PASSWORD), 401, 'wrong_login');
        assert.equal((await logIn(call, ANA, PASSWORD)).status, 200, `round ${round}`);
      }
      // Three in a row are still three.
      for (let i = 0; i < 3; i += 1) assertRefused(await logIn(call, ANA, WRONG_PASSWORD), 401, 'wrong_login');
      assertSlowDown(await logIn(call, ANA, PASSWORD), 10);
    },
    { limits: { backoff: BRAKE } },
  );
});

test('the brake is on one address trying one account; everyone together gets four times as many misses before the account is held for all', async () => {
  await withApp(
    async ({ call, clock }) => {
      await call('POST', '/api/auth/signup', { body: { email: ANA, password: PASSWORD }, ...from('10.0.0.9') });
      await call('POST', '/api/auth/signup', { body: { email: BEN, password: PASSWORD }, ...from('10.0.0.9') });

      // A stranger misses three times and is held.
      for (let i = 0; i < 3; i += 1) assertRefused(await logIn(call, ANA, WRONG_PASSWORD, from('10.0.0.1')), 401, 'wrong_login');
      assertSlowDown(await logIn(call, ANA, WRONG_PASSWORD, from('10.0.0.1')), 10);
      // Held for that account only, and the owner at another address is not held at all.
      assert.equal((await logIn(call, BEN, PASSWORD, from('10.0.0.1'))).status, 200);
      assert.equal((await logIn(call, ANA, PASSWORD, from('10.0.0.2'))).status, 200);

      // Strangers at many addresses, one miss each: with the three above, eleven misses.
      for (let i = 0; i < 8; i += 1) assertRefused(await logIn(call, ANA, WRONG_PASSWORD, from(`10.0.1.${i}`)), 401, 'wrong_login');
      assert.equal((await logIn(call, ANA, PASSWORD, from('10.0.0.3'))).status, 200, 'eleven misses: the owner still gets in');

      // The twelfth miss, four times three, holds the account for everyone, whoever they are and whatever they send.
      assertRefused(await logIn(call, ANA, WRONG_PASSWORD, from('10.0.1.8')), 401, 'wrong_login');
      assertSlowDown(await logIn(call, ANA, PASSWORD, from('10.0.0.4')), 10);
      assertSlowDown(await logIn(call, ANA, PASSWORD, from('10.0.0.2')), 10);
      assert.equal((await logIn(call, BEN, PASSWORD, from('10.0.0.4'))).status, 200, 'the other account is open');

      clock.t += 10_000;
      assert.equal((await logIn(call, ANA, PASSWORD, from('10.0.0.4'))).status, 200);
    },
    { env: { TRUST_PROXY: '1' }, limits: { backoff: BRAKE } },
  );
});

test('recovery codes are braked like passwords, and the two brakes are apart: a held sign-in does not stop a reset', async () => {
  await withApp(
    async ({ call, clock }) => {
      const made = (await signUp(call, ANA)).json;

      for (let i = 0; i < 3; i += 1) assertRefused(await reset(call, ANA, NOT_A_CODE, OTHER_PASSWORD), 401, 'wrong_code');
      assertSlowDown(await reset(call, ANA, made.recoveryCode, OTHER_PASSWORD), 10);
      // Signing in is another matter.
      assert.equal((await logIn(call, ANA, PASSWORD)).status, 200);

      clock.t += 10_000;
      // Now the password is guessed until signing in is held; the way back in with the code stays open.
      for (let i = 0; i < 3; i += 1) assertRefused(await logIn(call, ANA, WRONG_PASSWORD), 401, 'wrong_login');
      assertSlowDown(await logIn(call, ANA, PASSWORD), 10);
      const back = await reset(call, ANA, made.recoveryCode, OTHER_PASSWORD);
      assert.equal(back.status, 200);
      assert.equal((await call('GET', '/api/me', { token: back.json.token })).status, 200);
    },
    { limits: { backoff: BRAKE } },
  );
});

test('the password that confirms a change is braked too, over the three routes that ask for it', async () => {
  await withApp(
    async ({ call, clock, store }) => {
      const { token } = (await signUp(call, ANA)).json;

      assertRefused(await call('POST', '/api/me/password', { token, body: { current: WRONG_PASSWORD, password: OTHER_PASSWORD } }), 403, 'wrong_password');
      assertRefused(await call('POST', '/api/me/recovery', { token, body: { password: WRONG_PASSWORD } }), 403, 'wrong_password');
      assertRefused(await call('POST', '/api/me/delete', { token, body: { password: WRONG_PASSWORD } }), 403, 'wrong_password');

      // Three misses, one on each route: the fourth try waits, on whichever route and with the right password.
      assertSlowDown(await call('POST', '/api/me/delete', { token, body: { password: PASSWORD } }), 10);
      assertSlowDown(await call('POST', '/api/me/recovery', { token, body: { password: PASSWORD } }), 10);
      assertSlowDown(await call('POST', '/api/me/password', { token, body: { current: PASSWORD, password: OTHER_PASSWORD } }), 10);
      assert.equal(await store.count(), 1, 'the account was not deleted');

      // The session is as good as it was, and signing in is not held by it.
      assert.equal((await call('GET', '/api/me', { token })).status, 200);
      assert.equal((await logIn(call, ANA, PASSWORD)).status, 200);

      clock.t += 10_000;
      assert.equal((await call('POST', '/api/me/recovery', { token, body: { password: PASSWORD } })).status, 200);
    },
    { limits: { backoff: BRAKE } },
  );
});

test('one account reads and writes its state so many times, from all its devices together', async () => {
  await withApp(
    async ({ call, clock }) => {
      const phone = (await signUp(call, ANA)).json.token;
      const laptop = (await logIn(call, ANA)).json.token;
      const ben = (await signUp(call, BEN)).json.token;
      const put = (token, key) => call('PUT', '/api/me/state', { token, body: { state: { progress: { [key]: { roleplay: true } } } } });

      assert.equal((await put(phone, 'es:cafe')).status, 200);
      assert.equal((await call('GET', '/api/me/state', { token: laptop })).status, 200);
      assert.equal((await put(laptop, 'es:hotel')).status, 200);

      // Three in the minute. The fourth is told to wait, whichever device sends it and whether it reads or writes.
      const refused = await put(phone, 'es:taxi');
      assert.deepEqual([refused.status, refused.json.code, refused.json.retryAfter, refused.headers['retry-after']], [429, 'slow_down', 60, '60']);
      assertSlowDown(await call('GET', '/api/me/state', { token: laptop }), 60);
      // Another account has a count of its own, and the other routes of this one are not counted.
      assert.equal((await put(ben, 'es:cafe')).status, 200);
      assert.equal((await call('GET', '/api/me', { token: phone })).status, 200);

      clock.t += MINUTE;
      const read = await call('GET', '/api/me/state', { token: phone });
      assert.equal(read.status, 200);
      assert.deepEqual(Object.keys(read.json.state.progress), ['es:cafe', 'es:hotel'], 'the write that was told to wait was not carried out');
      assert.equal(read.json.rev, 2);
    },
    { limits: { sync: { max: 3, windowMs: MINUTE } } },
  );
});

test('while one sign-in for an account is being checked, another from the same address is told to wait a second and is not checked', async () => {
  // The store the server is given holds a sign-in for ANA until the test lets it go.
  const gate = { hold: null, entered: null, checked: 0 };
  const wrap = (store) => ({
    ...store,
    login: async (input) => {
      if (input.email === ANA) {
        gate.checked += 1;
        if (gate.hold) {
          gate.entered();
          await gate.hold;
        }
      }
      return store.login(input);
    },
  });

  await withApp(
    async ({ call }) => {
      await signUp(call, ANA);
      await signUp(call, BEN);

      for (const [password, status] of [
        [PASSWORD, 200],
        [WRONG_PASSWORD, 401],
      ]) {
        gate.checked = 0;
        let release;
        const entered = new Promise((resolve) => {
          gate.entered = resolve;
        });
        gate.hold = new Promise((resolve) => {
          release = resolve;
        });

        // The first is inside the store, where the password is checked. Five more arrive meanwhile.
        const first = logIn(call, ANA, password);
        await entered;
        const meanwhile = await Promise.all(Array.from({ length: 5 }, () => logIn(call, ANA, password)));
        for (const res of meanwhile) assertSlowDown(res, 1);
        assert.equal(gate.checked, 1, 'none of the five reached the store');
        // A sign-in for another account is not in the way of anything.
        assert.equal((await logIn(call, BEN)).status, 200);

        gate.hold = null;
        release();
        assert.equal((await first).status, status);
      }

      // Being told to wait is not a miss: one wrong password was counted above, not six.
      assertRefused(await logIn(call, ANA, WRONG_PASSWORD), 401, 'wrong_login');
      assertRefused(await logIn(call, ANA, WRONG_PASSWORD), 401, 'wrong_login');
      assertSlowDown(await logIn(call, ANA, PASSWORD), 10);
    },
    { wrap, limits: { backoff: BRAKE } },
  );
});

test('two sign-ins for one account sent at the same moment: at least one is answered properly, and neither is an error of the server', async () => {
  await withApp(async ({ call, logged }) => {
    await signUp(call, ANA);

    for (let round = 0; round < 5; round += 1) {
      const both = await Promise.all([logIn(call, ANA), logIn(call, ANA)]);
      for (const res of both) {
        assert.ok(res.status === 200 || res.status === 429, `answered ${res.status} ${res.text}`);
        // The one that came while the other was being checked is told to try again in a second.
        if (res.status === 429) assertSlowDown(res, 1);
      }
      assert.ok(both.some((res) => res.status === 200), 'the right password got in');
    }

    const wrong = await Promise.all(Array.from({ length: 6 }, () => logIn(call, ANA, WRONG_PASSWORD)));
    for (const res of wrong) {
      assert.ok(res.status === 401 || res.status === 429, `answered ${res.status} ${res.text}`);
      if (res.status === 429) assertSlowDown(res, 1);
    }
    assert.ok(wrong.some((res) => res.status === 401));
    assert.deepEqual(logged, []);
  });
});

test('the address of a request is the one it comes from; a forwarded address counts only when a proxy is trusted', async () => {
  const limits = { attempts: { max: 3, windowMs: MINUTE } };

  // No proxy is named: the header is anyone's to write, and it is not read.
  await withApp(
    async ({ call }) => {
      for (let i = 0; i < 3; i += 1) assertRefused(await logIn(call, NOBODY, WRONG_PASSWORD, from(`10.1.0.${i}`)), 401, 'wrong_login');
      assertSlowDown(await logIn(call, NOBODY, WRONG_PASSWORD, from('10.1.0.99')), 60);
    },
    { limits },
  );

  // One proxy in front: the address it adds, the last in the list, is the visitor's.
  await withApp(
    async ({ call }) => {
      for (let i = 0; i < 3; i += 1) assertRefused(await logIn(call, NOBODY, WRONG_PASSWORD, from('10.1.0.1')), 401, 'wrong_login');
      assertSlowDown(await logIn(call, NOBODY, WRONG_PASSWORD, from('10.1.0.1')), 60);
      assertRefused(await logIn(call, NOBODY, WRONG_PASSWORD, from('10.1.0.2')), 401, 'wrong_login');
      // An address the visitor wrote in front of it changes nothing.
      assertSlowDown(await logIn(call, NOBODY, WRONG_PASSWORD, from('10.9.9.9, 10.1.0.1')), 60);
      assertSlowDown(await logIn(call, NOBODY, WRONG_PASSWORD, from('10.1.0.2, 10.1.0.1')), 60);
    },
    { env: { TRUST_PROXY: '1' }, limits },
  );
});

/* ---------- Other headers and other failures ---------- */

test('a key header that does not fit stops the routes that would use the key, and not the account routes', async () => {
  await withApp(async ({ call }) => {
    const broken = [{ 'x-ai-key': 'has a space in it' }, { 'x-ai-provider': 'nobody-knows', 'x-ai-key': 'k'.repeat(20) }, { 'x-ai-provider': 'gemini' }, { 'x-ai-provider': 'gemini', 'x-ai-key': 'short' }];
    for (const [i, headers] of broken.entries()) {
      const email = `learner${i}@example.com`;
      const made = await call('POST', '/api/auth/signup', { body: { email, password: PASSWORD }, headers });
      assert.equal(made.status, 201, JSON.stringify(headers));
      const { token } = made.json;
      const second = await logIn(call, email, PASSWORD, { headers });
      assert.equal(second.status, 200);
      assert.equal((await call('GET', '/api/me', { token, headers })).status, 200);
      if (i === 0) {
        // The other account routes, once.
        assertRefused(await logIn(call, email, WRONG_PASSWORD, { headers }), 401, 'wrong_login');
        assert.equal((await call('PUT', '/api/me/state', { token, headers, body: { state: {} } })).status, 200);
        assert.equal((await call('GET', '/api/me/state', { token, headers })).status, 200);
        assert.equal((await call('PATCH', '/api/me', { token, headers, body: { name: 'Ana' } })).status, 200);
        assert.equal((await call('POST', '/api/me/recovery', { token, headers, body: { password: PASSWORD } })).status, 200);
        assert.equal((await call('POST', '/api/auth/logout', { token, headers })).status, 204);
      }

      // The tutor refuses the same request (using an active session), and health says what is wrong with the key.
      const turn = await call('POST', '/api/turn', { token: second.json.token, headers, body: { learner: LEARNER, scenarioId: 'cafe', history: [], message: '' } });
      assert.equal(turn.status, 400);
      const health = await call('GET', '/api/health', { headers });
      assert.equal(health.status, 200);
      assert.equal(typeof health.json.keyProblem, 'string');
    }
  });
});

test('when accounts are enabled, all app/tutor/voice/trace API routes reject signed-out requests with 401 signed_out', async () => {
  await withApp(async ({ call }) => {
    const gated = [
      ['POST', '/api/turn', { learner: LEARNER, scenarioId: 'cafe', history: [], message: '' }],
      ['POST', '/api/scenario', { learner: LEARNER, situation: 'Ordering coffee' }],
      ['POST', '/api/ask', { learner: LEARNER, question: 'How do I say hello?' }],
      ['POST', '/api/say', { learner: LEARNER, text: 'Hello' }],
      ['POST', '/api/recap', { learner: LEARNER, scenarioId: 'cafe', turns: [{ said: 'hola', corrected: '', ok: true }] }],
      ['POST', '/api/ai/check', {}],
      ['POST', '/api/speak', { text: 'Hola' }],
      ['GET', '/api/trace', undefined],
    ];

    for (const [method, route, body] of gated) {
      for (const token of [undefined, MADE_UP_TOKEN]) {
        const res = await call(method, route, { body, token });
        assertRefused(res, 401, 'signed_out');
      }
    }

    const { token } = (await signUp(call, ANA)).json;
    const turn = await call('POST', '/api/turn', { token, body: { learner: LEARNER, scenarioId: 'cafe', history: [], message: '' } });
    assert.equal(turn.status, 200);
    assert.equal((await call('GET', '/api/trace', { token })).status, 200);

    // After logout the same token is immediately rejected again.
    await call('POST', '/api/auth/logout', { token });
    assertRefused(await call('POST', '/api/turn', { token, body: { learner: LEARNER, scenarioId: 'cafe', history: [], message: '' } }), 401, 'signed_out');
    assertRefused(await call('GET', '/api/trace', { token }), 401, 'signed_out');
  });
});

test('every answer carries the headers that say how the page may be used', async () => {
  await withApp(async ({ call }) => {
    const { token } = (await signUp(call, ANA)).json;
    const answers = [
      await call('GET', '/api/health'),
      await call('GET', '/api/me', { token }),
      await call('GET', '/api/me'), // 401
      await logIn(call, ANA, WRONG_PASSWORD), // 401
      await call('POST', '/api/auth/login', { raw: '{' }), // 400 from the reader of bodies
      await call('POST', '/api/auth/logout', { token }), // 204, no body
      await call('GET', '/api/nothing-here'), // 404 in JSON
    ];
    assert.deepEqual(
      answers.map((res) => res.status),
      [200, 200, 401, 401, 400, 204, 404],
    );

    for (const res of answers) {
      const policy = directivesOf(res.headers['content-security-policy']);
      // Scripts from this site and nowhere else: not written into the page, not made from text, not from any other host.
      assert.deepEqual(policy['script-src'], ["'self'"]);
      assert.deepEqual(policy['default-src'], ["'self'"]);
      assert.deepEqual(policy['object-src'], ["'none'"]);
      assert.deepEqual(policy['base-uri'], ["'self'"]);
      assert.deepEqual(policy['form-action'], ["'self'"]);
      assert.deepEqual(policy['connect-src'], ["'self'"]);
      for (const [name, values] of Object.entries(policy)) {
        assert.ok(!values.includes('*') && !values.includes('http:') && !values.includes('https:'), `${name} names no host at large`);
        assert.ok(!values.includes("'unsafe-eval'"), `${name} does not allow code from text`);
        if (name !== 'style-src') assert.ok(!values.includes("'unsafe-inline'"), `${name} does not allow what is written into the page`);
      }
      // Unset, anyone may show the app in a frame, and nothing asks browsers for HTTPS.
      assert.equal(policy['frame-ancestors'], undefined);
      assert.equal(res.headers['strict-transport-security'], undefined);

      assert.equal(res.headers['x-content-type-options'], 'nosniff');
      assert.equal(res.headers['referrer-policy'], 'same-origin');
      const permissions = res.headers['permissions-policy'];
      for (const refused of ['camera=()', 'geolocation=()', 'payment=()', 'usb=()']) assert.ok(permissions.includes(refused), refused);
      assert.ok(permissions.includes('microphone=(self)'), 'the microphone is for this site: speaking is the point of it');
      assert.equal(res.headers['x-powered-by'], undefined);
    }

    // The page Express writes itself for an address that is nothing at all has a policy of its own: it allows nothing.
    const page = await call('POST', '/nowhere-at-all', { body: {} });
    assert.equal(page.status, 404);
    assert.match(page.headers['content-type'], /^text\/html/);
    const none = directivesOf(page.headers['content-security-policy']);
    assert.deepEqual(none['default-src'], ["'none'"]);
    assert.equal(none['script-src'], undefined);
    assert.equal(page.headers['x-content-type-options'], 'nosniff');
    assert.equal(page.headers['referrer-policy'], 'same-origin');
    assert.ok(page.headers['permissions-policy']);
  });
});

test('HTTPS=on adds Strict-Transport-Security, and nothing else does', async () => {
  await withApp(
    async ({ call }) => {
      for (const res of [await call('GET', '/api/health'), await call('GET', '/api/nothing-here'), await call('GET', '/api/me'), await call('POST', '/nowhere-at-all', { body: {} })]) {
        const header = res.headers['strict-transport-security'];
        assert.ok(header, `${res.method} ${res.route}`);
        assert.ok(Number(/max-age=(\d+)/.exec(header)[1]) >= 180 * 86_400, 'half a year at the least');
      }
    },
    { env: { HTTPS: 'on' }, accounts: false },
  );

  for (const env of [{}, { HTTPS: '' }, { HTTPS: 'off' }, { HTTPS: 'no' }, { HTTPS: '0' }]) {
    assert.equal(readConfig(env).https, false, JSON.stringify(env));
  }
  assert.equal(readConfig({ HTTPS: 'on' }).https, true);
  await withApp(async ({ call }) => assert.equal((await call('GET', '/api/health')).headers['strict-transport-security'], undefined), { env: { HTTPS: 'off' }, accounts: false });
});

test('FRAME_ANCESTORS says who may show the app in a frame, and nothing else can ride into the header on it', async () => {
  const framed = async (value) => {
    let found;
    await withApp(
      async ({ call }) => {
        const answers = [await call('GET', '/api/health'), await call('GET', '/api/nothing-here'), await call('GET', '/api/me')];
        const policies = answers.map((res) => res.headers['content-security-policy']);
        assert.equal(new Set(policies).size, 1, 'the same policy on every answer of the API');
        found = { policy: directivesOf(policies[0]), headers: answers[0].headers };
      },
      { env: { FRAME_ANCESTORS: value }, accounts: false },
    );
    return found;
  };

  // none and self get the quotes the header wants, with or without them in the setting.
  for (const [value, expected] of [
    ['none', ["'none'"]],
    ["'none'", ["'none'"]],
    ['self', ["'self'"]],
    ["'self'", ["'self'"]],
    ['https://school.example', ['https://school.example']],
    ['self https://school.example https://*.partner.example:8443', ["'self'", 'https://school.example', 'https://*.partner.example:8443']],
    ['  self   http://localhost:5173  ', ["'self'", 'http://localhost:5173']],
  ]) {
    const { policy } = await framed(value);
    assert.deepEqual(policy['frame-ancestors'], expected, value);
    assert.deepEqual(policy['script-src'], ["'self'"]);
    assert.equal(readConfig({ FRAME_ANCESTORS: value }).frameAncestors, expected.join(' '));
  }

  // Unset or empty: the header says nothing about frames.
  assert.equal(readConfig({}).frameAncestors, '');
  const unset = (await framed('')).policy;
  assert.equal(unset['frame-ancestors'], undefined);

  // Things that are not origins: more directives, other headers, addresses with a path, scripts, a bare star.
  const junk = ['none; script-src *', "self; script-src 'unsafe-inline' *; object-src *", 'https://school.example\r\nX-Injected: yes', 'https://school.example\nSet-Cookie: a=b', 'https://school.example/path', 'javascript:alert(1)', '*', 'https://school.example,https://other.example', "'unsafe-inline'", 'data:', 'https://school.example;'];
  for (const value of junk) {
    const { policy, headers } = await framed(value);
    // Every other directive is as it is with nothing set: none was added, and none was changed.
    const { 'frame-ancestors': sources = [], ...others } = policy;
    assert.deepEqual(others, unset, JSON.stringify(value));
    assert.equal(headers['x-injected'], undefined);
    assert.equal(headers['set-cookie'], undefined);
    // Whatever is left of the setting under frame-ancestors is none, self or a plain origin.
    for (const source of sources) assert.match(source, /^('none'|'self'|https?:\/\/[\w.*:-]+)$/, JSON.stringify(value));
  }
});

test('the settings for accounts are read from the environment', () => {
  // Accounts are on unless they are turned off, in the folder that is named.
  assert.equal(readConfig({}).accounts, true);
  assert.equal(readConfig({ ACCOUNTS: 'on' }).accounts, true);
  assert.equal(readConfig({ ACCOUNTS: 'off' }).accounts, false);
  assert.equal(readConfig({}).dataDir, 'data');
  assert.equal(readConfig({ DATA_DIR: '/var/lib/parlance' }).dataDir, '/var/lib/parlance');

  // How many proxies stand in front. Unset, none: the address of a request is the one it comes from.
  assert.equal(readConfig({}).trustProxy, false);
  assert.equal(readConfig({ TRUST_PROXY: '' }).trustProxy, false);
  assert.equal(readConfig({ TRUST_PROXY: '0' }).trustProxy, 0);
  assert.equal(readConfig({ TRUST_PROXY: '1' }).trustProxy, 1);
  assert.equal(readConfig({ TRUST_PROXY: '2' }).trustProxy, 2);
  for (const not of ['yes', 'on', '-1', '1.5', 'one', ' 1']) assert.equal(readConfig({ TRUST_PROXY: not }).trustProxy, false, not);

  // The limits a server starts with when it is given none.
  assert.deepEqual(Object.keys(ACCOUNT_LIMITS).sort(), ['attempts', 'backoff', 'signups', 'sync']);
  for (const name of ['attempts', 'signups', 'sync']) {
    assert.ok(Number.isInteger(ACCOUNT_LIMITS[name].max) && ACCOUNT_LIMITS[name].max > 0, name);
    assert.ok(ACCOUNT_LIMITS[name].windowMs >= MINUTE, name);
  }
  assert.ok(ACCOUNT_LIMITS.signups.max <= ACCOUNT_LIMITS.attempts.max, 'making accounts is rarer than signing in');
});

test('a server started with no limits of its own uses ACCOUNT_LIMITS: five free misses, then thirty seconds', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'parlance-'));
  let t = START;
  const store = createAccounts({ dir, now: () => t, scrypt: CHEAP });
  const server = createApp(readConfig({}), { accounts: store, now: () => t }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const post = async (body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  try {
    await store.create({ email: ANA, password: PASSWORD });
    for (let i = 0; i < 5; i += 1) assert.equal((await post({ email: ANA, password: WRONG_PASSWORD })).status, 401);
    const held = await post({ email: ANA, password: PASSWORD });
    assert.deepEqual([held.status, held.json.code, held.json.retryAfter], [429, 'slow_down', 30]);
    t += 30_000;
    assert.equal((await post({ email: ANA, password: PASSWORD })).status, 200);

    // And so many tries for one address in the window that is set: seven were made above.
    const { max, windowMs } = ACCOUNT_LIMITS.attempts;
    for (let i = 7; i < max; i += 1) assert.equal((await post({ email: `nobody${i}@example.com`, password: WRONG_PASSWORD })).status, 401, `try ${i + 1}`);
    const refused = await post({ email: ANA, password: PASSWORD });
    assert.deepEqual([refused.status, refused.json.code, refused.json.retryAfter], [429, 'slow_down', windowMs / 1_000 - 30]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await store.flush();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('when the password queue is full the answer is 503 busy, which is not a miss; when accounts are full, 503 accounts_full', async () => {
  await withApp(
    async ({ call, logged }) => {
      await signUp(call, ANA);

      // Hashing waits in a queue (passwords.js). Two slow hashes take the two places and forty more wait behind them.
      const slow = { N: 2 ** 15, r: 8, p: 1, keylen: 32 };
      const filling = [hashPassword('filling the queue', slow), hashPassword('filling the queue', slow), ...Array.from({ length: 40 }, () => hashPassword('filling the queue', CHEAP))];
      const busy = await logIn(call, ANA, PASSWORD);
      await Promise.allSettled(filling);

      assert.deepEqual([busy.status, busy.json], [503, { error: 'The server is busy. Try again in a moment.', code: 'busy' }]);
      assert.equal(logged.length, 1);
      assert.match(logged[0], /^\[POST \/api\/auth\/login\] The server is busy\. Try again in a moment\. \| password queue is full$/);

      // With one free miss, a miss would now be held. Busy was not one.
      assert.equal((await logIn(call, ANA, PASSWORD)).status, 200);
      assertRefused(await logIn(call, ANA, WRONG_PASSWORD), 401, 'wrong_login');
      assertSlowDown(await logIn(call, ANA, PASSWORD), 10);

      // One account is all this store takes.
      const full = await signUp(call, BEN);
      assert.deepEqual([full.status, full.json], [503, { error: 'New accounts cannot be created right now.', code: 'accounts_full' }]);
      assertRefused(await signUp(call, ANA, OTHER_PASSWORD), 409, 'email_taken');
      assert.equal(logged.length, 2);
      assert.match(logged[1], /maxAccounts reached$/);
    },
    { store: { maxAccounts: 1 }, limits: { backoff: { ...BRAKE, free: 1 } } },
  );
});

test('an account file that cannot be read is a 500 that says nothing about files; the log has the detail, and other accounts work', async () => {
  await withApp(async ({ call, dir, folder, logged }) => {
    // The account is made by another store on the same folder, so that the server has to read the file.
    const before = createAccounts({ dir, scrypt: CHEAP, now: () => START });
    const made = await before.create({ email: ANA, password: PASSWORD });
    await before.flush();
    const file = path.join(folder, `${made.user.id}.json`);
    const damaged = readFileSync(file, 'utf8').slice(0, 40);
    writeFileSync(file, damaged);

    const failed = { error: 'Something went wrong on the server.' };
    const calls = [
      () => logIn(call, ANA, PASSWORD),
      () => signUp(call, ANA, PASSWORD),
      () => reset(call, ANA, made.recoveryCode, OTHER_PASSWORD),
      () => call('GET', '/api/me', { token: made.token }),
      () => call('PATCH', '/api/me', { token: made.token, body: { name: 'Ana' } }),
      () => call('GET', '/api/me/state', { token: made.token }),
      () => call('PUT', '/api/me/state', { token: made.token, body: { state: {} } }),
      () => call('POST', '/api/me/delete', { token: made.token, body: { password: PASSWORD } }),
      () => call('POST', '/api/auth/logout', { token: made.token }),
    ];
    for (const [i, send] of calls.entries()) {
      const res = await send();
      assert.deepEqual([res.status, res.json], [500, failed], `${res.method} ${res.route}`);
      assert.equal(logged.length, i + 1, 'one line in the log for each');
      assert.ok(logged[i].startsWith(`[${res.method} ${res.route}] Something went wrong on the server. | account file ${made.user.id}.json`), logged[i]);
      assert.equal(readFileSync(file, 'utf8'), damaged, 'the file is as it was');
    }

    // Someone else signs up, signs in and syncs as if nothing were wrong.
    const ben = await signUp(call, BEN);
    assert.equal(ben.status, 201);
    assert.equal((await logIn(call, BEN)).status, 200);
    assert.equal((await call('PUT', '/api/me/state', { token: ben.json.token, body: { state: {} } })).status, 200);
    assert.equal(logged.length, calls.length);
  });
});
