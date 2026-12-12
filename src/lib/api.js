/**
 * Calls to the Parlance server.
 *
 * A failure is an Error carrying `status`: the HTTP status, or 0 when the
 * server could not be reached, and `code`: a short name for the failure when
 * the server gives one ('bad_key', 'busy', 'timeout'...). Pages show it in the
 * learner's language with errorKey() from i18n; `message` keeps the server's
 * English text for the log.
 *
 * When the learner has connected a key of their own (lib/ai.js) it travels
 * with every call, so the same request is answered by a model instead of the
 * script.
 */
import { aiHeaders } from './ai.js';

let readToken = () => '';
let onExpired = () => {};

/** Wired once by lib/account.js so protected API requests carry the active session token. */
export function setAuth(getToken, expire) {
  readToken = getToken;
  onExpired = expire;
}

export function authHeaders() {
  const token = readToken();
  return token ? { authorization: `Bearer ${token}` } : {};
}

async function request(path, body, credentials) {
  const headers = { ...aiHeaders(credentials), ...(path === '/api/health' ? {} : authHeaders()) };
  let res;
  try {
    res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) } : { headers });
  } catch {
    throw Object.assign(new Error('Cannot reach the Parlance server.'), { status: 0, code: '' });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && data.code === 'signed_out' && path !== '/api/health') onExpired();
    throw Object.assign(new Error(data.error || `The server answered with an error (${res.status}).`), { status: res.status, code: data.code || '' });
  }
  return data;
}

/**
 * { mode: 'demo' | 'live', model, voice: 'neural' | 'browser', promptVersion,
 *   source: 'server' | 'browser' | 'none', providers: [{ id, name, defaultModel, keyUrl }] }
 */
export const getHealth = () => request('/api/health');

/** One step of a role-play: { feedback, reply, hint, done, trace } */
export const sendTurn = (payload) => request('/api/turn', payload);

/** A new situation written by the model: { scenario, trace } */
export const buildScenario = (payload) => request('/api/scenario', payload);

/** A question about the language, answered in the learner's own: { answer, examples: [{ text, roman, meaning }], tip, trace } */
export const askTutor = (payload) => request('/api/ask', payload);

/** Agentic coach with tool-calling + learner-memory RAG: { answer, actions, toolCalls, sources, trace } */
export const askCoach = (payload) => request('/api/coach', payload);

/** Server AI call log and token/latency totals: { mode, model, source, totals, calls } */
export const getTrace = () => request('/api/trace');

/** How to say something: { phrase: { text, roman, meaning }, literal, note, alternatives: [phrase], trace } */
export const sayIt = (payload) => request('/api/say', payload);

/** Notes after a role-play: { score: { ok, total }, summary, strengths: [], fixes: [{ said, better, why }], next: phrase | null, trace } */
export const recapSession = (payload) => request('/api/recap', payload);

/** Tries a key before it is saved: { ok, model, ms } */
export const checkAI = (credentials) => request('/api/ai/check', {}, credentials);

/* ---------- Accounts ---------- */

/**
 * A call to an account route. `token` is the session's (lib/account.js). A
 * failure also carries `retryAfter` (seconds, when the server asks for a wait)
 * and `field` (which part of the form it did not accept).
 */
async function account(method, path, { body, token = '', keepalive = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), keepalive });
  } catch {
    throw Object.assign(new Error('Cannot reach the Parlance server.'), { status: 0, code: '' });
  }
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.error || `The server answered with an error (${res.status}).`), {
      status: res.status,
      code: data.code || '',
      retryAfter: Number(data.retryAfter) || 0,
      field: data.field || '',
    });
  }
  return data;
}

/** { user, token, recoveryCode } */
export const createAccount = (payload) => account('POST', '/api/auth/signup', { body: payload });
/** { user, token } */
export const openSession = (payload) => account('POST', '/api/auth/login', { body: payload });
/** { user, token, recoveryCode } */
export const resetPassword = (payload) => account('POST', '/api/auth/reset', { body: payload });
export const closeSession = (token) => account('POST', '/api/auth/logout', { token });
/** { user } */
export const whoAmI = (token) => account('GET', '/api/me', { token });
/** { user } */
export const renameAccount = (token, name) => account('PATCH', '/api/me', { token, body: { name } });
export const changePassword = (token, current, password) => account('POST', '/api/me/password', { token, body: { current, password } });
/** { recoveryCode } */
export const newRecoveryCode = (token, password) => account('POST', '/api/me/recovery', { token, body: { password } });
export const deleteAccount = (token, password) => account('POST', '/api/me/delete', { token, body: { password } });
/** { state, rev }: the learner's state as the account has it; `state` is null before anything was saved. */
export const readLearner = (token) => account('GET', '/api/me/state', { token });
/** Joins this browser's copy with the account's and returns the result: { state, rev }. */
export const joinLearner = (token, state, { keepalive = false } = {}) => account('PUT', '/api/me/state', { token, body: { state }, keepalive });
