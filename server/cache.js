/**
 * A small memory with two limits: how many entries it keeps, and how long an
 * entry stays good.
 *
 * It holds answers that would come out the same if asked again ("how do I say
 * thank you?"), so a repeat returns at once and costs no tokens. The server
 * also uses one, without an age limit, for the tutors it builds for keys sent
 * by browsers (index.js). When it is full, the entry that was used longest ago
 * is dropped. Kept in memory only; it is empty again when the server restarts.
 */
const LIMIT = 200;
const MAX_AGE_MS = 60 * 60 * 1000;

export function createCache({ limit = LIMIT, maxAgeMs = MAX_AGE_MS, now = Date.now } = {}) {
  const entries = new Map(); // in order of use, the least recently used first

  function get(key) {
    const entry = entries.get(key);
    if (!entry) return undefined;
    entries.delete(key);
    if (now() - entry.at > maxAgeMs) return undefined; // too old: it stays deleted
    entries.set(key, entry); // used just now, so it goes to the back of the queue
    return entry.value;
  }

  function set(key, value) {
    entries.delete(key);
    entries.set(key, { value, at: now() });
    while (entries.size > limit) entries.delete(entries.keys().next().value);
  }

  return {
    get,
    set,
    get size() {
      return entries.size;
    },
  };
}

/**
 * The same request typed slightly differently: capitals, spacing and a closing
 * full stop or exclamation mark do not matter. Accents and question marks are
 * kept, because they change what is being asked: "avó" is a grandmother and
 * "avô" a grandfather, and "Tienes hambre." is not "¿Tienes hambre?".
 */
export const fold = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\s.!。！]+$/u, '')
    .trim();
