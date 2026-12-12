/**
 * What a learner has done, in the one shape that is kept in the browser, sent
 * to the server and stored with an account:
 *
 *   {
 *     epoch,       how many times everything was reset; a higher epoch replaces a lower one
 *     profile,     { speaks, learns, level }
 *     profileAt,   when the profile was last changed (ms)
 *     progress,    { 'es:cafe': { listen: true, roleplay: true }, ... }: steps finished, which only ever grows
 *     cards,       { id: card }: saved phrases with their review schedule; card.at is when it last changed
 *     gone,        { id: when }: phrases that were removed, so another device does not bring them back
 *   }
 *
 * joinStates() puts two copies together so that nothing done on either device
 * is lost. It gives the same result whichever copy comes first, however the
 * copies are grouped, and however often it is repeated, so devices that have
 * seen the same changes end up with the same state without having to agree on
 * an order. For the three kinds of data that means:
 *
 *   - progress: a step finished anywhere is finished;
 *   - a card or the profile: the copy that changed last wins;
 *   - a removal: wins over every change to the card made before it, and loses
 *     to one made after it (saving the phrase again brings it back).
 *
 * Times come from the clocks of the devices. A clock that is wrong makes "last"
 * wrong for that device's changes; a time more than a day ahead is pulled back,
 * so one bad clock cannot win for ever. "Ahead" is judged by one clock only, the
 * server's: it cleans what it receives with its own time, and a browser cleans
 * its copy with the time the server sent (`latest`), never with its own. Two
 * clocks pulling the same time back to different places would never agree.
 *
 * Pure functions: nothing here reads the clock unless `now` is left out, and
 * nothing reads storage or the network.
 */
import { DEFAULT_PROFILE, LANGUAGES, SPOKEN } from './languages.js';

/**
 * How much one learner may keep. Nothing is refused for size: what is over a limit is left out,
 * the phrases and removals that changed longest ago first. A phrase may be as long as the tutor's
 * own phrases are allowed to be (server/schemas.js), and the id of a phrase the tutor wrote
 * contains the phrase, so the number of phrases alone would not bound the size of a state. The
 * two `Chars` limits do: they count the phrases, and the removals, as the JSON they are sent as.
 * Together the limits keep a state under STATE_BYTES, which is what the server accepts.
 */
export const LIMITS = {
  cards: 2000,
  cardChars: 700_000,
  gone: 3000,
  goneChars: 80_000,
  progress: 1500,
  id: 1600,
  text: 1500,
  roman: 2400,
  meaning: 1500,
  from: 160,
};

/**
 * The largest request a state can make, in bytes. A character is three bytes at most, so the
 * phrases come to 2.1 MB, the removals to 0.3 MB and the progress to 0.5 MB.
 */
export const STATE_BYTES = 4_000_000;

/** How far ahead of the clock that judges it a time may be (ms). */
export const AHEAD = 86_400_000;
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
/** A progress key: "es:cafe", "ja:foundation:sounds". */
const KEY = /^[A-Za-z0-9:_.-]{1,80}$/;
const FLAG = /^[a-zA-Z]{1,16}$/;
const MAX_FLAGS = 8;

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const baseOf = (code) => String(code || '').split('-')[0];
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const count = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
/** A time in milliseconds: 0 when there is none, and never later than `latest`. */
const time = (v, latest) => Math.min(count(v), latest);
const sorted = (entries) => Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

export const validSpeaks = (code) => typeof code === 'string' && SPOKEN.some((l) => l.code === code);
export const validLearns = (code) => typeof code === 'string' && LANGUAGES.some((l) => l.code === code);
export const validLevel = (id) => id === 'A1' || id === 'B1' || id === 'C1';

/** A profile that is always usable: known languages, a known level, and never learning the language already spoken. */
export function cleanProfile(raw, fallback = DEFAULT_PROFILE) {
  const src = isPlainObject(raw) ? raw : {};
  const speaks = validSpeaks(src.speaks) ? src.speaks : fallback.speaks;
  let learns = validLearns(src.learns) ? src.learns : fallback.learns;
  // Legacy 'A2' migrates cleanly to 'B1'; any other unknown value falls back safely.
  const level = validLevel(src.level) ? src.level : src.level === 'A2' ? 'B1' : fallback.level;
  if (baseOf(speaks) === learns) {
    learns = LANGUAGES.find((l) => l.code !== baseOf(speaks)).code;
  }
  return { speaks, learns, level };
}

/**
 * The entries that fit: at most `most` of them, and at most `chars` characters as JSON. They are
 * taken from the one that changed last to the one that changed first, and one that no longer fits
 * is passed over. Taken that way, the result does not change when the entries that were left out
 * are offered again, which is what lets a browser and the server arrive at the same state.
 */
function within(entries, most, chars, changed) {
  const sizes = entries.map((entry) => JSON.stringify(entry).length);
  if (entries.length <= most && sizes.reduce((sum, size) => sum + size, 0) <= chars) return entries;
  const order = entries.map((_, index) => index).sort((i, j) => changed(entries[j]) - changed(entries[i]) || (entries[i][0] < entries[j][0] ? -1 : 1));
  const kept = [];
  let room = chars;
  for (const index of order) {
    if (kept.length >= most) break;
    if (sizes[index] > room) continue;
    room -= sizes[index];
    kept.push(entries[index]);
  }
  return kept;
}

/** Steps finished: { key: { step: true } }. Only steps that are done are kept. */
export function cleanProgress(raw) {
  if (!isPlainObject(raw)) return {};
  const entries = [];
  for (const [key, value] of Object.entries(raw)) {
    if (UNSAFE.has(key) || !KEY.test(key) || !isPlainObject(value)) continue;
    const flags = Object.keys(value)
      .filter((flag) => FLAG.test(flag) && !UNSAFE.has(flag) && value[flag] === true)
      .sort()
      .slice(0, MAX_FLAGS);
    if (flags.length) entries.push([key, Object.fromEntries(flags.map((flag) => [flag, true]))]);
  }
  return sorted(entries.sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, LIMITS.progress));
}

/**
 * Saved phrases: { id: card }. A card without text is left out; every number is brought into its range.
 * `now` is when a card without a date is due; `latest` is the latest time a card may say it changed.
 */
export function cleanCards(raw, now = Date.now(), latest = now + AHEAD) {
  if (!isPlainObject(raw)) return {};
  const entries = [];
  for (const [key, c] of Object.entries(raw)) {
    if (UNSAFE.has(key) || !key || key.length > LIMITS.id) continue;
    if (!isPlainObject(c) || typeof c.text !== 'string') continue;
    const body = text(c.text, LIMITS.text);
    if (!body.trim()) continue;
    entries.push([
      key,
      {
        id: key,
        lang: validLearns(c.lang) ? c.lang : DEFAULT_PROFILE.learns,
        locale: typeof c.locale === 'string' && c.locale && c.locale.length <= 20 ? c.locale : 'es-ES',
        text: body,
        roman: text(c.roman, LIMITS.roman),
        meaning: text(c.meaning, LIMITS.meaning),
        from: text(c.from, LIMITS.from),
        ease: typeof c.ease === 'number' && Number.isFinite(c.ease) ? Math.min(3.5, Math.max(1.3, c.ease)) : 2.5,
        interval: typeof c.interval === 'number' && Number.isFinite(c.interval) && c.interval >= 0 ? Math.min(3650, c.interval) : 0,
        reps: count(c.reps),
        due: typeof c.due === 'number' && Number.isFinite(c.due) ? c.due : now,
        at: time(c.at, latest),
      },
    ]);
  }
  return sorted(within(entries, LIMITS.cards, LIMITS.cardChars, ([, card]) => card.at));
}

/** Removed phrases: { id: when }. */
export function cleanGone(raw, now = Date.now(), latest = now + AHEAD) {
  if (!isPlainObject(raw)) return {};
  const entries = [];
  for (const [key, when] of Object.entries(raw)) {
    if (UNSAFE.has(key) || !key || key.length > LIMITS.id) continue;
    const at = time(when, latest);
    if (at > 0) entries.push([key, at]);
  }
  return sorted(within(entries, LIMITS.gone, LIMITS.goneChars, ([, when]) => when));
}

/** A card that was removed after it last changed is gone; a removal older than the card is forgotten. */
function settle(cards, gone) {
  const kept = {};
  const removed = { ...gone };
  for (const [id, card] of Object.entries(cards)) {
    if (Object.hasOwn(removed, id) && removed[id] >= card.at) continue;
    delete removed[id];
    kept[id] = card;
  }
  return { cards: kept, gone: removed };
}

export const emptyState = (profile = DEFAULT_PROFILE) => ({ epoch: 0, profile: cleanProfile(profile), profileAt: 0, progress: {}, cards: {}, gone: {} });

/**
 * Any value as a state in the one canonical form: every field present and in range, keys in order.
 * `latest` is the latest time anything in it may carry: a day after `now` unless the caller says
 * otherwise (a browser passes the server's time plus AHEAD, or Infinity to leave times alone).
 */
export function cleanState(raw, now = Date.now(), fallback = DEFAULT_PROFILE, latest = now + AHEAD) {
  const src = isPlainObject(raw) ? raw : {};
  const { cards, gone } = settle(cleanCards(src.cards, now, latest), cleanGone(src.gone, now, latest));
  return {
    epoch: Math.min(count(src.epoch), 1_000_000),
    profile: cleanProfile(src.profile, fallback),
    profileAt: time(src.profileAt, latest),
    progress: cleanProgress(src.progress),
    cards,
    gone,
  };
}

/** Of two versions of the same thing, the one to keep: the later one, and when that does not decide, always the same one. */
const later = (a, b, ...ranks) => {
  for (const rank of ranks) {
    const [x, y] = [rank(a), rank(b)];
    if (x !== y) return x > y ? a : b;
  }
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
};

/**
 * Two copies of a learner's state as one. Both must be clean (cleanState);
 * the result is clean too.
 */
export function joinStates(a, b) {
  // A reset starts a new epoch, and a copy from before the reset has nothing to add to one from after it.
  if (a.epoch !== b.epoch) return a.epoch > b.epoch ? a : b;

  const profileFrom = later({ profile: a.profile, at: a.profileAt }, { profile: b.profile, at: b.profileAt }, (side) => side.at);

  const own = (obj, key) => (Object.hasOwn(obj, key) ? obj[key] : undefined);

  const progress = {};
  for (const key of new Set([...Object.keys(a.progress), ...Object.keys(b.progress)])) {
    progress[key] = sorted(Object.entries({ ...own(a.progress, key), ...own(b.progress, key) }));
  }

  const cards = {};
  for (const id of new Set([...Object.keys(a.cards), ...Object.keys(b.cards)])) {
    const [mine, theirs] = [own(a.cards, id), own(b.cards, id)];
    cards[id] = !mine ? theirs : !theirs ? mine : later(mine, theirs, (card) => card.at, (card) => card.reps, (card) => card.due);
  }

  const gone = { ...a.gone };
  for (const [id, when] of Object.entries(b.gone)) gone[id] = Math.max(own(gone, id) ?? 0, when);

  const settled = settle(cards, gone);
  return {
    epoch: a.epoch,
    profile: profileFrom.profile,
    profileAt: profileFrom.at,
    progress: sorted(Object.entries(progress)),
    cards: sorted(Object.entries(settled.cards)),
    gone: sorted(Object.entries(settled.gone)),
  };
}

/** True when two clean states say the same thing. */
export const sameState = (a, b) => JSON.stringify(a) === JSON.stringify(b);
