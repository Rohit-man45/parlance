/**
 * Passwords and recovery codes.
 *
 * A password is never stored. What is stored is the output of scrypt, a
 * function that is slow and memory-hungry on purpose, together with the salt
 * and the settings it was made with, so that the settings can be raised later
 * and old hashes still be checked.
 *
 * A recovery code is 20 random characters shown once when an account is
 * created. It is the way back in when a password is forgotten, because this
 * server sends no email. With 31 possible characters in each place it has
 * about 99 bits of randomness, so a plain SHA-256 of it is enough to store:
 * nobody can guess their way through that.
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { HttpError } from './errors.js';

/**
 * N=2^15, r=8, p=3 is one of the scrypt settings in OWASP's Password Storage Cheat Sheet: 32 MiB of memory
 * for each hash. On the two-core machine this was written on, one hash takes about 0.36 seconds.
 */
export const SCRYPT = { N: 2 ** 15, r: 8, p: 3, keylen: 32 };

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;

/** The same password typed on two keyboards can be two different sequences of code points; NFKC makes them one. */
const canonical = (password) => String(password).normalize('NFKC');

const derive = (password, salt, { N, r, p, keylen }) =>
  new Promise((resolve, reject) => {
    scrypt(canonical(password), salt, keylen, { N, r, p, maxmem: 256 * N * r }, (err, key) => (err ? reject(err) : resolve(key)));
  });

/**
 * Hashing takes a thread of the pool that also reads and writes files. At
 * most two run at a time and a short queue waits; past that the server says
 * it is busy instead of letting a burst of sign-ins stall everything else.
 */
const RUNNING = 2;
const WAITING = 40;
let running = 0;
const waiting = [];

async function inTurn(work) {
  if (running >= RUNNING) {
    if (waiting.length >= WAITING) throw new HttpError(503, 'The server is busy. Try again in a moment.', 'password queue is full', 'busy');
    await new Promise((resolve) => waiting.push(resolve)); // resumes already holding a place
  } else {
    running += 1;
  }
  try {
    return await work();
  } finally {
    // The place passes straight to the next in line, so a newcomer cannot slip in between.
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

/** { algo, N, r, p, salt, hash } for a new password. */
export async function hashPassword(password, settings = SCRYPT) {
  const salt = randomBytes(16);
  const key = await inTurn(() => derive(password, salt, settings));
  return { algo: 'scrypt', N: settings.N, r: settings.r, p: settings.p, salt: salt.toString('base64'), hash: key.toString('base64') };
}

const validScrypt = (stored) =>
  Number.isSafeInteger(stored.N) &&
  stored.N >= 2 &&
  stored.N <= 2 ** 20 &&
  (stored.N & (stored.N - 1)) === 0 &&
  Number.isSafeInteger(stored.r) &&
  stored.r >= 1 &&
  stored.r <= 64 &&
  Number.isSafeInteger(stored.p) &&
  stored.p >= 1 &&
  stored.p <= 16;

/** True when `password` is the one `stored` was made from. Takes the same time whether it is or not. */
export async function verifyPassword(password, stored) {
  if (stored?.algo !== 'scrypt' || typeof stored.salt !== 'string' || typeof stored.hash !== 'string') return false;
  if (!validScrypt(stored)) return false;
  const expected = Buffer.from(stored.hash, 'base64');
  const salt = Buffer.from(stored.salt, 'base64');
  if (!expected.length || expected.length > 128 || !salt.length) return false;
  const key = await inTurn(() => derive(password, salt, { N: stored.N, r: stored.r, p: stored.p, keylen: expected.length }));
  return timingSafeEqual(key, expected);
}

/** True when a hash was made with weaker settings than the current ones and should be made again at the next sign-in. */
export const outdated = (stored, settings = SCRYPT) => stored.N !== settings.N || stored.r !== settings.r || stored.p !== settings.p;

/* ---------- Passwords that are too easy ---------- */

// The passwords people choose most often, at eight characters or more. A list like this stops the laziest guesses only.
const COMMON = new Set(
  `password password1 password12 password123 passw0rd p@ssword p@ssw0rd 12345678 123456789 1234567890 0123456789 87654321 987654321
  11111111 00000000 12341234 11223344 123123123 qwertyui qwertyuiop qwerty123 qwerty1234 1q2w3e4r 1q2w3e4r5t 1qaz2wsx zaq12wsx
  asdfghjk asdfghjkl zxcvbnm123 iloveyou iloveyou1 sunshine princess football baseball superman trustno1 welcome1 welcome123
  admin123 administrator letmein123 changeme abcd1234 abc12345 a1b2c3d4 aaaaaaaa abcdefgh qazwsxedc starwars whatever
  computer internet michelle jennifer monkey123 dragon123 master123 parlance parlance1 parlance123`
    .split(/\s+/)
    .filter(Boolean),
);

/**
 * Why a password cannot be used, or '' when it can:
 *   'short'   under PASSWORD_MIN characters
 *   'long'    over PASSWORD_MAX
 *   'common'  on the list above, the same character over and over, or the email address itself
 */
export function weakness(password, email = '') {
  const typed = canonical(password);
  const length = [...typed].length;
  if (length < PASSWORD_MIN) return 'short';
  if (length > PASSWORD_MAX) return 'long';
  const lower = typed.toLowerCase();
  const address = String(email).toLowerCase();
  if (COMMON.has(lower) || new Set(lower).size === 1) return 'common';
  if (address && (lower === address || lower === address.split('@')[0])) return 'common';
  return '';
}

/* ---------- Recovery codes ---------- */

// No 0, O, 1, I or L: the code is copied by hand.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const GROUPS = 4;
const GROUP = 5;

/** A new code as it is shown: XXXXX-XXXXX-XXXXX-XXXXX. */
export function newRecoveryCode() {
  let code = '';
  while (code.length < GROUPS * GROUP) {
    // A byte that would favour the first letters of the alphabet is thrown away, so every character is equally likely.
    const byte = randomBytes(1)[0];
    if (byte < 256 - (256 % ALPHABET.length)) code += ALPHABET[byte % ALPHABET.length];
  }
  return code.match(new RegExp(`.{${GROUP}}`, 'g')).join('-');
}

/** A code as someone typed it: without spaces or dashes, in capitals. */
export const tidyCode = (typed) =>
  String(typed ?? '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '');

/** What is stored for a code. */
export const hashCode = (typed) => createHash('sha256').update(`parlance-recovery:${tidyCode(typed)}`).digest('hex');

const HEX = /^[0-9a-f]+$/i;

/** True when two hex strings of the same length are equal, compared in constant time. */
export function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (!a.length || a.length !== b.length || a.length % 2 !== 0 || !HEX.test(a) || !HEX.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}
