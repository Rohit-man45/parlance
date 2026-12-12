/**
 * Who is signed in on this browser, and keeping what they do in step with
 * their account.
 *
 * The session is a token and the user it belongs to, kept in localStorage
 * beside the learner's state (and in memory only where storage is blocked).
 * Nothing here ever sees a password again once it has been sent.
 *
 * Keeping in step works like this (the join itself is shared/state.js):
 *
 *   - Signing in: the account's copy is fetched and joined with what is on
 *     this device, so progress made before signing in is not lost. A copy that
 *     belongs to another account is not joined: it is cleared first.
 *   - After that, every change is sent a moment later: only what the account
 *     does not have yet. The server joins it with its copy and answers with
 *     the result, which is joined in here.
 *   - Coming back to the page, coming back online, and every few minutes, the
 *     account's copy is fetched again, which is how a change made on another
 *     device arrives.
 *   - Signing out clears progress and phrases from this device; they stay in
 *     the account. A session the server no longer accepts ends quietly, and
 *     what is on the device stays until someone signs in.
 *
 * Times are judged by the server's clock alone. Each answer names the time it
 * was made, and this device's copy is cleaned by that time before the two are
 * compared, so a device whose own clock is wrong still arrives at the same
 * state as the server, and stops sending.
 *
 * useAccount(select) reads: { status: 'out' | 'in', user, sync, notice }.
 *   sync    'idle' | 'saving' | 'saved' | 'offline' | 'error'
 *   notice  'expired' after the server ended the session, otherwise ''
 */
import { useSyncExternalStore } from 'react';
import { AHEAD, cleanState, joinStates, sameState } from '../../shared/state.js';
import * as api from './api.js';
import { adoptLearner, forgetLearner, getState, learnerState, subscribe as watchLearner } from './store.js';

const KEY = 'parlance:session';

/** The pace of keeping in step, in milliseconds. Tests shorten it. */
export const PACE = {
  sendAfter: 1500, // a change is sent this long after the last one, so a run of answers is one request
  sendApart: 4000, // two requests are at least this far apart
  retry: [15_000, 30_000, 60_000, 300_000], // how long to wait before trying again after a failure: longer each time
  fetchEvery: 5 * 60_000, // the account's copy is fetched again this often while the page is in view
  fetchApart: 10_000, // and coming back to the page fetches it at most this often
  signOutWait: 2500, // how long signing out waits for the last save
};

/** A request sent while the page is closing may not be larger than this (a limit of browsers). */
const PARTING_BYTES = 60_000;

let token = '';
let state = { status: 'out', user: null, sync: 'idle', notice: '' };
const listeners = new Set();

function set(patch) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** `select` must return a value that is already in the state, so React can compare it. */
export const useAccount = (select) =>
  useSyncExternalStore(
    subscribe,
    () => select(state),
    () => select(state),
  );
export const getAccount = () => state;

function keep(session) {
  token = session?.token ?? '';
  try {
    if (session) window.localStorage.setItem(KEY, JSON.stringify(session));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: the session lasts for this visit */
  }
}

try {
  const saved = JSON.parse(window.localStorage.getItem(KEY));
  if (saved && typeof saved.token === 'string' && saved.token && typeof saved.user?.id === 'string') {
    token = saved.token;
    state = { ...state, status: 'in', user: saved.user };
  }
} catch {
  /* nothing saved, storage blocked, or not running in a browser */
}

/* ---------- Keeping in step ---------- */

let joined = false; // true once this device's copy and the account's have been joined for this session
let known = null; // the state the account is known to hold, as the server last sent it
let meeting = null; // the first join of a session while it is under way: { session, promise }
let timer = 0;
let running = null;
let again = false;
let lastSent = 0;
let failures = 0;
let lastFetch = 0;

/** The latest time anything may carry, by the clock of the server that sent `serverNow` (shared/state.js). */
const latestBy = (serverNow) => (Number(serverNow) > 0 ? Number(serverNow) : Date.now()) + AHEAD;

/** A state in canonical form. With no `latest`, times are left as they are: this device's clock does not judge them. */
const clean = (raw, latest = Infinity) => cleanState(raw, Date.now(), undefined, latest);
const mine = (latest) => clean(learnerState(), latest);

/** True when the account is known to hold everything this device has. */
const upToDate = () => joined && known !== null && sameState(mine(), known);

/**
 * What this device has that the account lacks. The server joins whatever it is sent with its own
 * copy, so sending the difference comes to the same as sending everything. After a reset the whole
 * state goes: a new epoch replaces the old one and does not join it.
 */
function news(local, account) {
  if (!account || account.epoch !== local.epoch) return local;
  const differs = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
  const only = (here, there) => Object.fromEntries(Object.entries(here).filter(([key, value]) => !Object.hasOwn(there, key) || differs(value, there[key])));
  return {
    epoch: local.epoch,
    profile: local.profile,
    profileAt: local.profileAt,
    progress: only(local.progress, account.progress),
    cards: only(local.cards, account.cards),
    gone: only(local.gone, account.gone),
  };
}

function later(delay = PACE.sendAfter) {
  if (state.status !== 'in') return;
  clearTimeout(timer);
  timer = setTimeout(
    () => {
      (joined ? send() : meet()).catch(() => {});
    },
    Math.max(delay, lastSent + PACE.sendApart - Date.now(), 0),
  );
  timer?.unref?.(); // under Node (the tests) a waiting save must not keep the process alive; a browser's timer is a number
}

/** The server ended the session (signed out elsewhere, a new password, 30 days without use). */
function expire() {
  clearTimeout(timer);
  keep(null);
  joined = false;
  known = null;
  set({ status: 'out', user: null, sync: 'idle', notice: 'expired' });
}

api.setAuth(
  () => token,
  () => {
    if (state.status === 'in') expire();
  },
);

function failed(err) {
  if (err?.status === 401) return expire();
  failures += 1;
  // Asked to wait a moment (several devices of one account at once): the save is late, and nothing is wrong.
  if (err?.status !== 429) set({ sync: err?.status === 0 ? 'offline' : 'error' });
  later(err?.retryAfter ? err.retryAfter * 1000 : PACE.retry[Math.min(failures, PACE.retry.length) - 1]);
  return undefined;
}

/** Takes the account's copy in, and says whether this device has something the account lacks. */
function take(theirs, serverNow) {
  const latest = latestBy(serverNow);
  known = clean(theirs, latest);
  failures = 0;
  // Brought back within the limits after the join, exactly as the server does, so that both hold the same thing.
  const merged = clean(joinStates(known, mine(latest)), latest);
  adoptLearner(merged);
  return !sameState(merged, known);
}

/** The first meeting of this device's copy and the account's, after signing in or on coming back to the site. */
function meet() {
  if (meeting?.session === token) return meeting.promise;
  const started = { session: token, promise: null };
  started.promise = firstMeeting().finally(() => {
    if (meeting === started) meeting = null;
  });
  meeting = started;
  return started.promise;
}

async function firstMeeting() {
  const session = token;
  const user = state.user;
  if (!session || !user) return;
  // Another account's progress was left on this device (its session ended without a sign-out): it is not this person's.
  if (getState().owner && getState().owner !== user.id) forgetLearner();
  set({ sync: 'saving' });
  try {
    const { state: theirs, now: serverNow } = await api.readLearner(session);
    if (token !== session) return;
    lastFetch = Date.now();
    const latest = latestBy(serverNow);
    const local = mine(latest);
    const own = getState().owner === user.id;
    if (theirs) {
      known = clean(theirs, latest);
      // What was done before signing in joins the account as the account is now: at its reset count, so that
      // "start over" pressed by someone who was not signed in cannot wipe an account, and with its languages
      // and level, so that the choices of a browser that was only passing through do not replace the learner's.
      const based = own ? local : { ...local, epoch: known.epoch, profile: known.profile, profileAt: known.profileAt };
      adoptLearner(clean(joinStates(known, based), latest), user.id);
    } else {
      // A new account starts from what is on this device. Its languages count as chosen from now on, so that
      // the untouched defaults of another device do not replace them later.
      known = null;
      adoptLearner({ ...local, epoch: own ? local.epoch : 0, profileAt: local.profileAt || Date.now() }, user.id);
    }
    joined = true;
    failures = 0;
    await send();
    if (token === session && state.sync === 'saving' && !running) set({ sync: 'saved' });
  } catch (err) {
    if (token === session) failed(err);
  }
}

/** Sends what the account does not have yet. One request at a time. */
function send({ parting = false } = {}) {
  if (state.status !== 'in' || !joined) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  const local = mine();
  if (known && sameState(local, known)) {
    if (state.sync !== 'saved') set({ sync: 'saved' });
    return Promise.resolve();
  }
  const body = news(local, known);
  if (parting && new Blob([JSON.stringify({ state: body })]).size > PARTING_BYTES) return Promise.resolve();
  const session = token;
  lastSent = Date.now();
  set({ sync: 'saving' });
  running = api
    .joinLearner(session, body, { keepalive: parting })
    .then(
      ({ state: theirs, now: serverNow }) => {
        if (token !== session) return;
        // What was done here while the request was under way is in the join too, and goes out next.
        if (take(theirs, serverNow)) later();
        else set({ sync: 'saved' });
      },
      (err) => {
        if (token === session) failed(err);
      },
    )
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        later();
      }
    });
  return running;
}

/** Fetches the account's copy: how a change made on another device arrives here. */
async function fetchAgain(force = false) {
  if (state.status !== 'in' || !joined || running) return;
  if (!force && Date.now() - lastFetch < PACE.fetchApart) return;
  const session = token;
  lastFetch = Date.now();
  try {
    const { state: theirs, now: serverNow } = await api.readLearner(session);
    if (token !== session || !theirs) return;
    if (take(theirs, serverNow)) later(0);
    else if (state.sync !== 'saved') set({ sync: 'saved' });
  } catch (err) {
    if (token === session && err?.status === 401) expire();
  }
}

/** Fetches the account's copy now: the account page asks when it opens, so that it shows the latest. */
export const refresh = () => fetchAgain(true);

// Every change to the learner's state is sent a moment later.
watchLearner(() => {
  if (state.status === 'in' && joined) later();
});

try {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') fetchAgain();
    else send({ parting: true }).catch(() => {});
  });
  window.addEventListener('pagehide', () => {
    send({ parting: true }).catch(() => {});
  });
  window.addEventListener('online', () => {
    if (state.status === 'in') later(0);
  });
  window.setInterval(() => {
    if (document.visibilityState === 'visible') fetchAgain();
  }, PACE.fetchEvery);
  // Signing in or out in another tab of this browser changes who this tab belongs to: start it afresh.
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return;
    let theirs = '';
    try {
      theirs = JSON.parse(event.newValue ?? 'null')?.token ?? '';
    } catch {
      /* not a session */
    }
    if (theirs !== token) window.location.reload();
  });
} catch {
  /* not running in a browser */
}

/* ---------- Signing in and out ---------- */

async function enter({ token: fresh, user }) {
  clearTimeout(timer);
  keep({ token: fresh, user });
  joined = false;
  known = null;
  failures = 0;
  set({ status: 'in', user, sync: 'idle', notice: '' });
  await meet();
}

function leave() {
  clearTimeout(timer);
  keep(null);
  joined = false;
  known = null;
  set({ status: 'out', user: null, sync: 'idle', notice: '' });
  forgetLearner();
}

/** A new account, signed in. Returns { recoveryCode }: the one time the code can be shown. */
export async function signUp({ email, password, name }) {
  const result = await api.createAccount({ email, password, name });
  await enter(result);
  return { recoveryCode: result.recoveryCode };
}

export async function signIn({ email, password }) {
  await enter(await api.openSession({ email, password }));
}

/** A forgotten password: the recovery code and a new password. Returns { recoveryCode } with the code that replaces the used one. */
export async function recover({ email, code, password }) {
  const result = await api.resetPassword({ email, code, password });
  await enter(result);
  return { recoveryCode: result.recoveryCode };
}

/**
 * Signs out. Progress and phrases leave this device and stay in the account, so what has not
 * reached the account yet is sent first. When that cannot be done (no connection), nobody is
 * signed out and the error carries code 'unsaved'. With `force` the person has been told what
 * would be lost and chose to go.
 */
export async function signOut({ force = false } = {}) {
  if (state.status !== 'in') return;
  const session = token;
  if (!force) {
    const saving = (async () => {
      // More than once: a request that was already under way does not carry what was done after it left.
      for (let round = 0; round < 3 && token === session && !upToDate(); round += 1) await (joined ? send() : meet()).catch(() => {});
    })();
    await Promise.race([saving, new Promise((resolve) => setTimeout(resolve, PACE.signOutWait))]);
    if (token !== session) return; // the server had ended the session already
    if (!upToDate()) throw Object.assign(new Error('Not everything has reached the account yet.'), { status: 0, code: 'unsaved' });
  }
  leave();
  api.closeSession(session).catch(() => {});
}

export async function rename(name) {
  const session = token;
  const { user } = await api.renameAccount(session, name);
  if (token !== session) return;
  keep({ token: session, user });
  set({ user });
}

export const changePassword = (current, password) => api.changePassword(token, current, password);

export const makeRecoveryCode = async (password) => (await api.newRecoveryCode(token, password)).recoveryCode;

export async function deleteAccount(password) {
  await api.deleteAccount(token, password);
  leave();
}

let resumed = false;

/** Called once when the app starts: a saved session is checked with the server and brought in step. */
export async function resume() {
  if (resumed || state.status !== 'in') return;
  resumed = true;
  const session = token;
  try {
    const { user } = await api.whoAmI(session);
    if (token !== session) return;
    keep({ token: session, user });
    set({ user });
    await meet();
  } catch (err) {
    if (token === session) failed(err); // signed out by the server, or offline: then it is tried again later
  }
}

/** Forgets that the session ended, once the page has said so. */
export const dismissNotice = () => {
  if (state.notice) set({ notice: '' });
};
