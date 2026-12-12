/**
 * Accounts: who may sign in, and the copy of their progress.
 *
 * Kept as files in one folder, two for each account:
 *
 *   <id>.json         the email address, the name, the hashed password, the hash of the recovery code, the sessions
 *   <id>.state.json   what the learner has done, in the shape of shared/state.js
 *
 * <id> is made from the email address, so "is this address taken?" is "is
 * there such a file?", and no index has to be kept in step.
 *
 * A file is never changed in place. The new version is written beside it,
 * flushed to the disk and then renamed over it, so a crash leaves the old file
 * or the new one and never half of each. Changes to one account take turns, so
 * two requests cannot read the same version and overwrite each other.
 *
 * A session is a long random secret that the browser keeps and sends with
 * each request ("<id>.<secret>"). Only its SHA-256 is kept here, so a copy of
 * these files does not let anyone sign in. A session lasts SESSION_DAYS from
 * the last day it was used.
 *
 * This is the design of one server: one process and one disk. Two processes
 * on the same folder would overwrite each other's files, and a second server
 * would not see the first one's accounts. Past that point this module is the
 * one to replace with a database; nothing else knows how accounts are kept.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { cleanState, joinStates, sameState } from '../shared/state.js';
import { HttpError } from './errors.js';
import { SCRYPT, hashCode, hashPassword, newRecoveryCode, outdated, sameHex, verifyPassword } from './passwords.js';

const DAY = 86_400_000;
export const SESSION_DAYS = 30;
/** A sign-in on an eleventh device ends the one that was used longest ago. */
const SESSIONS_KEPT = 10;
/** How many accounts are held in memory between requests. */
const REMEMBERED = 2000;
export const NAME_MAX = 60;

const ID = /^[0-9a-f]{32}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/**
 * An email address as it is compared and stored: "  Ana@Example.COM " is "ana@example.com".
 * Normalized again after lower-casing because a few characters (like J + combining caron) only
 * compose into one code point once they are lower-case.
 */
export const tidyEmail = (email) =>
  String(email ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .normalize('NFKC');

export const idOf = (email) => sha256(`parlance-account:${tidyEmail(email)}`).slice(0, 32);

/** A name on one line, without control characters, cut by whole characters. */
export const tidyName = (name) =>
  [
    ...String(name ?? '')
      .normalize('NFKC')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ]
    .slice(0, NAME_MAX)
    .join('')
    .trim();

/** "<id>.<secret>" as its two parts, or null when it is not a token. */
function parseToken(token) {
  const parts = String(token ?? '').split('.');
  return parts.length === 2 && ID.test(parts[0]) && SECRET.test(parts[1]) ? { id: parts[0], session: sha256(parts[1]) } : null;
}

/** What the browser is told about an account. */
const publicUser = (record) => ({ id: record.id, email: record.email, name: record.name, createdAt: record.createdAt });

const isRecord = (value, id) =>
  Boolean(value) && typeof value === 'object' && value.id === id && typeof value.email === 'string' && Boolean(value.password) && Array.isArray(value.sessions);

/** The revision a state file says it is at; 0 when the number is missing or damaged. */
const revOf = (stored) => (Number.isSafeInteger(stored?.rev) && stored.rev > 0 ? stored.rev : 0);

// The same answer for an address that has no account and for a wrong password, so the form does not say which addresses exist.
const wrongLogin = () => new HttpError(401, 'Email or password is not right.', '', 'wrong_login');
const wrongCode = () => new HttpError(401, 'Email or recovery code is not right.', '', 'wrong_code');
const wrongPassword = () => new HttpError(403, 'That password is not right.', '', 'wrong_password');
const signedOut = () => new HttpError(401, 'You are signed out. Sign in again.', '', 'signed_out');

/**
 * `dir` is the data folder; accounts go into dir/accounts. `now` and `scrypt`
 * are for tests: a clock that can be moved, and cheaper password hashing.
 * `maxAccounts` stops sign-ups before the disk is full of them.
 */
export function createAccounts({ dir, now = Date.now, scrypt = SCRYPT, maxAccounts = 100_000 }) {
  const folder = path.join(dir, 'accounts');
  const accountFile = (id) => path.join(folder, `${id}.json`);
  const stateFile = (id) => path.join(folder, `${id}.state.json`);

  const remembered = new Map(); // id -> record, the least recently used first
  const turns = new Map(); // id -> the last change queued for that account
  const creating = new Map(); // id -> in-flight sign-ups holding a slot against maxAccounts
  const passwordGen = new Map(); // id -> bumped when a password is changed or reset, not on scrypt renewal
  let total = 0;
  let ready = null;
  let dummy = null;

  /** Makes the folder, counts the accounts in it and clears away files a crash left half-written. */
  const prepare = () =>
    (ready ??= (async () => {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const names = await readdir(folder);
      total = names.filter((name) => /^[0-9a-f]{32}\.json$/.test(name)).length;
      await Promise.all(names.filter((name) => name.endsWith('.tmp')).map((name) => unlink(path.join(folder, name)).catch(() => {})));
    })().catch((err) => {
      ready = null;
      throw err;
    }));

  async function writeJson(file, value) {
    const draft = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    const handle = await open(draft, 'wx', 0o600);
    try {
      await handle.writeFile(JSON.stringify(value));
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(draft, file);
  }

  async function readJson(file) {
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
    return JSON.parse(text);
  }

  function remember(record) {
    remembered.delete(record.id);
    remembered.set(record.id, record);
    while (remembered.size > REMEMBERED) remembered.delete(remembered.keys().next().value);
  }

  /** The account with this id, or null. The object belongs to this module: callers get copies or public parts of it. */
  async function read(id) {
    const held = remembered.get(id);
    if (held) {
      remember(held);
      return held;
    }
    await prepare();
    let record;
    try {
      record = await readJson(accountFile(id));
    } catch (err) {
      throw new HttpError(500, 'Something went wrong on the server.', `account file ${id}.json cannot be read: ${err.message}`);
    }
    if (record === null) return null;
    if (!isRecord(record, id)) throw new HttpError(500, 'Something went wrong on the server.', `account file ${id}.json is not an account`);
    remember(record);
    return record;
  }

  /** Runs `work` after everything already queued for this account, whether that succeeded or not. */
  function inTurn(id, work) {
    const mine = (turns.get(id) ?? Promise.resolve()).then(work, work);
    const settled = mine.then(
      () => {},
      () => {},
    );
    turns.set(id, settled);
    settled.then(() => {
      if (turns.get(id) === settled) turns.delete(id);
    });
    return mine;
  }

  /**
   * Changes one account. `edit` gets a copy and may change it or throw; the copy
   * replaces the account only once it is safely on disk. Returns what `edit` returned.
   */
  const change = (id, edit) =>
    inTurn(id, async () => {
      const current = await read(id);
      if (!current) throw signedOut();
      const next = structuredClone(current);
      const result = await edit(next);
      next.sessions = next.sessions.filter((session) => session.expiresAt > now());
      await writeJson(accountFile(id), next);
      remember(next);
      return result;
    });

  /** Adds a session to a record and returns the token the browser keeps. */
  function openSession(record) {
    const secret = randomBytes(32).toString('base64url');
    const session = { id: sha256(secret), createdAt: now(), seenAt: now(), expiresAt: now() + SESSION_DAYS * DAY };
    // Over the limit, the sessions that were used longest ago are the ones that end.
    const kept = record.sessions.filter((old) => old.expiresAt > now()).sort((a, b) => a.seenAt - b.seenAt);
    record.sessions = [...kept, session].slice(-SESSIONS_KEPT);
    return `${record.id}.${secret}`;
  }

  /** Checks whether the account still has the same password (a scrypt renewal during a concurrent sign-in does not change it). */
  const stillHas = (id, record, checked, gen) =>
    (record.password.hash === checked.hash && record.password.salt === checked.salt) ||
    ((passwordGen.get(id) ?? 0) === gen && outdated(checked, scrypt) && !outdated(record.password, scrypt));

  const bumpPasswordGen = (id) => passwordGen.set(id, (passwordGen.get(id) ?? 0) + 1);

  /** Throws unless `password` is the account's password. Returns { hash, gen } for the stored hash that was checked. */
  async function confirm(id, password) {
    const record = await read(id);
    if (!record) throw signedOut();
    const gen = passwordGen.get(id) ?? 0;
    if (!(await verifyPassword(password, record.password))) throw wrongPassword();
    return { checked: record.password, gen };
  }

  return {
    /** A new account, signed in: { user, token, recoveryCode }. The recovery code is shown once and never again. */
    async create({ email, password, name = '' }) {
      await prepare();
      const address = tidyEmail(email);
      const id = idOf(address);
      const taken = () => new HttpError(409, 'There is already an account with this email.', '', 'email_taken');
      if (await read(id)) throw taken();
      if (!creating.has(id) && total + creating.size >= maxAccounts) {
        throw new HttpError(503, 'New accounts cannot be created right now.', 'maxAccounts reached', 'accounts_full');
      }
      creating.set(id, (creating.get(id) ?? 0) + 1);
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        const left = (creating.get(id) ?? 0) - 1;
        if (left > 0) creating.set(id, left);
        else creating.delete(id);
      };
      try {
        const stored = await hashPassword(password, scrypt);
        const code = newRecoveryCode();
        return await inTurn(id, async () => {
          if (await read(id)) throw taken(); // someone else took the address while the password was being hashed
          const record = { v: 1, id, email: address, name: tidyName(name), createdAt: now(), password: stored, recovery: hashCode(code), sessions: [] };
          const token = openSession(record);
          await writeJson(accountFile(id), record);
          remember(record);
          creating.delete(id);
          released = true;
          total += 1;
          return { user: publicUser(record), token, recoveryCode: code };
        });
      } finally {
        release();
      }
    },

    /** { user, token } for the right email and password; the same refusal for a wrong password and for an unknown address. */
    async login({ email, password }) {
      const id = idOf(email);
      const record = await read(id);
      if (!record) {
        // Spend the time a real check would take, so the answer does not come back faster for an address that has no account.
        dummy ??= hashPassword('no account has this password', scrypt).catch((err) => {
          dummy = null;
          throw err;
        });
        await verifyPassword(password, await dummy);
        throw wrongLogin();
      }
      const checked = record.password;
      const gen = passwordGen.get(id) ?? 0;
      if (!(await verifyPassword(password, checked))) throw wrongLogin();
      // A hash made with older settings is made again now, while the password is at hand.
      const renewed = outdated(checked, scrypt) ? await hashPassword(password, scrypt) : null;
      return change(id, (next) => {
        if (!stillHas(id, next, checked, gen)) throw wrongLogin();
        if (renewed && outdated(next.password, scrypt)) next.password = renewed;
        return { token: openSession(next), user: publicUser(next) };
      }).catch((err) => {
        throw err.code === 'signed_out' ? wrongLogin() : err; // the account was deleted in the meantime
      });
    },

    /** Who a token belongs to: { user, id, session }, or null when it is unknown, ended or expired. */
    async authenticate(token) {
      const parsed = parseToken(token);
      if (!parsed) return null;
      const record = await read(parsed.id);
      const session = record?.sessions.find((held) => sameHex(held.id, parsed.session));
      if (!session || session.expiresAt <= now()) return null;
      if (now() - session.seenAt >= DAY) {
        // Used again on a later day: the session lasts SESSION_DAYS from today. Written at most once a day.
        await change(parsed.id, (next) => {
          const mine = next.sessions.find((held) => held.id === session.id);
          if (mine) Object.assign(mine, { seenAt: now(), expiresAt: now() + SESSION_DAYS * DAY });
        }).catch(() => {});
      }
      return { user: publicUser(record), id: parsed.id, session: parsed.session };
    },

    /** Ends the session of this token. Nothing happens (and nothing is written) when there is no such session. */
    async logout(token) {
      const parsed = parseToken(token);
      if (!parsed) return;
      const found = await read(parsed.id);
      if (!found || !found.sessions.some((held) => sameHex(held.id, parsed.session))) return;
      await inTurn(parsed.id, async () => {
        const current = await read(parsed.id);
        if (!current || !current.sessions.some((held) => sameHex(held.id, parsed.session))) return;
        const next = structuredClone(current);
        next.sessions = next.sessions.filter((held) => !sameHex(held.id, parsed.session) && held.expiresAt > now());
        await writeJson(accountFile(parsed.id), next);
        remember(next);
      }).catch(() => {});
    },

    rename: (id, name) =>
      change(id, (next) => {
        next.name = tidyName(name);
        return publicUser(next);
      }),

    /** A new password. Every other session ends: whoever knew the old password is signed out. */
    async changePassword(id, session, current, password) {
      const { checked, gen } = await confirm(id, current);
      const stored = await hashPassword(password, scrypt);
      await change(id, (next) => {
        if (!stillHas(id, next, checked, gen)) throw wrongPassword();
        next.password = stored;
        next.sessions = next.sessions.filter((held) => held.id === session);
        bumpPasswordGen(id);
      });
    },

    /** A new recovery code, shown once. The old one stops working. */
    async newRecoveryCode(id, password) {
      const { checked, gen } = await confirm(id, password);
      const code = newRecoveryCode();
      await change(id, (next) => {
        if (!stillHas(id, next, checked, gen)) throw wrongPassword();
        next.recovery = hashCode(code);
      });
      return code;
    },

    /**
     * A forgotten password: the recovery code stands in for it once. Sets the new password, ends every
     * session, and returns { user, token, recoveryCode } with a new code, because the old one is used up.
     */
    async reset({ email, code, password }) {
      const id = idOf(email);
      const record = await read(id);
      const typed = hashCode(code);
      // Compared even when there is no account, against a hash nothing matches.
      if (!sameHex(record?.recovery ?? sha256('no account'), typed) || !record) throw wrongCode();
      const stored = await hashPassword(password, scrypt);
      const fresh = newRecoveryCode();
      return change(id, (next) => {
        if (!sameHex(next.recovery, typed)) throw wrongCode(); // used by another request in the meantime
        next.password = stored;
        next.recovery = hashCode(fresh);
        next.sessions = [];
        bumpPasswordGen(id);
        return { token: openSession(next), user: publicUser(next), recoveryCode: fresh };
      }).catch((err) => {
        throw err.code === 'signed_out' ? wrongCode() : err;
      });
    },

    /** Deletes the account and everything kept for it. */
    async remove(id, password) {
      const { checked, gen } = await confirm(id, password);
      await inTurn(id, async () => {
        const current = await read(id);
        if (!current) return;
        if (!stillHas(id, current, checked, gen)) throw wrongPassword();
        await unlink(stateFile(id)).catch((err) => {
          if (err.code !== 'ENOENT') throw err;
        });
        await unlink(accountFile(id));
        remembered.delete(id);
        passwordGen.delete(id);
        total -= 1;
      });
    },

    /**
     * The learner's state as the account has it: { state, rev, now }. `state` is null until something
     * was saved. `now` is the time this server judged the state by, which the browser cleans its own
     * copy by (shared/state.js).
     */
    readState: (id) =>
      inTurn(id, async () => {
        if (!(await read(id))) throw signedOut();
        const at = now();
        const stored = await readJson(stateFile(id)).catch(() => null);
        return stored ? { state: cleanState(stored.state, at), rev: revOf(stored), now: at } : { state: null, rev: 0, now: at };
      }),

    /**
     * Joins what a browser sends with what the account has (shared/state.js) and keeps the result:
     * { state, rev, now }. Nothing a device did is lost, so no write is ever refused as out of date.
     * `rev` goes up by one each time the stored state changes. The clock is read once, so everything
     * in the answer was judged by the one time the answer names.
     */
    joinState: (id, incoming) =>
      inTurn(id, async () => {
        if (!(await read(id))) throw signedOut();
        const at = now();
        const stored = await readJson(stateFile(id)).catch(() => null); // a file that cannot be read is replaced by what the browser has
        const mine = cleanState(incoming, at);
        if (!stored) {
          await writeJson(stateFile(id), { v: 1, rev: 1, updatedAt: at, state: mine });
          return { state: mine, rev: 1, now: at };
        }
        const before = cleanState(stored.state, at);
        // Cleaned once more after the join: two copies under the limits can be over them together.
        const next = cleanState(joinStates(before, mine), at);
        if (sameState(next, before)) return { state: before, rev: revOf(stored), now: at };
        const rev = revOf(stored) + 1;
        await writeJson(stateFile(id), { v: 1, rev, updatedAt: at, state: next });
        return { state: next, rev, now: at };
      }),

    /** How many accounts there are. */
    count: async () => {
      await prepare();
      return total;
    },

    /** Resolves once every change that was queued has reached the disk. */
    flush: () => Promise.all([...turns.values()]),
  };
}
