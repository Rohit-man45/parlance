/**
 * Tests for server/passwords.js: hashing and checking passwords, deciding
 * that a password is too easy, and recovery codes.
 *
 * The hashing here is as cheap as scrypt allows, so the file runs in well
 * under a second; one test makes a single hash with the real settings to show
 * that they work.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError } from '../server/errors.js';
import { PASSWORD_MAX, PASSWORD_MIN, SCRYPT, hashCode, hashPassword, newRecoveryCode, outdated, sameHex, tidyCode, verifyPassword, weakness } from '../server/passwords.js';

/* ---------- Helpers ---------- */

const CHEAP = { N: 1024, r: 8, p: 1, keylen: 32 };
const PASSWORD = 'correct horse 41 staple';

/** The same text as a keyboard set to full width types it: other code points, and NFKC makes them the plain ones again. */
const fullwidth = (text) => [...text].map((ch) => (ch === ' ' ? '\u3000' : String.fromCodePoint(ch.codePointAt(0) + 0xfee0))).join('');

/** The characters a recovery code is made of: digits and capitals without 0, O, 1, I and L. */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_SHAPE = /^[2-9A-HJKMNP-Z]{5}(?:-[2-9A-HJKMNP-Z]{5}){3}$/;

/* ---------- Hashing and checking ---------- */

test('a password is stored as a scrypt hash with its salt and its settings, and is found again', async () => {
  const stored = await hashPassword(PASSWORD, CHEAP);

  assert.deepEqual(Object.keys(stored), ['algo', 'N', 'r', 'p', 'salt', 'hash']);
  assert.deepEqual([stored.algo, stored.N, stored.r, stored.p], ['scrypt', 1024, 8, 1]);
  assert.equal(Buffer.from(stored.salt, 'base64').length, 16);
  assert.equal(Buffer.from(stored.hash, 'base64').length, 32);

  // Nothing in the record is the password, as it is or encoded.
  const text = JSON.stringify(stored);
  for (const form of [PASSWORD, Buffer.from(PASSWORD).toString('base64'), Buffer.from(PASSWORD).toString('hex')]) assert.ok(!text.includes(form));

  assert.equal(await verifyPassword(PASSWORD, stored), true);
  // The record is what an account file holds, so it must come back from JSON unchanged.
  assert.equal(await verifyPassword(PASSWORD, JSON.parse(text)), true);
});

test('the same password hashed twice has two salts and two hashes, and both are found', async () => {
  const [one, two] = await Promise.all([hashPassword(PASSWORD, CHEAP), hashPassword(PASSWORD, CHEAP)]);
  assert.notEqual(one.salt, two.salt);
  assert.notEqual(one.hash, two.hash);
  assert.equal(await verifyPassword(PASSWORD, one), true);
  assert.equal(await verifyPassword(PASSWORD, two), true);
});

test('a wrong password is not verified', async () => {
  const stored = await hashPassword(PASSWORD, CHEAP);
  const wrong = ['', ' ', 'x', PASSWORD.slice(0, -1), `${PASSWORD} `, ` ${PASSWORD}`, PASSWORD.toUpperCase(), PASSWORD.replace('41', '42'), PASSWORD.replace('a', '\u0430')];
  for (const guess of wrong) assert.equal(await verifyPassword(guess, stored), false, JSON.stringify(guess));

  // A hash is only good with its own salt.
  const other = await hashPassword(PASSWORD, CHEAP);
  assert.equal(await verifyPassword(PASSWORD, { ...stored, salt: other.salt }), false);
  assert.equal(await verifyPassword(PASSWORD, { ...stored, hash: other.hash }), false);
});

test('the same password typed on another keyboard is the same password (NFKC)', async () => {
  const stored = await hashPassword(PASSWORD, CHEAP);
  assert.notEqual(fullwidth(PASSWORD), PASSWORD);
  assert.equal(await verifyPassword(fullwidth(PASSWORD), stored), true, 'the full-width form verifies against the plain one');
  assert.equal(await verifyPassword(PASSWORD, await hashPassword(fullwidth(PASSWORD), CHEAP)), true, 'and the other way round');

  // An accented letter as one code point, or as the letter followed by its accent.
  const composed = 'caf\u00e9 Zo\u00eb 1234';
  const decomposed = composed.normalize('NFD');
  assert.notEqual(composed, decomposed);
  assert.equal(await verifyPassword(decomposed, await hashPassword(composed, CHEAP)), true);
  assert.equal(await verifyPassword(composed, await hashPassword(decomposed, CHEAP)), true);

  // A ligature and the two letters it stands for.
  assert.equal(await verifyPassword('of\ufb01ce-supplies', await hashPassword('office-supplies', CHEAP)), true);

  // What NFKC does not join stays apart: other letter case, and letters from another alphabet that only look the same.
  assert.equal(await verifyPassword('CAF\u00c9 ZO\u00cb 1234', await hashPassword(composed, CHEAP)), false);
  assert.equal(await verifyPassword('p\u0430ssword-41-staple', await hashPassword('password-41-staple', CHEAP)), false);
});

test('a stored record that is not a record verifies nothing and does not throw', async () => {
  const stored = await hashPassword(PASSWORD, CHEAP);
  const notRecords = [
    null,
    undefined,
    '',
    'scrypt',
    0,
    42,
    true,
    [],
    {},
    { algo: 'scrypt' },
    { ...stored, algo: 'bcrypt' },
    { ...stored, algo: undefined },
    { ...stored, salt: undefined },
    { ...stored, salt: 5 },
    { ...stored, salt: null },
    { ...stored, hash: undefined },
    { ...stored, hash: {} },
    { ...stored, hash: '' },
    { ...stored, hash: '***' },
    { ...stored, salt: '' },
    { ...stored, salt: '***' },
    [stored],
    JSON.stringify(stored),
  ];
  for (const record of notRecords) assert.equal(await verifyPassword(PASSWORD, record), false, JSON.stringify(record));
  assert.equal(await verifyPassword(PASSWORD, stored), true);
});

test('a stored record whose settings are damaged verifies nothing and does not throw', async () => {
  const stored = await hashPassword(PASSWORD, CHEAP);
  const damaged = {
    'N is missing': { algo: stored.algo, r: stored.r, p: stored.p, salt: stored.salt, hash: stored.hash },
    'N is text': { ...stored, N: '1024' },
    'N is not a power of two': { ...stored, N: 1000 },
    'N is negative': { ...stored, N: -1024 },
    'N is a fraction': { ...stored, N: 1024.5 },
    'r is text': { ...stored, r: 'eight' },
    'p is null': { ...stored, p: null },
    'none of the three is there': { algo: stored.algo, salt: stored.salt, hash: stored.hash },
  };
  const results = {};
  for (const [what, record] of Object.entries(damaged)) {
    results[what] = await verifyPassword(PASSWORD, record).catch((err) => `threw ${err.name}: ${err.message}`);
  }
  // Whatever happened above, the places in the queue came back: a good record is still checked.
  assert.equal(await verifyPassword(PASSWORD, stored), true);
  assert.deepEqual(results, Object.fromEntries(Object.keys(damaged).map((what) => [what, false])));
});

test('outdated says when a hash was made with weaker settings than the ones in use', async () => {
  const stored = await hashPassword(PASSWORD, CHEAP);
  assert.equal(outdated(stored, CHEAP), false);
  assert.equal(outdated(stored, { ...CHEAP, N: 2048 }), true);
  assert.equal(outdated(stored, { ...CHEAP, r: 16 }), true);
  assert.equal(outdated(stored, { ...CHEAP, p: 2 }), true);

  // With no settings named it compares with the real ones, which the cheap hash is far below.
  assert.equal(outdated(stored), true);
  assert.equal(outdated({ N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }), false);
  assert.equal(outdated({ N: SCRYPT.N / 2, r: SCRYPT.r, p: SCRYPT.p }), true);
});

test('the settings used outside the tests work, and are no weaker than the ones this was written with', async () => {
  // N=2^15, r=8, p=3: 32 MiB of memory for each hash (see passwords.js).
  assert.ok(Number.isInteger(Math.log2(SCRYPT.N)), 'N is a power of two');
  assert.ok(128 * SCRYPT.N * SCRYPT.r >= 32 * 1024 * 1024, 'at least 32 MiB');
  assert.ok(SCRYPT.N * SCRYPT.r * SCRYPT.p >= 2 ** 15 * 8 * 3, 'at least the work of N=2^15, r=8, p=3');
  assert.ok(SCRYPT.keylen >= 32);

  const stored = await hashPassword(PASSWORD);
  assert.deepEqual([stored.N, stored.r, stored.p], [SCRYPT.N, SCRYPT.r, SCRYPT.p]);
  assert.equal(Buffer.from(stored.hash, 'base64').length, SCRYPT.keylen);
  assert.equal(outdated(stored), false);
});

/* ---------- Passwords that are too easy ---------- */

test('weakness lets a good password through, with or without an email address beside it', () => {
  assert.equal(weakness(PASSWORD), '');
  assert.equal(weakness(PASSWORD, ''), '');
  assert.equal(weakness(PASSWORD, 'ana@example.com'), '');
  assert.equal(weakness('Tr0ub4dor&3', 'ana@example.com'), '');
  // Spaces count as characters and are not cut off.
  assert.equal(weakness('  a b c  '), '');
});

test('weakness counts the length in characters, not in UTF-16 units', () => {
  assert.equal(PASSWORD_MIN, 8);
  assert.equal(PASSWORD_MAX, 200);

  assert.equal(weakness('kiwi-42'), 'short');
  assert.equal(weakness('kiwi-42!'), '');
  assert.equal(weakness(''), 'short');

  // Seven emoji are fourteen UTF-16 units and still seven characters; eight are enough.
  const emoji = ['\u{1F600}', '\u{1F601}', '\u{1F602}', '\u{1F603}', '\u{1F604}', '\u{1F605}', '\u{1F606}', '\u{1F607}'];
  assert.equal(emoji.slice(0, 7).join('').length, 14);
  assert.equal(weakness(emoji.slice(0, 7).join('')), 'short');
  assert.equal(weakness(emoji.join('')), '');

  const longest = 'xy'.repeat(PASSWORD_MAX / 2);
  assert.equal(longest.length, PASSWORD_MAX);
  assert.equal(weakness(longest), '');
  assert.equal(weakness(`${longest}z`), 'long');
  assert.equal(weakness('xy'.repeat(5_000)), 'long');

  // Two hundred characters that take four hundred UTF-16 units are not too long; one more is.
  const astral = '\u{1D4B3}\u{1D4B4}'.repeat(PASSWORD_MAX / 2);
  assert.equal(astral.length, 2 * PASSWORD_MAX);
  assert.equal(weakness(astral), '');
  assert.equal(weakness(`${astral}\u{1D4B3}`), 'long');

  // The length is that of the form that is hashed: four ligatures are eight letters.
  assert.equal(weakness('\ufb01\ufb02\ufb01\ufb02'), '');
});

test('weakness refuses the email address and the part of it before the @', () => {
  assert.equal(weakness('ana.banana@example.com', 'ana.banana@example.com'), 'common');
  assert.equal(weakness('ana.banana', 'ana.banana@example.com'), 'common');

  // In other letter case, on either side, and typed at full width.
  assert.equal(weakness('Ana.Banana@Example.COM', 'ana.banana@example.com'), 'common');
  assert.equal(weakness('ana.banana@example.com', 'Ana.Banana@Example.COM'), 'common');
  assert.equal(weakness('ANA.BANANA', 'ana.banana@example.com'), 'common');
  assert.equal(weakness(fullwidth('ana.banana@example.com'), 'ana.banana@example.com'), 'common');

  // Someone else's address is a password like any other, and a short local part is refused for being short.
  assert.equal(weakness('ana.banana@example.com', 'ben@example.com'), '');
  assert.equal(weakness('ana.banana', 'ben@example.com'), '');
  assert.equal(weakness('ana', 'ana@example.com'), 'short');
  // With no address there is nothing to compare with.
  assert.equal(weakness('ana.banana@example.com'), '');
});

test('weakness refuses one character repeated and the passwords people choose most often, in any letter case', () => {
  for (const repeated of ['zzzzzzzz', 'ZZZZZZZZ', 'ZzZzZzZz', '7777777777', '        ', '\u{1F600}'.repeat(8), 'z'.repeat(PASSWORD_MAX)]) {
    assert.equal(weakness(repeated), 'common', JSON.stringify(repeated));
  }
  assert.equal(weakness('zzzzzzzy'), '', 'two different characters are not one repeated');

  for (const common of ['password', 'PASSWORD', 'Password1', 'PassWord123', 'p@ssw0rd', 'P@SSW0RD', '12345678', '1234567890', 'qwertyuiop', 'QwErTyUiOp', 'iloveyou', 'ILoveYou', 'Parlance123', 'PARLANCE', 'letmein123', 'Trustno1']) {
    assert.equal(weakness(common), 'common', common);
  }
  assert.equal(weakness(fullwidth('password123')), 'common', 'typed at full width it is the same password');

  // The length is judged first.
  assert.equal(weakness('zzzzzzz'), 'short');
  assert.equal(weakness('monkey'), 'short');
  assert.equal(weakness('z'.repeat(PASSWORD_MAX + 1)), 'long');
});

/* ---------- Recovery codes ---------- */

test('a recovery code is four groups of five characters from an alphabet without 0, O, 1, I and L', () => {
  assert.equal(CODE_ALPHABET.length, 31);
  for (const confusing of '0O1IL') assert.ok(!CODE_ALPHABET.includes(confusing));

  const code = newRecoveryCode();
  assert.match(code, CODE_SHAPE);
  assert.equal(code.length, 23);
  assert.equal(tidyCode(code).length, 20);
});

test('two thousand recovery codes are all different, all well formed, and use every character of the alphabet', () => {
  const codes = Array.from({ length: 2_000 }, () => newRecoveryCode());
  assert.equal(new Set(codes).size, 2_000);
  for (const code of codes) assert.match(code, CODE_SHAPE);

  const used = new Set(codes.join('').replaceAll('-', ''));
  assert.deepEqual([...used].sort().join(''), CODE_ALPHABET);

  // Every place in a code takes every character: no place is fixed or drawn from a part of the alphabet.
  for (const place of [0, 4, 6, 10, 12, 16, 18, 22]) assert.equal(new Set(codes.map((code) => code[place])).size, 31, `place ${place}`);
});

test('a code is read the way people type it: lower case, with spaces, with or without the dashes', () => {
  const code = 'ABCDE-FGHJK-MNPQR-23456';
  assert.equal(tidyCode(code), 'ABCDEFGHJKMNPQR23456');

  const typed = ['abcde-fghjk-mnpqr-23456', 'ABCDEFGHJKMNPQR23456', 'abcdefghjkmnpqr23456', '  ABCDE FGHJK MNPQR 23456  ', 'abcde fghjk\tmnpqr\n23456', 'AbCdE--FgHjK__MnPqR..23456', 'a b c d e f g h j k m n p q r 2 3 4 5 6'];
  for (const form of typed) {
    assert.equal(tidyCode(form), 'ABCDEFGHJKMNPQR23456', JSON.stringify(form));
    assert.equal(hashCode(form), hashCode(code), JSON.stringify(form));
  }

  // Nothing typed is no code at all.
  for (const nothing of ['', '   ', '-----', null, undefined]) assert.equal(tidyCode(nothing), '');
});

test('what is stored for a code is a SHA-256 that does not contain the code and differs for every code', () => {
  const [one, two] = [newRecoveryCode(), newRecoveryCode()];
  const stored = hashCode(one);
  assert.match(stored, /^[0-9a-f]{64}$/);
  assert.equal(hashCode(one), stored, 'the same code gives the same hash every time');
  assert.notEqual(hashCode(two), stored);
  assert.ok(!stored.toUpperCase().includes(tidyCode(one)));

  // One wrong character, one missing and one too many are other codes.
  const last = one.at(-1);
  assert.notEqual(hashCode(`${one.slice(0, -1)}${last === 'A' ? 'B' : 'A'}`), stored);
  assert.notEqual(hashCode(one.slice(0, -1)), stored);
  assert.notEqual(hashCode(`${one}A`), stored);
  assert.notEqual(hashCode(''), stored);
});

test('sameHex is true for two equal hex strings and false for unequal ones, other lengths and nothing', () => {
  const one = hashCode('ABCDE-FGHJK-MNPQR-23456');
  const two = hashCode('ABCDE-FGHJK-MNPQR-23457');

  assert.equal(sameHex(one, one), true);
  assert.equal(sameHex(one, String(one)), true);
  assert.equal(sameHex('00ff', '00ff'), true);

  assert.equal(sameHex(one, two), false);
  assert.equal(sameHex('00ff', '00fe'), false);
  assert.equal(sameHex('00ff', 'ff00'), false);

  // Different lengths, in either order: a prefix is not the whole.
  assert.equal(sameHex(one, one.slice(0, 32)), false);
  assert.equal(sameHex(one.slice(0, 32), one), false);
  assert.equal(sameHex(one, `${one}00`), false);
  assert.equal(sameHex('00', '0000'), false);

  // Nothing is equal to nothing else, and not to itself.
  assert.equal(sameHex('', ''), false);
  assert.equal(sameHex(one, ''), false);
  assert.equal(sameHex('', one), false);
  assert.equal(sameHex(undefined, undefined), false);
  assert.equal(sameHex(null, null), false);
  assert.equal(sameHex(one, undefined), false);
  assert.equal(sameHex('not hex', 'not hex'), false);
});

test('sameHex is false when one of the two is not well-formed hex, whatever it begins with', () => {
  // A string of odd length and one with other characters after the hex are not the string they begin with.
  assert.equal(sameHex('abc', 'ab'), false, 'three characters and two');
  assert.equal(sameHex('ab', 'abc'), false);
  assert.equal(sameHex('ab', 'abzz'), false, 'two characters and four');
  assert.equal(sameHex('abzz', 'ab'), false);
  const digest = hashCode('ABCDE-FGHJK-MNPQR-23456');
  assert.equal(sameHex(digest, `${digest}!`), false);
  assert.equal(sameHex(digest, `${digest} and more`), false);
});

/* ---------- The queue ---------- */

test('sixty hashes started at once are each made or refused as busy, and afterwards every place in the queue is free again', async () => {
  const burst = await Promise.allSettled(Array.from({ length: 60 }, () => hashPassword(PASSWORD, CHEAP)));
  const made = burst.filter((result) => result.status === 'fulfilled').map((result) => result.value);
  const refused = burst.filter((result) => result.status === 'rejected').map((result) => result.reason);

  for (const err of refused) {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 503);
    assert.equal(err.code, 'busy');
    assert.equal(err.message, 'The server is busy. Try again in a moment.');
  }
  assert.ok(made.length >= 2, 'the ones that found a place were made');
  assert.ok(refused.length >= 1, 'sixty at once are more than the queue holds');
  assert.equal(made.length + refused.length, 60);
  for (const stored of made) assert.equal(stored.algo, 'scrypt');
  assert.equal(new Set(made.map((stored) => stored.salt)).size, made.length);

  // Checking a password waits in the same queue. As many as found a place the first time find one again.
  const checks = await Promise.allSettled(made.map((stored) => verifyPassword(PASSWORD, stored)));
  assert.deepEqual(
    checks.map((result) => (result.status === 'fulfilled' ? result.value : result.reason.code)),
    made.map(() => true),
  );

  // And a third time, with some of them wrong: a check that fails takes no place with it.
  const mixed = await Promise.allSettled(made.map((stored, i) => verifyPassword(i % 2 ? PASSWORD : 'not the password', stored)));
  assert.deepEqual(
    mixed.map((result) => (result.status === 'fulfilled' ? result.value : result.reason.code)),
    made.map((_, i) => Boolean(i % 2)),
  );
});

test('a hash that cannot be made gives its place in the queue back', { timeout: 10_000 }, async () => {
  // Settings scrypt refuses: N must be a power of two. More of them than there are places.
  const impossible = { ...CHEAP, N: 1000 };
  for (let i = 0; i < 6; i += 1) await assert.rejects(hashPassword(PASSWORD, impossible));
  const together = await Promise.allSettled(Array.from({ length: 6 }, () => hashPassword(PASSWORD, impossible)));
  assert.ok(together.every((result) => result.status === 'rejected'));

  const stored = await hashPassword(PASSWORD, CHEAP);
  assert.equal(await verifyPassword(PASSWORD, stored), true);
});
