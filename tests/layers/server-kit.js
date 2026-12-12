/**
 * A Parlance server for one layer: the real app (server/index.js) on a port of
 * its own, with accounts in a folder that is thrown away afterwards, a clock
 * the layer can move, and password hashing cheap enough to do thousands of
 * times. Nothing here is a stand-in for the code under test; only the cost of
 * hashing, the clock and the limits are the layer's to choose.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAccounts } from '../../server/accounts.js';
import { readConfig } from '../../server/config.js';
import { ACCOUNT_LIMITS, createApp } from '../../server/index.js';

/** scrypt with a small work factor: about a millisecond for each hash instead of a third of a second. */
export const FAST_SCRYPT = { N: 1024, r: 8, p: 1, keylen: 32 };

/** Limits that never get in the way, for layers that are about something else. */
export const NO_LIMITS = {
  attempts: { max: 1e9, windowMs: 60_000 },
  signups: { max: 1e9, windowMs: 60_000 },
  sync: { max: 1e9, windowMs: 60_000 },
  backoff: { free: 1e9 },
};

/** A clock that only moves when the layer moves it. */
export function createClock(start = Date.UTC(2026, 0, 15, 12)) {
  let at = start;
  return {
    now: () => at,
    advance(ms) {
      at += ms;
      return at;
    },
    set(time) {
      at = time;
    },
  };
}

/**
 * Starts the app. Options:
 *   env       environment variables for readConfig() ({} is demo mode)
 *   limits    'none' (default), 'real' (the shipped ACCOUNT_LIMITS), or an object like them
 *   clock     a createClock(); without one the real time is used
 *   accounts  false starts a server that has no accounts at all
 *   scrypt    password hashing settings (FAST_SCRYPT unless given)
 *   dir       an existing data folder to open again (the caller removes it)
 *   maxAccounts  how many accounts the server accepts before it says it is full
 *   app       further options for createApp (connect, cache, tutor, speak)
 *
 * Returns { url, call, accounts, dir, clock, reopen(), close() }.
 */
export async function startApp({ env = {}, limits = 'none', clock = null, accounts = true, scrypt = FAST_SCRYPT, dir = null, maxAccounts, app: appOptions = {} } = {}) {
  const ownDir = dir === null;
  const folder = dir ?? (await mkdtemp(path.join(os.tmpdir(), 'parlance-layer-')));
  const now = clock ? clock.now : Date.now;
  const chosen = limits === 'none' ? NO_LIMITS : limits === 'real' ? ACCOUNT_LIMITS : limits;
  const open = () => (accounts ? createAccounts({ dir: folder, now, scrypt, ...(maxAccounts === undefined ? {} : { maxAccounts }) }) : null);
  let store = open();
  let server = null;

  const listen = () =>
    new Promise((resolve, reject) => {
      const app = createApp(readConfig(env), { accounts: store, limits: chosen, now, ...appOptions });
      server = app.listen(0, '127.0.0.1', () => resolve());
      server.on('error', reject);
    });
  await listen();
  const url = () => `http://127.0.0.1:${server.address().port}`;

  /**
   * One request. `body` is sent as JSON unless `raw` is given (a string or a Buffer sent as it is).
   * Returns { status, json, text, headers }; `json` is null when the answer is not JSON.
   */
  async function call(method, pathname, { body, raw, token, headers = {} } = {}) {
    const sent = { ...headers };
    if (token) sent.authorization = `Bearer ${token}`;
    if (body !== undefined && !('content-type' in sent)) sent['content-type'] = 'application/json';
    const res = await fetch(url() + pathname, { method, headers: sent, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    return { status: res.status, json, text, headers: res.headers };
  }

  const stop = () =>
    new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });

  return {
    get url() {
      return url();
    },
    call,
    get accounts() {
      return store;
    },
    dir: folder,
    clock,
    /** Stops the server and starts it again on the same folder, as after a deploy: what was on disk is all it knows. */
    async reopen() {
      await store?.flush();
      await stop();
      store = open();
      await listen();
    },
    async close() {
      await store?.flush().catch(() => {});
      await stop();
      if (ownDir) await rm(folder, { recursive: true, force: true });
    },
  };
}

/** Signs up a new account and returns { email, password, token, user, recoveryCode }. */
export async function newAccount(app, rng, overrides = {}) {
  const email = overrides.email ?? `${rng.word(4, 9)}.${rng.int(1, 1e9)}@example.com`;
  const password = overrides.password ?? `pw-${rng.string(12)}`;
  const res = await app.call('POST', '/api/auth/signup', { body: { email, password, name: overrides.name ?? '' } });
  if (res.status !== 201) throw new Error(`sign-up of ${email} answered ${res.status}: ${res.text}`);
  return { email, password, ...res.json };
}
