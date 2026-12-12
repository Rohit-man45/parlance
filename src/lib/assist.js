/**
 * Two windows can be opened from anywhere in the app: the one where the
 * learner connects an AI model, and the tutor that answers questions.
 * Any page opens them through the functions below; components/AIConnect.jsx
 * and components/AskTutor.jsx draw them.
 */
import { useSyncExternalStore } from 'react';

let state = { connect: false, tutor: null };
let opened = 0;
const listeners = new Set();

function change(patch) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** `select` must return a value that is already in the state, so React can compare it. */
export const useAssist = (select) => useSyncExternalStore(subscribe, () => select(state), () => select(state));

export const openConnect = () => change({ connect: true });
export const closeConnect = () => change({ connect: false });

/**
 * Opens the tutor. All of this is optional:
 *   about      { text, meaning } a phrase in the language being learned that the question is about
 *   situation  the title of the situation being practised
 *   question   a question to ask at once
 *   learns     the language to ask about, when it is not the one being learned (Explore)
 */
export function openTutor({ about = null, situation = '', question = '', learns = '' } = {}) {
  opened += 1;
  change({ tutor: { id: opened, about, situation, question, learns } });
}
export const closeTutor = () => change({ tutor: null });
