/**
 * Everything Parlance remembers about the learner, kept in this browser
 * (localStorage): who they are, which steps they finished, and their review
 * cards.
 *
 * A learner who signs in also has a copy in their account (lib/account.js). The
 * part that travels is the one described in shared/state.js: profile,
 * progress, cards, removals and the reset count. Two things stay on this
 * device: the last situation the model wrote (`custom`), and `owner`, the id
 * of the account this copy belongs to (null for someone who is not signed in).
 *
 * Components read with useStore(selector) and change state through the
 * functions exported below.
 */
import { useSyncExternalStore } from 'react';
import { DEFAULT_PROFILE, LANGUAGES, SPOKEN } from '../../shared/index.js';
import { cleanState, joinStates, sameState, validLearns, validLevel, validSpeaks } from '../../shared/state.js';
import { newCard, schedule } from './srs.js';

const KEY = 'parlance:v2';

/** On a first visit, start in the browser's language when Parlance has it. */
function firstProfile() {
  let wanted = [];
  try {
    wanted = navigator.languages?.length ? navigator.languages : [navigator.language];
  } catch {
    /* not running in a browser */
  }
  const speaks = wanted.map((tag) => String(tag).split('-')[0].toLowerCase()).find((code) => LANGUAGES.some((l) => l.code === code));
  if (!speaks || speaks === DEFAULT_PROFILE.speaks) return DEFAULT_PROFILE;
  return { ...DEFAULT_PROFILE, speaks, learns: speaks === DEFAULT_PROFILE.learns ? 'en' : DEFAULT_PROFILE.learns };
}

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const baseOf = (code) => String(code || '').split('-')[0];

/**
 * A state in its canonical form, with its times left as they are. Whether a time is too far ahead
 * is for the server's clock to say (shared/state.js): this device's clock may be the wrong one.
 */
const tidy = (raw, fallback) => cleanState(raw, Date.now(), fallback, Infinity);

const customOf = (saved) => (isPlainObject(saved.custom) && Array.isArray(saved.custom.lines) ? saved.custom : null);
const ownerOf = (saved) => (typeof saved.owner === 'string' && saved.owner ? saved.owner : null);

function load() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY));
    if (isPlainObject(saved)) return { ...tidy(saved, firstProfile()), custom: customOf(saved), owner: ownerOf(saved) };
  } catch {
    /* nothing readable is saved, or storage is blocked (private mode, sandboxed preview) */
  }
  return { ...tidy({}, firstProfile()), custom: null, owner: null };
}

let state = load();
const listeners = new Set();

function change(next) {
  state = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable: state lasts for this visit */
  }
  listeners.forEach((listener) => listener());
}

/** Calls `listener` after every change; returns the function that stops it. */
export const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** `select` must return a value that is already in the state (not a new object), so React can compare it. */
export const useStore = (select) => useSyncExternalStore(subscribe, () => select(state));
export const getState = () => state;

/* ---------- Profile ---------- */

export function setProfile(patch) {
  if (!isPlainObject(patch)) return;
  const next = { ...state.profile };
  if ('speaks' in patch && validSpeaks(patch.speaks)) next.speaks = patch.speaks;
  if ('learns' in patch && validLearns(patch.learns)) next.learns = patch.learns;
  if ('level' in patch && validLevel(patch.level)) next.level = patch.level;
  // You cannot learn the language you already speak: move the other choice out of the way.
  if (baseOf(next.speaks) === next.learns) {
    if ('learns' in patch && !('speaks' in patch)) next.speaks = SPOKEN.find((l) => baseOf(l.code) !== next.learns).code;
    else next.learns = LANGUAGES.find((l) => l.code !== baseOf(next.speaks)).code;
  }
  // Later than anything this copy has seen, so the choice also wins over an account whose clock runs ahead.
  change({ ...state, profile: next, profileAt: Math.max(Date.now(), state.profileAt + 1) });
}

/* ---------- Progress through foundations & situations ---------- */

export const progressKey = (learns, scenarioId) => `${learns}:${scenarioId}`;

export function isFoundationDone(progress, learns, foundationId) {
  const key = progressKey(learns, `foundation:${foundationId}`);
  return Boolean(Object.hasOwn(progress, key) && progress[key]?.done);
}

export function markFoundation(foundationId) {
  const key = progressKey(state.profile.learns, `foundation:${foundationId}`);
  const prev = Object.hasOwn(state.progress, key) ? state.progress[key] : {};
  change({ ...state, progress: { ...state.progress, [key]: { ...prev, done: true } } });
}

/**
 * True once the conversation itself (the role-play) has been held in the language being learned.
 * Listen and Speak are preparation and may be skipped, so they do not hold a situation back.
 */
export function isComplete(progress, learns, scenarioId) {
  const key = progressKey(learns, scenarioId);
  return Boolean(Object.hasOwn(progress, key) && progress[key]?.roleplay);
}

/** The situation to suggest next: the first one not completed yet, or the first of all. */
export const suggested = (progress, learns, scenarios) => scenarios.find((s) => !isComplete(progress, learns, s.id)) ?? scenarios[0];

export function markStep(scenarioId, step) {
  const key = progressKey(state.profile.learns, scenarioId);
  const prev = Object.hasOwn(state.progress, key) ? state.progress[key] : {};
  change({ ...state, progress: { ...state.progress, [key]: { ...prev, [step]: true } } });
}

/** The last situation the model wrote, so it survives a reload. */
export const setCustom = (scenario) => change({ ...state, custom: scenario });

/* ---------- Review cards ---------- */

/**
 * Adds a phrase to review. Adding the same phrase twice keeps its existing schedule.
 * A phrase that was removed before comes back: its new copy is later than the removal.
 */
export function saveCard({ id, lang, locale, text, roman = '', meaning, from }) {
  if (Object.hasOwn(state.cards, id)) return;
  const gone = { ...state.gone };
  const at = Math.max(Date.now(), (Object.hasOwn(gone, id) ? gone[id] : 0) + 1);
  delete gone[id];
  change({ ...state, gone, cards: { ...state.cards, [id]: { id, lang, locale, text, roman, meaning, from, ...newCard(), at } } });
}

export function gradeCard(id, grade) {
  const card = Object.hasOwn(state.cards, id) ? state.cards[id] : null;
  if (!card) return;
  change({ ...state, cards: { ...state.cards, [id]: { ...card, ...schedule(card, grade), at: Math.max(Date.now(), (card.at ?? 0) + 1) } } });
}

/** Removes a phrase, and remembers that it was removed so that another device does not bring it back. */
export function removeCard(id) {
  const card = Object.hasOwn(state.cards, id) ? state.cards[id] : null;
  if (!card) return;
  const cards = { ...state.cards };
  delete cards[id];
  change({ ...state, cards, gone: { ...state.gone, [id]: Math.max(Date.now(), card.at ?? 0) } });
}

/**
 * Forgets progress and saved phrases. The chosen languages stay, so the interface does not change language.
 * This starts a new epoch (shared/state.js), so another tab forgets them too, and in an account the other devices.
 */
export const resetEverything = () => change({ ...state, epoch: state.epoch + 1, progress: {}, cards: {}, gone: {}, custom: null });

/* ---------- The copy in an account (lib/account.js) ---------- */

/** The part of the state that an account keeps, in the shape of shared/state.js. */
export const learnerState = () => ({
  epoch: state.epoch,
  profile: state.profile,
  profileAt: state.profileAt,
  progress: state.progress,
  cards: state.cards,
  gone: state.gone,
});

/**
 * Replaces the learner's state with one that came out of a join with the account's copy, and says
 * whose it is now. Nothing is announced when nothing changed, so a sync that brings no news does
 * not redraw the page.
 */
export function adoptLearner(next, owner = state.owner) {
  if (owner === state.owner && sameState(tidy(learnerState()), next)) return;
  change({ ...state, ...next, owner });
}

/**
 * Signing out, or finding another account's copy here: progress and phrases leave this device.
 * The languages stay, so the page does not change language under the person looking at it.
 */
export const forgetLearner = () => change({ ...state, epoch: 0, profileAt: 0, progress: {}, cards: {}, gone: {}, custom: null, owner: null });

/* ---------- Two tabs of one browser ---------- */

// Each tab holds the state in memory and writes all of it, so two tabs would overwrite each other's
// changes. When another tab has written, its state is joined with this tab's, by the same rule that
// joins two devices: nothing done in either tab is lost, and both end up showing the same thing.
try {
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY || !event.newValue) return;
    let theirs;
    try {
      theirs = JSON.parse(event.newValue);
    } catch {
      return;
    }
    // A tab that belongs to someone else (signed in or out a moment ago) is not joined: lib/account.js starts this tab afresh.
    if (!isPlainObject(theirs) || ownerOf(theirs) !== state.owner) return;
    const written = tidy(theirs);
    const mine = tidy(learnerState());
    // Brought back within the limits after the join, as the server does: otherwise two tabs that are
    // over a limit together would keep writing their difference back to each other.
    const merged = tidy(joinStates(mine, written));
    // When the other tab started over, this tab's own situation goes with everything else.
    const custom = merged.epoch > mine.epoch ? customOf(theirs) : (state.custom ?? customOf(theirs));
    const news = !sameState(merged, mine) || custom !== state.custom; // the other tab wrote something this one did not have
    if (news) state = { ...state, ...merged, custom };
    // Written back only when this tab has something the other one lacks, so the two do not answer each other for ever.
    if (!sameState(merged, written)) {
      try {
        window.localStorage.setItem(KEY, JSON.stringify(state));
      } catch {
        /* storage unavailable */
      }
    }
    if (news) listeners.forEach((listener) => listener());
  });
} catch {
  /* not running in a browser */
}
