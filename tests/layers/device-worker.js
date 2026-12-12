/**
 * One browser, without the browser: the app's own learner store (src/lib/store.js)
 * and its sync engine (src/lib/account.js), loaded fresh in a thread of their
 * own, with a localStorage, a clock that can be wrong, and a network that can
 * fail. The layers drive it through messages (see device.js).
 *
 * Only what a browser would provide is replaced: storage, the clock, fetch and
 * the pace of the timers. The code that decides what is sent, joined and kept
 * is the code the app ships.
 */
import { parentPort, workerData } from 'node:worker_threads';

const { url, storage = {}, pace = {} } = workerData;
let skew = workerData.skew ?? 0;

// This device's clock: the real one, wrong by `skew` milliseconds.
const realNow = Date.now.bind(Date);
Date.now = () => realNow() + skew;

// This browser's localStorage. What is in it survives a "reload": closing the device hands it back.
const kept = new Map(Object.entries(storage));
let storageBroken = false;
const localStorage = {
  getItem: (key) => (kept.has(key) ? kept.get(key) : null),
  setItem(key, value) {
    if (storageBroken) throw new Error('QuotaExceededError');
    kept.set(key, String(value));
  },
  removeItem: (key) => kept.delete(key),
};
const winListeners = new Map();
let reloaded = 0;
globalThis.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
globalThis.window = {
  localStorage,
  location: {
    reload() {
      reloaded += 1;
    },
  },
  setInterval: () => 0,
  addEventListener(type, fn) {
    if (!winListeners.has(type)) winListeners.set(type, new Set());
    winListeners.get(type).add(fn);
  },
  removeEventListener(type, fn) {
    winListeners.get(type)?.delete(fn);
  },
};

// This device's network: every request is counted, and it can be cut or slowed.
let offline = false;
let delay = 0;
let failNext = 0; // answer the next so-many requests with a 500, as a server in trouble would
const counts = {};
const sizes = []; // the size of every state that was sent, in bytes
const realFetch = globalThis.fetch;
globalThis.fetch = async (pathname, init = {}) => {
  const key = `${init.method ?? 'GET'} ${pathname}`;
  counts[key] = (counts[key] ?? 0) + 1;
  if (key === 'PUT /api/me/state') sizes.push(Buffer.byteLength(init.body ?? ''));
  if (offline) throw new TypeError('fetch failed: the device is offline');
  if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
  if (failNext > 0) {
    failNext -= 1;
    return new Response(JSON.stringify({ error: 'Something went wrong on the server.' }), { status: 500, headers: { 'content-type': 'application/json' } });
  }
  return realFetch(url + pathname, { method: init.method, headers: init.headers, body: init.body });
};

const { cleanState } = await import('../../shared/state.js');
const store = await import('../../src/lib/store.js');
const account = await import('../../src/lib/account.js');
// Milliseconds instead of seconds between a change and its request, so a layer can make thousands of changes.
Object.assign(account.PACE, { sendAfter: 4, sendApart: 8, retry: [20, 40, 60], fetchApart: 0, signOutWait: 500, ...pace });

const actions = ['setProfile', 'markStep', 'markFoundation', 'saveCard', 'gradeCard', 'removeCard', 'resetEverything', 'setCustom'];

const ops = {
  signUp: (args) => account.signUp(args),
  signIn: (args) => account.signIn(args),
  recover: (args) => account.recover(args),
  signOut: (args) => account.signOut(args ?? {}),
  resume: () => account.resume(),
  refresh: () => account.refresh(),
  rename: ({ name }) => account.rename(name),
  changePassword: ({ current, password }) => account.changePassword(current, password),
  makeRecoveryCode: ({ password }) => account.makeRecoveryCode(password),
  deleteAccount: ({ password }) => account.deleteAccount(password),
  /** One action of the learner store: { name, args }. */
  act({ name, args = [] }) {
    if (!actions.includes(name)) throw new Error(`not a store action: ${name}`);
    return store[name](...args);
  },
  /** Several actions in one message, in order. */
  acts(list) {
    for (const step of list) ops.act(step);
  },
  /** What this device holds: the learner's state in canonical form, whose it is, and the last custom situation. */
  state: () => ({ learner: cleanState(store.learnerState(), Date.now(), undefined, Infinity), owner: store.getState().owner, custom: store.getState().custom }),
  account: () => account.getAccount(),
  network(change) {
    if ('offline' in change) offline = Boolean(change.offline);
    if ('delay' in change) delay = Number(change.delay) || 0;
    if ('failNext' in change) failNext = Number(change.failNext) || 0;
  },
  breakStorage: ({ broken }) => {
    storageBroken = Boolean(broken);
  },
  clock: (change) => {
    skew = Number(change.skew) || 0;
  },
  counts: () => ({ requests: { ...counts }, total: Object.values(counts).reduce((sum, n) => sum + n, 0), sizes: [...sizes] }),
  storage: () => Object.fromEntries(kept),
  fireStorage({ key, newValue }) {
    if (newValue === null || newValue === undefined) kept.delete(key);
    else kept.set(key, String(newValue));
    for (const fn of winListeners.get('storage') ?? []) fn({ key, newValue: newValue ?? null });
  },
  reloads: () => reloaded,
};

parentPort.on('message', async ({ id, op, args }) => {
  try {
    if (!ops[op]) throw new Error(`unknown operation: ${op}`);
    const value = await ops[op](args);
    parentPort.postMessage({ id, value: value === undefined ? null : JSON.parse(JSON.stringify(value)) });
  } catch (err) {
    parentPort.postMessage({ id, error: { message: String(err?.message ?? err), code: err?.code ?? '', status: err?.status ?? null, retryAfter: err?.retryAfter ?? 0, field: err?.field ?? '' } });
  }
});

parentPort.postMessage({ ready: true });
