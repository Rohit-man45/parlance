/**
 * The learner's own AI key.
 *
 * A Parlance server that has no key of its own answers from a script. So that
 * the tutor is real there too, the learner can paste a key from one of the
 * providers the server knows (server/providers.js). The key is kept in this
 * browser only (localStorage) and travels with each request as three headers;
 * the server uses it for that request's model call and keeps nothing.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'parlance:ai';

// The same limits as the server's, so a value that cannot work is caught before it is sent.
const KEY_SHAPE = /^[\x21-\x7e]{8,300}$/;
const MODEL_SHAPE = /^[\w.:/-]{1,80}$/;

/** What was typed, as it will be sent: { provider, key, model }, or null when it cannot be a key. */
export function cleanCredentials(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const provider = typeof raw.provider === 'string' ? raw.provider.trim() : '';
  const key = typeof raw.key === 'string' ? raw.key.trim() : '';
  const model = typeof raw.model === 'string' ? raw.model.trim() : '';
  if (!provider || !KEY_SHAPE.test(key)) return null;
  if (model && !MODEL_SHAPE.test(model)) return null;
  return { provider, key, model };
}

function load() {
  try {
    return cleanCredentials(JSON.parse(window.localStorage.getItem(KEY)));
  } catch {
    return null; // nothing saved, or storage is blocked
  }
}

let current = load();
const listeners = new Set();

function change(next) {
  current = next;
  try {
    if (next) window.localStorage.setItem(KEY, JSON.stringify(next));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: the key lasts for this visit */
  }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The saved key, or null. The same object is returned until it changes. */
export const useAI = () => useSyncExternalStore(subscribe, () => current, () => current);
export const getAI = () => current;

/** Saves a key. Returns false, and saves nothing, when it cannot be one. */
export function setAI(raw) {
  const next = cleanCredentials(raw);
  if (!next) return false;
  change(next);
  return true;
}

export const clearAI = () => change(null);

/** The headers that carry a key to the server: the saved one, or the one given. */
export function aiHeaders(credentials = current) {
  if (!credentials) return {};
  const headers = { 'x-ai-provider': credentials.provider, 'x-ai-key': credentials.key };
  if (credentials.model) headers['x-ai-model'] = credentials.model;
  return headers;
}
