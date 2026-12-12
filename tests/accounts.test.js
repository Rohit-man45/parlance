/**
 * Tests for the account store (server/accounts.js) on its own, without HTTP:
 * accounts, sessions, passwords, recovery codes and the learner's state, kept
 * as files in a folder.
 *
 * Every test has a folder of its own under the system's temporary folder,
 * removed when the test ends, and a clock that stands still until the test
 * moves it. Passwords are hashed with the cheapest scrypt settings.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { NAME_MAX, SESSION_DAYS, createAccounts, idOf, tidyEmail, tidyName } from '../server/accounts.js';
import { HttpError } from '../server/errors.js';
import { hashCode, hashPassword } from '../server/passwords.js';
import { cleanState, sameState } from '../shared/state.js';

/* ---------- Helpers ---------- */

const CHEAP = { N: 1024, r: 8, p: 1, keylen: 32 };
const DAY = 86_400_000;
const MINUTE = 60_000;
const START = Date.UTC(2026, 0, 15, 12);

const ANA = 'ana@example.com';
const BEN = 'ben@example.com';
const NOBODY = 'nobody@example.com';
const PASSWORD = 'correct horse 41 staple';
const OTHER_PASSWORD = 'seven tall ships 1905';
const THIRD_PASSWORD = 'lantern under the 9 oaks';

const CODE_SHAPE = /^[2-9A-HJKMNP-Z]{5}(?:-[2-9A-HJKMNP-Z]{5}){3}$/;
const TOKEN_SHAPE = /^[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/;

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const secretOf = (token) => token.split('.')[1];
/** The same text as a keyboard set to full width types it. */
const fullwidth = (text) => [...text].map((ch) => String.fromCodePoint(ch.codePointAt(0) + 0xfee0)).join('');

/** A small random generator with a seed, so that a failure can be repeated (mulberry32). */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Runs a test with a store in a folder of its own: fn({ store, open, folder, clock }).
 * open() gives another store on the same folder, which is what a restart of the server is.
 */
async function withStore(fn, options = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'parlance-'));
  const clock = { t: START };
  const opened = [];
  const open = (more = {}) => {
    const store = createAccounts({ dir, now: () => clock.t, scrypt: CHEAP, ...options, ...more });
    opened.push(store);
    return store;
  };
  try {
    await fn({ store: open(), open, dir, folder: path.join(dir, 'accounts'), clock });
  } finally {
    await Promise.all(opened.map((store) => store.flush()));
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The error a call ends in. The test fails when the call succeeds. */
async function refusal(promise) {
  const outcome = await promise.then(
    () => ({ err: null }),
    (err) => ({ err }),
  );
  if (!outcome.err) assert.fail('the call was expected to be refused, and it succeeded');
  return outcome.err;
}

/** Checks that a call is refused with this status and code, by an error that is safe to show. */
async function refused(promise, status, code) {
  const err = await refusal(promise);
  assert.ok(err instanceof HttpError, `expected an HttpError, got ${err?.name}: ${err?.message}`);
  assert.deepEqual([err.status, err.code], [status, code]);
  return err;
}

/** Everything about a refusal that a caller could tell two refusals apart by. */
const faceOf = (err) => ({ name: err.name, message: err.message, status: err.status, code: err.code, detail: err.detail, extra: err.extra });

const accountFile = (folder, email) => path.join(folder, `${idOf(email)}.json`);
const stateFile = (folder, email) => path.join(folder, `${idOf(email)}.state.json`);
const storedAccount = (folder, email) => JSON.parse(readFileSync(accountFile(folder, email), 'utf8'));
const storedState = (folder, email) => JSON.parse(readFileSync(stateFile(folder, email), 'utf8'));
/** What tells whether a file was written again: every write puts a new file in its place. */
const fileId = (file) => statSync(file).ino;

/** Which of these tokens are sessions now. */
async function alive(store, tokens) {
  const answers = [];
  for (const token of tokens) answers.push(Boolean(await store.authenticate(token)));
  return answers;
}

/** One step finished in one situation. */
const step = (key, flag = 'roleplay') => ({ progress: { [key]: { [flag]: true } } });
/** A saved phrase. */
const phrase = (text, at) => ({ lang: 'es', locale: 'es-ES', text, roman: '', meaning: `(${text})`, from: 'Café', ease: 2.5, interval: 0, reps: 0, due: at, at });

/* ---------- Addresses and names ---------- */

test('an address is compared in lower case, without the spaces around it, in one Unicode form', () => {
  assert.equal(tidyEmail('  Ana@Example.COM '), ANA);
  assert.equal(tidyEmail(`\t${ANA}\n`), ANA);
  assert.equal(tidyEmail(fullwidth(ANA)), ANA);
  assert.equal(tidyEmail('Jos\u00e9@Ex\u00e4mple.com'), tidyEmail('JOSE\u0301@EXA\u0308MPLE.COM'), 'an accent as its own code point is the same letter');
  assert.equal(tidyEmail(null), '');
  assert.equal(tidyEmail(undefined), '');

  // The id of an account is made from that form, and from nothing else.
  assert.match(idOf(ANA), /^[0-9a-f]{32}$/);
  for (const spelling of ['ANA@EXAMPLE.COM', ' Ana@Example.com ', fullwidth(ANA)]) assert.equal(idOf(spelling), idOf(ANA), spelling);
  assert.notEqual(idOf(ANA), idOf(BEN));
  assert.notEqual(idOf(ANA), idOf('ana@example.org'));
  assert.notEqual(idOf(ANA), idOf('ana+1@example.com'));
});

test('tidying an address a second time changes nothing', () => {
  // The stored address is the tidy one, and it is tidied again whenever it is compared: it must stay as it is.
  const samples = ['Ana@Example.COM', '\u0130stanbul@example.com', '\u039f\u0394\u039f\u03a3@example.com', 'STRASSE@example.com', 'J\u030cana@example.com', '\u03aa\u0301@example.com', 'T\u0308om@example.com'];

  // Letters, marks that attach to the letter before them, and forms that NFKC replaces.
  const pieces = ['a', 'J', 'T', 'H', 'W', 'Y', 'I', 'S', '\u0130', '\u00df', '\u1e9e', '\u03a3', '\u0391', '\u0397', '\u03a9', '\u03aa', '\u03ab', '\u1fbc', '\u01c5', '\u212a', '\ufb01', '\uff21', '\u0300', '\u0301', '\u0308', '\u030a', '\u030c', '\u0331', '\u0342', '\u0345', '\u0307', '\u0323'];
  const rand = seeded(0xadd7e55);
  for (let i = 0; i < 400; i += 1) {
    const length = 1 + Math.floor(rand() * 6);
    let local = '';
    for (let j = 0; j < length; j += 1) local += pieces[Math.floor(rand() * pieces.length)];
    samples.push(`${local}@example.com`);
  }

  const changed = samples.filter((sample) => tidyEmail(tidyEmail(sample)) !== tidyEmail(sample));
  const shown = changed.slice(0, 5).map((sample) => [...sample.split('@')[0]].map((ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`).join(' '));
  assert.deepEqual(shown, [], `${changed.length} of ${samples.length} addresses are tidied differently the second time; the part before the @ of the first ones is shown`);
});

test('a name is kept on one line, without control characters, and cut by whole characters', () => {
  assert.equal(NAME_MAX, 60);
  assert.equal(tidyName('  Ana   Mar\u00eda  '), 'Ana Mar\u00eda');
  assert.equal(tidyName('Ana\u0000\u0007 Mar\u00eda\r\n\tL\u00f3pez\u2028\u2029!'), 'Ana Mar\u00eda L\u00f3pez !');
  assert.equal(tidyName('\u0001\u001f\u007f\u0085\u009f'), '');
  assert.equal(tidyName(fullwidth('Ana')), 'Ana');
  assert.equal(tidyName(null), '');
  assert.equal(tidyName(undefined), '');
  assert.equal(tidyName(''), '');
  assert.equal(tidyName(42), '42');

  // Sixty characters, counted as characters: an emoji is one, and is never cut in half.
  assert.equal(tidyName('x'.repeat(500)), 'x'.repeat(NAME_MAX));
  const emoji = tidyName('\u{1F600}'.repeat(100));
  assert.equal([...emoji].length, NAME_MAX);
  assert.equal(emoji.length, 2 * NAME_MAX);
  assert.ok(emoji.isWellFormed());

  // A cut that would end in a space ends before it.
  assert.equal(tidyName(`${'x'.repeat(NAME_MAX - 1)} y`), 'x'.repeat(NAME_MAX - 1));
  // A tidy name stays as it is.
  for (const name of ['Ana Mar\u00eda', 'x'.repeat(NAME_MAX), emoji, '']) assert.equal(tidyName(name), name);
});

/* ---------- Creating an account and signing in ---------- */

test('a new account is signed in: its token says whose it is', async () => {
  await withStore(async ({ store, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD, name: '  Ana\tMar\u00eda ' });

    assert.deepEqual(Object.keys(made).sort(), ['recoveryCode', 'token', 'user']);
    assert.deepEqual(made.user, { id: idOf(ANA), email: ANA, name: 'Ana Mar\u00eda', createdAt: START });
    assert.match(made.token, TOKEN_SHAPE);
    assert.ok(made.token.startsWith(`${made.user.id}.`));
    assert.match(made.recoveryCode, CODE_SHAPE);

    const auth = await store.authenticate(made.token);
    assert.deepEqual(Object.keys(auth).sort(), ['id', 'session', 'user']);
    assert.deepEqual(auth.user, made.user);
    assert.equal(auth.id, made.user.id);
    assert.equal(auth.session, sha256(secretOf(made.token)), 'a session is known by the hash of its secret');

    assert.equal(await store.count(), 1);
    assert.deepEqual(readdirSync(folder), [`${made.user.id}.json`]);

    // A name is not needed.
    const plain = await store.create({ email: BEN, password: PASSWORD });
    assert.equal(plain.user.name, '');
    assert.equal(await store.count(), 2);
    assert.notEqual(plain.token, made.token);
    assert.notEqual(plain.recoveryCode, made.recoveryCode);
  });
});

test('the same address in other letter case or with spaces around it is the same account', async () => {
  await withStore(async ({ store }) => {
    const made = await store.create({ email: '  Ana@Example.COM ', password: PASSWORD });
    assert.equal(made.user.email, ANA);

    for (const spelling of [ANA, 'ANA@EXAMPLE.COM', 'Ana@Example.com', ` ${ANA}`, `${ANA}\n`, `\t${ANA}  `, fullwidth(ANA)]) {
      const taken = await refused(store.create({ email: spelling, password: OTHER_PASSWORD }), 409, 'email_taken');
      assert.equal(taken.message, 'There is already an account with this email.');
      const session = await store.login({ email: spelling, password: PASSWORD });
      assert.deepEqual(session.user, made.user, JSON.stringify(spelling));
    }
    assert.equal(await store.count(), 1);

    // The refused sign-ups changed nothing: the first password is still the one.
    await refused(store.login({ email: ANA, password: OTHER_PASSWORD }), 401, 'wrong_login');
  });
});

test('signing in: the right password opens a session; a wrong one and an unknown address are refused in the same way', async () => {
  await withStore(async ({ store, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD, name: 'Ana' });

    const session = await store.login({ email: ANA, password: PASSWORD });
    assert.deepEqual(Object.keys(session).sort(), ['token', 'user']);
    assert.deepEqual(session.user, made.user);
    assert.match(session.token, TOKEN_SHAPE);
    assert.notEqual(session.token, made.token);
    assert.deepEqual(await alive(store, [made.token, session.token]), [true, true], 'a second device does not sign the first one out');

    const wrong = await refused(store.login({ email: ANA, password: OTHER_PASSWORD }), 401, 'wrong_login');
    const unknown = await refused(store.login({ email: NOBODY, password: PASSWORD }), 401, 'wrong_login');
    assert.deepEqual(faceOf(wrong), faceOf(unknown), 'nothing in the refusal says whether the address has an account');
    assert.equal(wrong.message, 'Email or password is not right.');

    for (const guess of ['', ' ', PASSWORD.toUpperCase(), `${PASSWORD} `, PASSWORD.slice(0, -1), made.recoveryCode, made.token]) {
      await refused(store.login({ email: ANA, password: guess }), 401, 'wrong_login');
    }
    // A refused sign-in opens nothing.
    assert.equal(storedAccount(folder, ANA).sessions.length, 2);
  });
});

test('only a whole token is a session: a changed character, the id of another account, or anything else is nobody', async () => {
  await withStore(async ({ store }) => {
    const ana = await store.create({ email: ANA, password: PASSWORD });
    const ben = await store.create({ email: BEN, password: PASSWORD });
    const [id, secret] = ana.token.split('.');
    const swapped = (text, at) => `${text.slice(0, at)}${text[at] === 'A' ? 'B' : 'A'}${text.slice(at + 1)}`;

    const nobody = [
      // One character of the secret changed, wherever it is.
      ...[0, 1, 21, 41, 42].map((at) => `${id}.${swapped(secret, at)}`),
      // The secret of one account with the id of another, or of none.
      `${ben.user.id}.${secret}`,
      `${idOf(NOBODY)}.${secret}`,
      // A part missing, said twice, or with something added.
      id,
      secret,
      `${id}.`,
      `.${secret}`,
      `${id}${secret}`,
      `${id}.${secret}.${secret}`,
      `${id}.${secret}A`,
      `${id}.${secret.slice(0, -1)}`,
      ` ${ana.token}`,
      `${ana.token} `,
      `${ana.token}\n`,
      `Bearer ${ana.token}`,
      `${id.toUpperCase()}.${secret}`,
      // The hash of the secret, which is what the file holds, in place of the secret.
      `${id}.${sha256(secret)}`,
      `${id}.${sha256(secret).slice(0, 43)}`,
      // Not tokens at all.
      '',
      ' ',
      '.',
      '..',
      'a.b',
      'null',
      'undefined',
      '../../etc/passwd',
      `${'../'.repeat(10)}aa.${secret}`,
      '\u0000',
      '%00',
      `${'0'.repeat(32)}.${'A'.repeat(43)}`,
      // Very long.
      'a'.repeat(1_000_000),
      'a.'.repeat(500_000),
      `${id}.${'A'.repeat(1_000_000)}`,
      // Not text.
      undefined,
      null,
      0,
      42,
      NaN,
      true,
      false,
      {},
      [],
      { token: ana.token },
      [ana.token, ana.token],
    ];
    for (const token of nobody) assert.equal(await store.authenticate(token), null, String(token).slice(0, 80));

    // Three hundred more, each the real token with one character changed, added or left out at a random place.
    const rand = seeded(0x70cE4);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.';
    for (let i = 0; i < 300; i += 1) {
      const at = Math.floor(rand() * ana.token.length);
      const ch = alphabet[Math.floor(rand() * alphabet.length)];
      const kind = Math.floor(rand() * 3);
      const changed = kind === 0 ? `${ana.token.slice(0, at)}${ch}${ana.token.slice(at + 1)}` : kind === 1 ? `${ana.token.slice(0, at)}${ch}${ana.token.slice(at)}` : `${ana.token.slice(0, at)}${ana.token.slice(at + 1)}`;
      if (changed === ana.token) continue;
      assert.equal(await store.authenticate(changed), null, `case ${i}: ${changed}`);
    }

    // None of that ended a session.
    assert.deepEqual(await alive(store, [ana.token, ben.token]), [true, true]);
  });
});

/* ---------- Sessions ---------- */

test('signing out ends that session and no other', async () => {
  await withStore(async ({ store, open }) => {
    const first = await store.create({ email: ANA, password: PASSWORD });
    const second = await store.login({ email: ANA, password: PASSWORD });
    const third = await store.login({ email: ANA, password: PASSWORD });
    const ben = await store.create({ email: BEN, password: PASSWORD });

    assert.equal(await store.logout(second.token), undefined);
    assert.deepEqual(await alive(store, [first.token, second.token, third.token, ben.token]), [true, false, true, true]);

    // Signing out again, or with something that never was a session, is not an error and ends nothing.
    for (const token of [second.token, 'garbage', '', undefined, null, `${idOf(NOBODY)}.${secretOf(first.token)}`, `${ben.user.id}.${secretOf(first.token)}`]) await store.logout(token);
    assert.deepEqual(await alive(store, [first.token, second.token, third.token, ben.token]), [true, false, true, true]);

    // The session stays ended after a restart, and the others stay open.
    assert.deepEqual(await alive(open(), [first.token, second.token, third.token]), [true, false, true]);
    // The address can sign in again.
    assert.ok((await store.login({ email: ANA, password: PASSWORD })).token);
  });
});

test('signing out with a token that is not a session changes nothing on disk', async () => {
  await withStore(async ({ store, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD });
    const ended = await store.login({ email: ANA, password: PASSWORD });
    await store.logout(ended.token);

    const file = accountFile(folder, ANA);
    const before = { text: readFileSync(file, 'utf8'), file: fileId(file) };
    const [id, secret] = made.token.split('.');
    // Not a token; a made-up secret for this account; this account's secret backwards; a session that has ended.
    for (const token of ['garbage', `${id}.${'A'.repeat(43)}`, `${id}.${[...secret].reverse().join('')}`, ended.token]) await store.logout(token);

    assert.equal(readFileSync(file, 'utf8'), before.text);
    assert.equal(fileId(file), before.file, 'the account file was not written again');
    assert.ok(await store.authenticate(made.token));
  });
});

test('ten sessions are kept: an eleventh sign-in ends the oldest', async () => {
  await withStore(async ({ store, folder, clock }) => {
    const tokens = [(await store.create({ email: ANA, password: PASSWORD })).token];
    for (let i = 0; i < 9; i += 1) {
      clock.t += MINUTE;
      tokens.push((await store.login({ email: ANA, password: PASSWORD })).token);
    }
    assert.deepEqual(await alive(store, tokens), Array(10).fill(true), 'ten devices are all signed in');

    clock.t += MINUTE;
    tokens.push((await store.login({ email: ANA, password: PASSWORD })).token);
    assert.deepEqual(await alive(store, tokens), [false, ...Array(10).fill(true)]);
    assert.equal(storedAccount(folder, ANA).sessions.length, 10);

    // And so on: the twelfth ends the second.
    clock.t += MINUTE;
    tokens.push((await store.login({ email: ANA, password: PASSWORD })).token);
    assert.deepEqual(await alive(store, tokens), [false, false, ...Array(10).fill(true)]);
  });
});

test('the session an eleventh sign-in ends is the one that was used longest ago, not the one that was opened first', async () => {
  await withStore(async ({ store, clock }) => {
    const tokens = [(await store.create({ email: ANA, password: PASSWORD })).token];
    for (let i = 0; i < 9; i += 1) {
      clock.t += MINUTE;
      tokens.push((await store.login({ email: ANA, password: PASSWORD })).token);
    }

    // Two days on, the device that signed in first is the only one still in use.
    clock.t += 2 * DAY;
    assert.ok(await store.authenticate(tokens[0]));

    clock.t += MINUTE;
    tokens.push((await store.login({ email: ANA, password: PASSWORD })).token);
    // The one used longest ago is the second: opened a minute after the first and never used again.
    assert.deepEqual(await alive(store, tokens), [true, false, ...Array(9).fill(true)]);
  });
});

test('a session that is not used ends after SESSION_DAYS', async () => {
  await withStore(async ({ store, folder, clock }) => {
    assert.equal(SESSION_DAYS, 30);
    const first = await store.create({ email: ANA, password: PASSWORD });
    clock.t = START + DAY / 2;
    const second = await store.login({ email: ANA, password: PASSWORD });
    const ben = await store.create({ email: BEN, password: PASSWORD });

    // A millisecond before its time is up a session is good.
    clock.t = START + DAY / 2 + SESSION_DAYS * DAY - 1;
    assert.ok(await store.authenticate(ben.token));

    // To the millisecond thirty days after it was opened, the first one is not. The second is half a day younger.
    clock.t = START + SESSION_DAYS * DAY;
    assert.deepEqual(await alive(store, [first.token, second.token]), [false, true]);

    // A session that ended does not come back, and it is dropped from the file at the next change.
    assert.equal(await store.authenticate(first.token), null);
    assert.deepEqual(
      storedAccount(folder, ANA).sessions.map((session) => session.id),
      [sha256(secretOf(second.token))],
    );
    // The password still signs in.
    assert.ok((await store.login({ email: ANA, password: PASSWORD })).token);
  });
});

test('a session used on a later day lasts SESSION_DAYS from that day, and that is written once a day at most', async () => {
  await withStore(async ({ store, open, folder, clock }) => {
    const { token } = await store.create({ email: ANA, password: PASSWORD });
    const file = accountFile(folder, ANA);
    const opened = fileId(file);

    // Used again on the day it was opened: nothing is written.
    clock.t = START + DAY - 1;
    assert.ok(await store.authenticate(token));
    assert.equal(fileId(file), opened);
    assert.equal(storedAccount(folder, ANA).sessions[0].expiresAt, START + SESSION_DAYS * DAY);

    // Used twenty days later: it now lasts thirty days from then.
    clock.t = START + 20 * DAY;
    assert.ok(await store.authenticate(token));
    const renewed = fileId(file);
    assert.notEqual(renewed, opened);
    assert.deepEqual(storedAccount(folder, ANA).sessions[0], { id: sha256(secretOf(token)), createdAt: START, seenAt: START + 20 * DAY, expiresAt: START + (20 + SESSION_DAYS) * DAY });

    // An hour later nothing is written again.
    clock.t += 60 * MINUTE;
    assert.ok(await store.authenticate(token));
    assert.equal(fileId(file), renewed);

    // Past the day it would first have ended, and on and on while it is used.
    clock.t = START + 45 * DAY;
    assert.ok(await store.authenticate(token));
    clock.t = START + 74 * DAY;
    assert.ok(await store.authenticate(token));
    assert.ok(await open().authenticate(token), 'a restart keeps the new date');

    // Then left alone for thirty days: ended.
    clock.t = START + (74 + SESSION_DAYS) * DAY;
    assert.equal(await store.authenticate(token), null);
    assert.equal(await open().authenticate(token), null);
  });
});

/* ---------- Name, password, recovery code ---------- */

test('a new name is tidied, kept, and told to every session', async () => {
  await withStore(async ({ store, open, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD, name: 'Ana' });
    const other = await store.login({ email: ANA, password: PASSWORD });

    const user = await store.rename(made.user.id, '  Ana\u0000 Mar\u00eda\n ');
    assert.deepEqual(user, { ...made.user, name: 'Ana Mar\u00eda' });
    assert.equal((await store.authenticate(other.token)).user.name, 'Ana Mar\u00eda');
    assert.equal(storedAccount(folder, ANA).name, 'Ana Mar\u00eda');
    assert.equal((await open().authenticate(made.token)).user.name, 'Ana Mar\u00eda');

    assert.equal((await store.rename(made.user.id, 'x'.repeat(500))).name, 'x'.repeat(NAME_MAX));
    assert.equal((await store.rename(made.user.id, '')).name, '', 'a name can be taken away');
    assert.equal((await store.rename(made.user.id, undefined)).name, '');

    // Nothing else about the account changed.
    assert.deepEqual(await alive(store, [made.token, other.token]), [true, true]);
    assert.ok((await store.login({ email: ANA, password: PASSWORD })).token);
  });
});

test('a new password keeps the session that asked for it and ends the others; the old password no longer signs in', async () => {
  await withStore(async ({ store, open, folder }) => {
    const first = await store.create({ email: ANA, password: PASSWORD });
    const second = await store.login({ email: ANA, password: PASSWORD });
    const third = await store.login({ email: ANA, password: PASSWORD });
    const ben = await store.create({ email: BEN, password: PASSWORD });
    const auth = await store.authenticate(second.token);

    // The current password has to be right. A wrong one changes nothing.
    const before = readFileSync(accountFile(folder, ANA), 'utf8');
    const wrong = await refused(store.changePassword(auth.id, auth.session, OTHER_PASSWORD, THIRD_PASSWORD), 403, 'wrong_password');
    assert.equal(wrong.message, 'That password is not right.');
    assert.equal(readFileSync(accountFile(folder, ANA), 'utf8'), before);

    assert.equal(await store.changePassword(auth.id, auth.session, PASSWORD, OTHER_PASSWORD), undefined);
    assert.deepEqual(await alive(store, [first.token, second.token, third.token, ben.token]), [false, true, false, true]);
    await refused(store.login({ email: ANA, password: PASSWORD }), 401, 'wrong_login');
    assert.ok((await store.login({ email: ANA, password: OTHER_PASSWORD })).token);

    // The other account has the same password as this one had, and keeps it.
    assert.ok((await store.login({ email: BEN, password: PASSWORD })).token);
    // The recovery code is not touched by a new password.
    assert.equal(storedAccount(folder, ANA).recovery, hashCode(first.recoveryCode));

    // All of it holds after a restart.
    const restarted = open();
    assert.deepEqual(await alive(restarted, [first.token, second.token, third.token]), [false, true, false]);
    await refused(restarted.login({ email: ANA, password: PASSWORD }), 401, 'wrong_login');
    assert.ok((await restarted.login({ email: ANA, password: OTHER_PASSWORD })).token);

    // The old password does not change it a second time.
    await refused(store.changePassword(auth.id, auth.session, PASSWORD, THIRD_PASSWORD), 403, 'wrong_password');
  });
});

test('a new recovery code needs the password and takes the place of the old one', async () => {
  await withStore(async ({ store, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD });
    const id = made.user.id;

    await refused(store.newRecoveryCode(id, OTHER_PASSWORD), 403, 'wrong_password');
    assert.equal(storedAccount(folder, ANA).recovery, hashCode(made.recoveryCode), 'a wrong password leaves the code as it was');

    const fresh = await store.newRecoveryCode(id, PASSWORD);
    assert.match(fresh, CODE_SHAPE);
    assert.notEqual(fresh, made.recoveryCode);
    assert.equal(storedAccount(folder, ANA).recovery, hashCode(fresh));
    assert.ok(await store.authenticate(made.token), 'the session is not ended by it');

    // The old code is of no use any more; the new one resets the password.
    await refused(store.reset({ email: ANA, code: made.recoveryCode, password: OTHER_PASSWORD }), 401, 'wrong_code');
    assert.ok((await store.login({ email: ANA, password: PASSWORD })).token);
    const reset = await store.reset({ email: ANA, code: fresh, password: OTHER_PASSWORD });
    assert.ok(await store.authenticate(reset.token));
  });
});

test('a recovery code stands in for a forgotten password once: new password, every session ended, a new code', async () => {
  await withStore(async ({ store, open }) => {
    const made = await store.create({ email: ANA, password: PASSWORD, name: 'Ana' });
    const phone = await store.login({ email: ANA, password: PASSWORD });

    // Typed the way people type: lower case, spaces for the dashes, the address in capitals.
    const typed = `  ${made.recoveryCode.toLowerCase().replaceAll('-', ' ')} `;
    const reset = await store.reset({ email: 'ANA@EXAMPLE.COM', code: typed, password: OTHER_PASSWORD });

    assert.deepEqual(Object.keys(reset).sort(), ['recoveryCode', 'token', 'user']);
    assert.deepEqual(reset.user, made.user);
    assert.match(reset.token, TOKEN_SHAPE);
    assert.match(reset.recoveryCode, CODE_SHAPE);
    assert.notEqual(reset.recoveryCode, made.recoveryCode);

    assert.deepEqual(await alive(store, [made.token, phone.token, reset.token]), [false, false, true]);
    await refused(store.login({ email: ANA, password: PASSWORD }), 401, 'wrong_login');
    assert.ok((await store.login({ email: ANA, password: OTHER_PASSWORD })).token);

    // The code is used up, also after a restart, and with it the password is not changed again.
    await refused(store.reset({ email: ANA, code: made.recoveryCode, password: THIRD_PASSWORD }), 401, 'wrong_code');
    await refused(open().reset({ email: ANA, code: made.recoveryCode, password: THIRD_PASSWORD }), 401, 'wrong_code');
    assert.ok((await store.login({ email: ANA, password: OTHER_PASSWORD })).token);

    // The code that came back works, once, without its dashes.
    const second = await store.reset({ email: ANA, code: reset.recoveryCode.replaceAll('-', ''), password: THIRD_PASSWORD });
    assert.notEqual(second.recoveryCode, reset.recoveryCode);
    await refused(store.reset({ email: ANA, code: reset.recoveryCode, password: PASSWORD }), 401, 'wrong_code');
    assert.ok((await store.login({ email: ANA, password: THIRD_PASSWORD })).token);
  });
});

test('a wrong recovery code and an unknown address are refused in the same way, and change nothing', async () => {
  await withStore(async ({ store, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD });
    const ben = await store.create({ email: BEN, password: PASSWORD });
    const before = readFileSync(accountFile(folder, ANA), 'utf8');

    const wrong = await refused(store.reset({ email: ANA, code: 'ABCDE-FGHJK-MNPQR-23456', password: OTHER_PASSWORD }), 401, 'wrong_code');
    const unknown = await refused(store.reset({ email: NOBODY, code: made.recoveryCode, password: OTHER_PASSWORD }), 401, 'wrong_code');
    assert.deepEqual(faceOf(wrong), faceOf(unknown), 'nothing in the refusal says whether the address has an account');
    assert.equal(wrong.message, 'Email or recovery code is not right.');

    const last = made.recoveryCode.at(-1);
    const notTheCode = [
      '',
      ' - - - ',
      undefined,
      ben.recoveryCode, // the code of another account
      `${made.recoveryCode.slice(0, -1)}${last === 'A' ? 'B' : 'A'}`, // one character wrong
      made.recoveryCode.slice(0, -1), // one missing
      `${made.recoveryCode}A`, // one too many
      storedAccount(folder, ANA).recovery, // what the file holds for the code
      PASSWORD,
    ];
    for (const code of notTheCode) await refused(store.reset({ email: ANA, code, password: OTHER_PASSWORD }), 401, 'wrong_code');

    assert.equal(readFileSync(accountFile(folder, ANA), 'utf8'), before);
    assert.ok(await store.authenticate(made.token));
    assert.ok((await store.login({ email: ANA, password: PASSWORD })).token);
  });
});

test('deleting an account needs the password and removes both of its files', async () => {
  await withStore(async ({ store, open, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD });
    const ben = await store.create({ email: BEN, password: PASSWORD });
    const id = made.user.id;
    await store.joinState(id, step('es:cafe'));
    await store.joinState(ben.user.id, step('es:hotel'));
    assert.deepEqual(readdirSync(folder).sort(), [`${ben.user.id}.json`, `${ben.user.id}.state.json`, `${id}.json`, `${id}.state.json`].sort());

    await refused(store.remove(id, OTHER_PASSWORD), 403, 'wrong_password');
    assert.equal(readdirSync(folder).length, 4);
    assert.ok(await store.authenticate(made.token));

    assert.equal(await store.remove(id, PASSWORD), undefined);
    assert.deepEqual(readdirSync(folder).sort(), [`${ben.user.id}.json`, `${ben.user.id}.state.json`].sort());
    assert.equal(await store.count(), 1);
    assert.equal(await store.authenticate(made.token), null);
    await refused(store.login({ email: ANA, password: PASSWORD }), 401, 'wrong_login');
    await refused(store.reset({ email: ANA, code: made.recoveryCode, password: OTHER_PASSWORD }), 401, 'wrong_code');
    await refused(store.readState(id), 401, 'signed_out');
    await refused(store.remove(id, PASSWORD), 401, 'signed_out');

    // The other account is whole.
    assert.ok(await store.authenticate(ben.token));
    assert.deepEqual((await store.readState(ben.user.id)).state.progress, { 'es:hotel': { roleplay: true } });

    // A restart agrees, and the address is free again: the new account has the old id and nothing of the old one.
    const restarted = open();
    assert.equal(await restarted.count(), 1);
    assert.equal(await restarted.authenticate(made.token), null);
    const again = await restarted.create({ email: ANA, password: OTHER_PASSWORD });
    assert.equal(again.user.id, id);
    assert.equal((await restarted.readState(id)).state, null);
    assert.equal(await restarted.authenticate(made.token), null, 'a token of the deleted account is not a session of the new one');
    await refused(restarted.login({ email: ANA, password: PASSWORD }), 401, 'wrong_login');
  });
});

test('a call for an account that does not exist is refused as signed out', async () => {
  await withStore(async ({ store, folder }) => {
    const id = idOf(NOBODY);
    await refused(store.rename(id, 'Nobody'), 401, 'signed_out');
    await refused(store.changePassword(id, 'a'.repeat(64), PASSWORD, OTHER_PASSWORD), 401, 'signed_out');
    await refused(store.newRecoveryCode(id, PASSWORD), 401, 'signed_out');
    await refused(store.remove(id, PASSWORD), 401, 'signed_out');
    await refused(store.readState(id), 401, 'signed_out');
    const err = await refused(store.joinState(id, step('es:cafe')), 401, 'signed_out');
    assert.equal(err.message, 'You are signed out. Sign in again.');
    assert.deepEqual(readdirSync(folder), [], 'and nothing was written for it');
    assert.equal(await store.count(), 0);
  });
});

/* ---------- The learner's state ---------- */

test('the state of an account: nothing at first, then the join of what every device sent', async () => {
  await withStore(async ({ store, folder, clock }) => {
    const { user } = await store.create({ email: ANA, password: PASSWORD });

    const nothing = await store.readState(user.id);
    assert.equal(nothing.state, null);
    assert.equal(nothing.rev, 0);
    assert.equal(nothing.now, START);
    assert.equal(existsSync(stateFile(folder, ANA)), false, 'reading writes nothing');

    // A phone finished a step and saved a phrase.
    clock.t = START + MINUTE;
    const phone = { ...step('es:cafe', 'listen'), cards: { 'es:cafe:1': phrase('Un café, por favor.', START) } };
    const one = await store.joinState(user.id, phone);
    assert.equal(one.rev, 1);
    assert.equal(one.now, START + MINUTE, 'the answer names the time the state was judged by');
    assert.deepEqual(one.state.progress, { 'es:cafe': { listen: true } });
    assert.deepEqual(Object.keys(one.state.cards), ['es:cafe:1']);

    // A laptop that has never seen the phone's copy did other things.
    clock.t = START + 2 * MINUTE;
    const laptop = { progress: { 'es:cafe': { roleplay: true }, 'es:hotel': { listen: true } }, cards: { 'es:hotel:2': phrase('Tengo una reserva.', START + 30_000) } };
    const two = await store.joinState(user.id, laptop);
    assert.equal(two.rev, 2);
    assert.deepEqual(two.state.progress, { 'es:cafe': { listen: true, roleplay: true }, 'es:hotel': { listen: true } });
    assert.deepEqual(Object.keys(two.state.cards), ['es:cafe:1', 'es:hotel:2']);
    assert.equal(two.state.cards['es:cafe:1'].text, 'Un café, por favor.');

    // The phone removes its phrase, after the phrase last changed: it is gone for both.
    clock.t = START + 3 * MINUTE;
    const three = await store.joinState(user.id, { ...phone, cards: {}, gone: { 'es:cafe:1': START + 90_000 } });
    assert.equal(three.rev, 3);
    assert.deepEqual(Object.keys(three.state.cards), ['es:hotel:2']);
    assert.deepEqual(three.state.gone, { 'es:cafe:1': START + 90_000 });

    // What comes back is in the one canonical form, and it is what a later read gives.
    assert.ok(sameState(cleanState(three.state, clock.t), three.state));
    const read = await store.readState(user.id);
    assert.deepEqual(read.state, three.state);
    assert.equal(read.rev, 3);
    assert.equal(read.now, clock.t);

    const onDisk = storedState(folder, ANA);
    assert.deepEqual(Object.keys(onDisk).sort(), ['rev', 'state', 'updatedAt', 'v']);
    assert.deepEqual([onDisk.v, onDisk.rev, onDisk.updatedAt], [1, 3, START + 3 * MINUTE]);
    assert.deepEqual(onDisk.state, three.state);
  });
});

test('rev goes up by one when the stored state changes, and only then', async () => {
  await withStore(async ({ store, folder }) => {
    const { user } = await store.create({ email: ANA, password: PASSWORD });
    const first = await store.joinState(user.id, { ...step('es:cafe'), cards: { 'es:cafe:1': phrase('Hola.', START) } });
    assert.equal(first.rev, 1);
    const file = stateFile(folder, ANA);
    const written = fileId(file);

    // The same again, a part of it, nothing at all, and the state the server itself sent back.
    for (const incoming of [{ ...step('es:cafe'), cards: { 'es:cafe:1': phrase('Hola.', START) } }, step('es:cafe'), {}, first.state]) {
      const answer = await store.joinState(user.id, incoming);
      assert.equal(answer.rev, 1);
      assert.deepEqual(answer.state, first.state);
    }
    // An older copy of the phrase adds nothing either: the later one stays.
    const older = await store.joinState(user.id, { cards: { 'es:cafe:1': phrase('Hola (old).', START - 5_000) } });
    assert.equal(older.rev, 1);
    assert.equal(older.state.cards['es:cafe:1'].text, 'Hola.');
    assert.equal(fileId(file), written, 'and the file was not written again');

    // Something new: one more.
    assert.equal((await store.joinState(user.id, step('es:cafe', 'listen'))).rev, 2);
    assert.equal((await store.joinState(user.id, step('es:hotel'))).rev, 3);
    assert.equal((await store.joinState(user.id, step('es:hotel'))).rev, 3);
    assert.equal((await store.readState(user.id)).rev, 3);
    assert.equal(storedState(folder, ANA).rev, 3);

    // Starting over on one device (a higher epoch) replaces the stored state whole.
    const reset = await store.joinState(user.id, { epoch: 1 });
    assert.equal(reset.rev, 4);
    assert.deepEqual([reset.state.epoch, reset.state.progress, reset.state.cards], [1, {}, {}]);
    // A copy from before the reset has nothing to add any more.
    const stale = await store.joinState(user.id, first.state);
    assert.equal(stale.rev, 4);
    assert.deepEqual(stale.state, reset.state);
  });
});

test('whatever a browser sends as its state is put in shape, with the clock of the store', async () => {
  await withStore(async ({ store, clock }) => {
    const { user } = await store.create({ email: ANA, password: PASSWORD });
    const first = await store.joinState(user.id, step('es:cafe'));

    // Not a state at all: nothing is added and nothing breaks.
    for (const junk of [null, undefined, 'text', 42, [], [step('es:hotel')], { cards: 'no', progress: 7, gone: [], epoch: 'two', profile: null }]) {
      const answer = await store.joinState(user.id, junk);
      assert.equal(answer.rev, 1, JSON.stringify(junk));
      assert.deepEqual(answer.state, first.state);
    }

    // A phrase dated ten days ahead of this server's clock is pulled back to one day ahead; when it is due is left alone.
    const ahead = await store.joinState(user.id, { cards: { 'es:cafe:1': phrase('Hola.', clock.t + 10 * DAY) }, profile: { speaks: 'fr', learns: 'ja', level: 'B1' }, profileAt: clock.t + 400 * DAY });
    assert.equal(ahead.now, clock.t);
    assert.equal(ahead.state.cards['es:cafe:1'].at, clock.t + DAY);
    assert.equal(ahead.state.cards['es:cafe:1'].due, clock.t + 10 * DAY);
    assert.equal(ahead.state.profileAt, clock.t + DAY);
    assert.deepEqual(ahead.state.profile, { speaks: 'fr', learns: 'ja', level: 'B1' });

    // Names that could reach into every object are not kept as keys.
    const hostile = JSON.parse('{"__proto__":{"polluted":true},"progress":{"__proto__":{"done":true},"constructor":{"done":true},"es:hotel":{"__proto__":true,"roleplay":true}},"cards":{"__proto__":{"text":"x","at":5},"prototype":{"text":"y","at":5}},"gone":{"__proto__":9,"constructor":9}}');
    const answer = await store.joinState(user.id, hostile);
    assert.deepEqual(Object.keys(answer.state.progress), ['es:cafe', 'es:hotel']);
    assert.deepEqual(answer.state.progress['es:hotel'], { roleplay: true });
    assert.deepEqual(Object.keys(answer.state.cards), ['es:cafe:1']);
    assert.deepEqual(answer.state.gone, {});
    assert.equal({}.polluted, undefined);
    assert.ok(sameState(cleanState(answer.state, clock.t), answer.state));
  });
});

/* ---------- Restarts and what is on disk ---------- */

test('a second store on the same folder, which is what a restart is, sees the accounts, the sessions and the state', async () => {
  await withStore(async ({ store, open, clock }) => {
    const ana = await store.create({ email: ANA, password: PASSWORD, name: 'Ana' });
    const phone = await store.login({ email: ANA, password: PASSWORD });
    const ben = await store.create({ email: BEN, password: OTHER_PASSWORD });
    await store.joinState(ana.user.id, { ...step('es:cafe'), cards: { 'es:cafe:1': phrase('Hola.', START) } });
    const saved = await store.joinState(ana.user.id, step('es:hotel'));
    await store.flush();

    clock.t += 5 * MINUTE;
    const restarted = open();
    assert.equal(await restarted.count(), 2);
    assert.deepEqual((await restarted.authenticate(ana.token)).user, ana.user);
    assert.deepEqual(await alive(restarted, [ana.token, phone.token, ben.token]), [true, true, true]);

    const read = await restarted.readState(ana.user.id);
    assert.deepEqual(read.state, saved.state);
    assert.equal(read.rev, 2);
    assert.equal((await restarted.readState(ben.user.id)).state, null);
    assert.equal((await restarted.joinState(ana.user.id, step('es:taxi'))).rev, 3, 'the count of changes goes on from where it was');

    await refused(restarted.create({ email: ANA, password: PASSWORD }), 409, 'email_taken');
    await refused(restarted.login({ email: BEN, password: PASSWORD }), 401, 'wrong_login');
    assert.ok((await restarted.login({ email: BEN, password: OTHER_PASSWORD })).token);
    // The recovery code from before the restart still stands in for the password.
    assert.ok((await restarted.reset({ email: ANA, code: ana.recoveryCode, password: THIRD_PASSWORD })).token);
  });
});

test('files that a crash left half written are cleared away at the start, and a run leaves none behind', async () => {
  await withStore(async ({ store, open, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD });
    const id = made.user.id;
    await store.joinState(id, step('es:cafe'));

    // What a crash in the middle of a write leaves: a draft beside the file it was to replace.
    for (const name of [`${id}.json.0123456789ab.tmp`, `${id}.state.json.ba9876543210.tmp`, `${idOf(BEN)}.json.aaaaaaaaaaaa.tmp`, 'stray.tmp']) writeFileSync(path.join(folder, name), '{"v":1,"id":');
    assert.equal(readdirSync(folder).length, 6);

    const restarted = open();
    assert.equal(await restarted.count(), 1, 'a draft is not an account');
    assert.deepEqual(readdirSync(folder).sort(), [`${id}.json`, `${id}.state.json`]);
    assert.ok(await restarted.authenticate(made.token), 'the account itself is whole');
    assert.deepEqual((await restarted.readState(id)).state.progress, { 'es:cafe': { roleplay: true } });

    // Every kind of change, then: only account files and state files are in the folder.
    const session = await restarted.login({ email: ANA, password: PASSWORD });
    const auth = await restarted.authenticate(session.token);
    await restarted.rename(id, 'Ana');
    await restarted.changePassword(id, auth.session, PASSWORD, OTHER_PASSWORD);
    const code = await restarted.newRecoveryCode(id, OTHER_PASSWORD);
    const reset = await restarted.reset({ email: ANA, code, password: THIRD_PASSWORD });
    await restarted.joinState(id, step('es:hotel'));
    await restarted.logout(reset.token);
    const ben = await restarted.create({ email: BEN, password: PASSWORD });
    await restarted.joinState(ben.user.id, step('es:taxi'));
    await restarted.remove(ben.user.id, PASSWORD);
    await restarted.flush();
    assert.deepEqual(readdirSync(folder).sort(), [`${id}.json`, `${id}.state.json`]);
  });
});

test('the files hold no password, no session secret and no recovery code', async () => {
  await withStore(async ({ store, folder }) => {
    const secrets = [PASSWORD, OTHER_PASSWORD, THIRD_PASSWORD];
    const made = await store.create({ email: ANA, password: PASSWORD, name: 'Ana' });
    const session = await store.login({ email: ANA, password: PASSWORD });
    const auth = await store.authenticate(session.token);
    await store.changePassword(auth.id, auth.session, PASSWORD, OTHER_PASSWORD);
    const second = await store.newRecoveryCode(auth.id, OTHER_PASSWORD);
    const reset = await store.reset({ email: ANA, code: second, password: THIRD_PASSWORD });
    const last = await store.login({ email: ANA, password: THIRD_PASSWORD });
    await store.joinState(auth.id, step('es:cafe'));
    await store.flush();

    for (const token of [made.token, session.token, reset.token, last.token]) secrets.push(token, secretOf(token));
    for (const code of [made.recoveryCode, second, reset.recoveryCode]) secrets.push(code, code.replaceAll('-', ''));

    const names = readdirSync(folder);
    assert.deepEqual(names.sort(), [`${auth.id}.json`, `${auth.id}.state.json`]);
    const text = names.map((name) => readFileSync(path.join(folder, name), 'utf8')).join('\n');
    for (const secret of secrets) {
      assert.ok(!text.includes(secret), `found in a file: ${secret}`);
      assert.ok(!text.toLowerCase().includes(secret.toLowerCase()));
      assert.ok(!text.includes(Buffer.from(secret).toString('base64')));
      assert.ok(!text.includes(Buffer.from(secret).toString('hex')));
    }

    // What is there in their place: the scrypt record, the hash of the code, and the hash of each session's secret.
    const record = storedAccount(folder, ANA);
    assert.deepEqual(Object.keys(record).sort(), ['createdAt', 'email', 'id', 'name', 'password', 'recovery', 'sessions', 'v']);
    assert.deepEqual(Object.keys(record.password), ['algo', 'N', 'r', 'p', 'salt', 'hash']);
    assert.equal(record.recovery, hashCode(reset.recoveryCode));
    assert.deepEqual(
      record.sessions.map((held) => held.id),
      [reset.token, last.token].map((token) => sha256(secretOf(token))),
    );
    for (const held of record.sessions) assert.deepEqual(Object.keys(held).sort(), ['createdAt', 'expiresAt', 'id', 'seenAt']);

    // And what is there does not open the account: a stored session id is not a token, the stored hash of the code is not a code.
    for (const held of record.sessions) assert.equal(await store.authenticate(`${record.id}.${held.id}`), null);
    await refused(store.reset({ email: ANA, code: record.recovery, password: PASSWORD }), 401, 'wrong_code');
    await refused(store.login({ email: ANA, password: record.password.hash }), 401, 'wrong_login');
  });
});

test('the account folder and the files in it can be read by their owner only', { skip: process.platform === 'win32' && 'file modes are not kept on Windows' }, async () => {
  await withStore(async ({ store, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD });
    await store.joinState(made.user.id, step('es:cafe'));
    await store.rename(made.user.id, 'Ana');

    assert.equal(statSync(folder).mode & 0o777, 0o700);
    for (const name of readdirSync(folder)) assert.equal(statSync(path.join(folder, name)).mode & 0o777, 0o600, name);
  });
});

test('flush resolves once the changes that were queued are on disk', async () => {
  await withStore(async ({ store, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD, name: 'Ana' });

    // Not awaited: both are queued behind one another.
    const renamed = store.rename(made.user.id, 'Ana B.');
    const joined = store.joinState(made.user.id, step('es:cafe'));
    await store.flush();
    assert.equal(storedAccount(folder, ANA).name, 'Ana B.');
    assert.deepEqual(storedState(folder, ANA).state.progress, { 'es:cafe': { roleplay: true } });
    assert.equal((await renamed).name, 'Ana B.');
    assert.equal((await joined).rev, 1);

    // A change that fails does not make flush fail, and with nothing queued it resolves at once.
    const failing = store.rename(idOf(NOBODY), 'Nobody');
    await store.flush();
    await refused(failing, 401, 'signed_out');
    await store.flush();
  });
});

/* ---------- Many calls at the same moment ---------- */

test('twenty sign-ups for one address at the same moment make one account', async () => {
  await withStore(async ({ store, open, folder }) => {
    const spellings = [ANA, 'ANA@EXAMPLE.COM', ' Ana@Example.com '];
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => store.create({ email: spellings[i % 3], password: PASSWORD, name: `Ana ${i}` })));
    const made = results.filter((result) => result.status === 'fulfilled').map((result) => result.value);
    const taken = results.filter((result) => result.status === 'rejected').map((result) => result.reason);

    assert.equal(made.length, 1);
    assert.equal(taken.length, 19);
    for (const err of taken) {
      assert.ok(err instanceof HttpError);
      assert.deepEqual([err.status, err.code], [409, 'email_taken']);
    }
    assert.equal(await store.count(), 1);
    assert.deepEqual(readdirSync(folder), [`${idOf(ANA)}.json`]);

    // The one that was made is whole: the name, the token and the recovery code are all the winner's.
    const [winner] = made;
    const record = storedAccount(folder, ANA);
    assert.equal(record.name, winner.user.name);
    assert.equal(record.sessions.length, 1);
    assert.deepEqual((await store.authenticate(winner.token)).user, winner.user);
    assert.equal(record.recovery, hashCode(winner.recoveryCode));
    assert.ok((await store.login({ email: ANA, password: PASSWORD })).token);
    assert.equal(await open().count(), 1);
  });
});

test('thirty syncs for one account at the same moment: every finished step is stored', async () => {
  await withStore(async ({ store, open, folder }) => {
    const { user } = await store.create({ email: ANA, password: PASSWORD });
    const keys = Array.from({ length: 30 }, (_, i) => `es:scene-${String(i).padStart(2, '0')}`);

    const answers = await Promise.all(keys.map((key) => store.joinState(user.id, step(key))));
    assert.deepEqual(
      answers.map((answer) => answer.rev),
      keys.map((_, i) => i + 1),
      'they took turns in the order they came, and each one changed the state',
    );
    answers.forEach((answer, i) => assert.deepEqual(Object.keys(answer.state.progress), keys.slice(0, i + 1)));

    const read = await store.readState(user.id);
    assert.equal(read.rev, 30);
    assert.deepEqual(Object.keys(read.state.progress), keys);
    assert.deepEqual(Object.keys(storedState(folder, ANA).state.progress), keys);
    assert.deepEqual(Object.keys((await open().readState(user.id)).state.progress), keys);

    // The same for steps of one situation and for phrases: four devices, one step and one phrase each.
    const flags = ['listen', 'speak', 'roleplay', 'done'];
    await Promise.all(flags.map((flag, i) => store.joinState(user.id, { ...step('es:cafe', flag), cards: { [`es:cafe:${i}`]: phrase(`Frase ${i}.`, START + i) } })));
    const after = await store.readState(user.id);
    assert.deepEqual(after.state.progress['es:cafe'], { done: true, listen: true, roleplay: true, speak: true });
    assert.deepEqual(Object.keys(after.state.cards), ['es:cafe:0', 'es:cafe:1', 'es:cafe:2', 'es:cafe:3']);
    assert.equal(after.rev, 34);
  });
});

test('changes of different kinds to one account at the same moment all take effect', async () => {
  await withStore(async ({ store, open, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD, name: 'Ana' });
    const id = made.user.id;

    // Nine sign-ins, a new name and two syncs, all at once.
    const [renamed, one, two, ...sessions] = await Promise.all([
      store.rename(id, 'Ana B.'),
      store.joinState(id, step('es:cafe')),
      store.joinState(id, step('es:hotel')),
      ...Array.from({ length: 9 }, () => store.login({ email: ANA, password: PASSWORD })),
    ]);
    assert.equal(renamed.name, 'Ana B.');
    assert.deepEqual([one.rev, two.rev], [1, 2]);

    const tokens = [made.token, ...sessions.map((session) => session.token)];
    assert.equal(new Set(tokens).size, 10);
    assert.deepEqual(await alive(store, tokens), Array(10).fill(true), 'no sign-in wrote over another');

    const record = storedAccount(folder, ANA);
    assert.equal(record.name, 'Ana B.');
    assert.equal(record.sessions.length, 10);
    const restarted = open();
    assert.deepEqual(await alive(restarted, tokens), Array(10).fill(true));
    assert.deepEqual(Object.keys((await restarted.readState(id)).state.progress), ['es:cafe', 'es:hotel']);
  });
});

test('a sign-in makes a hash from weaker settings again with the ones in use', async () => {
  await withStore(async ({ store, open, folder }) => {
    const made = await store.create({ email: ANA, password: PASSWORD });
    const before = storedAccount(folder, ANA).password;
    assert.equal(before.N, CHEAP.N);

    // A wrong password renews nothing.
    const stronger = open({ scrypt: { ...CHEAP, N: 2048 } });
    await refused(stronger.login({ email: ANA, password: OTHER_PASSWORD }), 401, 'wrong_login');
    assert.deepEqual(storedAccount(folder, ANA).password, before);

    // The settings were raised and the server restarted: the next sign-in is the moment the password is at hand.
    const session = await stronger.login({ email: ANA, password: PASSWORD });
    const after = storedAccount(folder, ANA).password;
    assert.equal(after.N, 2048);
    assert.notEqual(after.salt, before.salt);
    assert.deepEqual(await alive(stronger, [made.token, session.token]), [true, true]);

    // The password is the same one, and the hash is not made a third time.
    await refused(stronger.login({ email: ANA, password: OTHER_PASSWORD }), 401, 'wrong_login');
    assert.ok((await stronger.login({ email: ANA, password: PASSWORD })).token);
    assert.deepEqual(storedAccount(folder, ANA).password, after);
    assert.ok((await open({ scrypt: { ...CHEAP, N: 2048 } }).login({ email: ANA, password: PASSWORD })).token);
  });
});

test('two sign-ins with the right password at the same moment both succeed while the stored hash is being renewed', async () => {
  await withStore(async ({ store, open, folder }) => {
    await store.create({ email: ANA, password: PASSWORD });
    const stronger = open({ scrypt: { ...CHEAP, N: 2048 } });

    const both = await Promise.allSettled([stronger.login({ email: ANA, password: PASSWORD }), stronger.login({ email: ANA, password: PASSWORD })]);
    assert.deepEqual(
      both.map((result) => (result.status === 'fulfilled' ? 'signed in' : `${result.reason.status} ${result.reason.code}`)),
      ['signed in', 'signed in'],
    );
    assert.equal(storedAccount(folder, ANA).password.N, 2048);
  });
});

test('an address without an account is still refused as a wrong sign-in after a moment in which the password queue was full', { timeout: 20_000 }, async () => {
  await withStore(async ({ store }) => {
    await store.count();

    // Hashing waits in a queue (passwords.js): two slow hashes take the two places and forty more wait behind them,
    // so that the queue is full while the address is looked up for the first time.
    const slow = { N: 2 ** 14, r: 8, p: 1, keylen: 32 };
    const filling = [hashPassword('filling the queue', slow), hashPassword('filling the queue', slow), ...Array.from({ length: 40 }, () => hashPassword('filling the queue', CHEAP))];
    const during = await refusal(store.login({ email: NOBODY, password: PASSWORD }));
    await Promise.allSettled(filling);
    assert.ok(['busy', 'wrong_login'].includes(during.code), `while the queue is full "busy" is an honest answer; the answer was ${during.status} ${during.code}`);

    // The queue is empty again, and the address is as unknown as it was.
    await refused(store.login({ email: NOBODY, password: PASSWORD }), 401, 'wrong_login');
    await refused(store.login({ email: 'somebody.else@example.com', password: PASSWORD }), 401, 'wrong_login');
  });
});

test('an address with a letter and a mark that only have one code point in lower case signs in under the spelling it was created with', async () => {
  await withStore(async ({ store }) => {
    // J followed by a combining caron: there is one code point for the small letter with it, and none for the capital.
    const typed = 'J\u030cana@example.com';
    const made = await store.create({ email: typed, password: PASSWORD });

    assert.equal(made.user.id, idOf(made.user.email), 'the id is the id of the address the account reports');
    await refused(store.create({ email: typed, password: PASSWORD }), 409, 'email_taken');
    for (const spelling of [made.user.email, typed, typed.toLowerCase(), typed.normalize('NFC')]) {
      const session = await store.login({ email: spelling, password: PASSWORD }).catch((err) => `${err.status} ${err.code}`);
      assert.equal(session?.user?.id, made.user.id, `signing in as ${JSON.stringify(spelling)} gave ${JSON.stringify(session)}`);
    }
  });
});

/* ---------- Limits and damage ---------- */

test('maxAccounts refuses new accounts when the folder holds that many', async () => {
  await withStore(
    async ({ store, open }) => {
      const ana = await store.create({ email: ANA, password: PASSWORD });
      await store.create({ email: BEN, password: PASSWORD });

      const full = await refused(store.create({ email: 'cleo@example.com', password: PASSWORD }), 503, 'accounts_full');
      assert.equal(full.message, 'New accounts cannot be created right now.');
      assert.equal(await store.count(), 2);
      // An address that has an account is told so, full or not, and everything else goes on working.
      await refused(store.create({ email: ANA, password: PASSWORD }), 409, 'email_taken');
      assert.ok((await store.login({ email: ANA, password: PASSWORD })).token);
      assert.equal((await store.joinState(ana.user.id, step('es:cafe'))).rev, 1);

      // A restart counts the files that are there.
      const restarted = open();
      assert.equal(await restarted.count(), 2);
      await refused(restarted.create({ email: 'cleo@example.com', password: PASSWORD }), 503, 'accounts_full');

      // An account that is deleted makes room for one.
      await restarted.remove(ana.user.id, PASSWORD);
      assert.ok((await restarted.create({ email: 'cleo@example.com', password: PASSWORD })).token);
      await refused(restarted.create({ email: 'dana@example.com', password: PASSWORD }), 503, 'accounts_full');
    },
    { maxAccounts: 2 },
  );
});

test('maxAccounts also holds for sign-ups that arrive at the same moment', async () => {
  await withStore(
    async ({ store, folder }) => {
      const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => store.create({ email: `learner${i}@example.com`, password: PASSWORD })));
      const outcomes = results.map((result) => (result.status === 'fulfilled' ? 'created' : `${result.reason.status} ${result.reason.code}`)).sort();
      assert.deepEqual(outcomes, ['503 accounts_full', '503 accounts_full', '503 accounts_full', '503 accounts_full', 'created', 'created']);
      assert.equal(await store.count(), 2);
      assert.equal(readdirSync(folder).length, 2);
    },
    { maxAccounts: 2 },
  );
});

test('an account file that cannot be read fails every call for that account with a 500, is left as it is, and stops no other account', async () => {
  await withStore(async ({ store, open, folder }) => {
    const ana = await store.create({ email: ANA, password: PASSWORD });
    const ben = await store.create({ email: BEN, password: PASSWORD });
    await store.joinState(ana.user.id, step('es:cafe'));
    const auth = await store.authenticate(ana.token);
    const file = accountFile(folder, ANA);
    const good = readFileSync(file, 'utf8');

    // A file that was cut off in the middle.
    const damaged = good.slice(0, 40);
    writeFileSync(file, damaged);

    // A store that starts now has to read the file. (One that already holds the account in memory does not look at it.)
    const restarted = open();
    const calls = {
      create: () => restarted.create({ email: ANA, password: PASSWORD }),
      login: () => restarted.login({ email: ANA, password: PASSWORD }),
      authenticate: () => restarted.authenticate(ana.token),
      logout: () => restarted.logout(ana.token),
      rename: () => restarted.rename(auth.id, 'Ana'),
      changePassword: () => restarted.changePassword(auth.id, auth.session, PASSWORD, OTHER_PASSWORD),
      newRecoveryCode: () => restarted.newRecoveryCode(auth.id, PASSWORD),
      reset: () => restarted.reset({ email: ANA, code: ana.recoveryCode, password: OTHER_PASSWORD }),
      remove: () => restarted.remove(auth.id, PASSWORD),
      readState: () => restarted.readState(auth.id),
      joinState: () => restarted.joinState(auth.id, step('es:hotel')),
    };
    for (const [name, call] of Object.entries(calls)) {
      const err = await refusal(call());
      assert.ok(err instanceof HttpError, name);
      assert.equal(err.status, 500, name);
      assert.equal(err.message, 'Something went wrong on the server.', `${name}: what the browser is told says nothing about files`);
      assert.ok(err.detail.includes(`${auth.id}.json`), `${name}: the log names the file`);
      assert.equal(readFileSync(file, 'utf8'), damaged, `${name} left the file as it was`);
    }
    assert.deepEqual(readdirSync(folder).sort(), [`${ben.user.id}.json`, `${auth.id}.json`, `${auth.id}.state.json`].sort(), 'nothing was deleted and nothing was added');
    assert.equal(await restarted.count(), 2);

    // The other account is not held up.
    assert.ok(await restarted.authenticate(ben.token));
    assert.ok((await restarted.login({ email: BEN, password: PASSWORD })).token);
    assert.equal((await restarted.joinState(ben.user.id, step('es:taxi'))).rev, 1);

    // Other kinds of damage: text that is JSON and is not this account.
    for (const content of ['', '{}', '[]', '"text"', '{"id":5}', JSON.stringify({ ...JSON.parse(good), id: ben.user.id }), JSON.stringify({ ...JSON.parse(good), sessions: 'none' })]) {
      writeFileSync(file, content);
      const err = await refusal(open().authenticate(ana.token));
      assert.equal(err.status, 500, JSON.stringify(content.slice(0, 20)));
      assert.equal(readFileSync(file, 'utf8'), content);
    }

    // Put right by hand, the account works again, in the store that failed before as well.
    writeFileSync(file, good);
    assert.deepEqual((await restarted.authenticate(ana.token)).user, ana.user);
    assert.deepEqual((await restarted.readState(auth.id)).state.progress, { 'es:cafe': { roleplay: true } });
  });
});

test('a state file that cannot be read does not stop a sync: what the browser has takes its place', async () => {
  await withStore(async ({ store, open, folder }) => {
    const { user, token } = await store.create({ email: ANA, password: PASSWORD });
    await store.joinState(user.id, step('es:cafe'));
    await store.joinState(user.id, step('es:hotel'));
    const file = stateFile(folder, ANA);

    for (const damaged of ['{"v":1,"rev":2,"state":{"progress"', '', 'not json at all']) {
      writeFileSync(file, damaged);
      const restarted = open();

      const read = await restarted.readState(user.id);
      assert.equal(read.state, null);
      assert.equal(read.rev, 0);
      assert.equal(readFileSync(file, 'utf8'), damaged, 'reading does not write');

      // The browser still has its copy, and sends it as it always does.
      const browser = { progress: { 'es:cafe': { roleplay: true }, 'es:hotel': { roleplay: true }, 'es:taxi': { listen: true } } };
      const joined = await restarted.joinState(user.id, browser);
      assert.deepEqual(joined.state.progress, browser.progress);
      assert.ok(joined.rev >= 1);
      assert.deepEqual(storedState(folder, ANA).state, joined.state, 'the file is whole again');
      assert.deepEqual((await restarted.readState(user.id)).state, joined.state);
      assert.ok(await restarted.authenticate(token), 'the account itself was never in doubt');
    }
  });
});
