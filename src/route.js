/**
 * A very small router. The page lives in the address after "#/":
 *
 *   #/              home
 *   #/learn             the learning path
 *   #/learn/cafe        one situation
 *   #/foundation/sounds a beginner lesson
 *   #/world             Explore atlas
 *   #/review            review cards
 *   #/login             sign in (#/signup, #/reset), #/account, #/privacy
 *
 * The route is also kept in memory, so navigation still works where the
 * address cannot be changed (a sandboxed preview frame).
 */
import { useSyncExternalStore } from 'react';

const read = () => {
  try {
    return window.location.hash.replace(/^#\/?/, '');
  } catch {
    return '';
  }
};

let current = read();
let previous = '';
const listeners = new Set();
const emit = () => listeners.forEach((listener) => listener());

const sync = () => {
  const next = read();
  if (next !== current) previous = current;
  current = next;
  emit();
};
window.addEventListener('hashchange', sync);
window.addEventListener('popstate', sync);

export function navigate(to) {
  const next = to.replace(/^#?\/?/, '');
  if (next === current) return;
  previous = current;
  current = next;
  try {
    window.history.pushState(null, '', `#/${next}`);
  } catch {
    /* the address cannot be changed here; the in-memory route still works */
  }
  emit();
  window.scrollTo(0, 0);
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The current route as its parts: '' -> [''], 'learn/cafe' -> ['learn', 'cafe']. */
export function useRoute() {
  return useSyncExternalStore(subscribe, () => current).split('/');
}

/** The route that was open before this one ('' when there was none): where to go back to after a detour such as signing in. */
export const previousRoute = () => previous;
