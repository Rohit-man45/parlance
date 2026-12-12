/**
 * Compares what a learner said with a model phrase.
 *
 * Shared by the browser (speaking drill) and the server (demo tutor), so both
 * judge an answer the same way. Speech recognition returns text without
 * reliable capitals, punctuation or accents, so none of those count against
 * the learner.
 */

/** Lower-case, no punctuation, no Latin accents (German ß -> ss). Devanagari vowel signs and Japanese voicing marks are kept. */
export function normalise(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Latin accents only: é -> e, ñ -> n
    .normalize('NFC')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

const MAX_COMPARE_CHARS = 512;

/** Edit distance between two arrays using reusable typed buffers (insert, delete, substitute all cost 1). */
function distance(a, b) {
  let s1 = a;
  let s2 = b;
  if (s1.length < s2.length) [s1, s2] = [s2, s1]; // keep inner loop on the shorter string
  const n = s1.length;
  const m = s2.length;
  let prev = new Int32Array(m + 1);
  let curr = new Int32Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    curr[0] = i;
    const ch1 = s1[i - 1];
    for (let j = 1; j <= m; j++) {
      const cost = ch1 === s2[j - 1] ? 0 : 1;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      curr[j] = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[m];
}

/**
 * How close two phrases are, from 0 (nothing in common) to 1 (the same).
 * Compared letter by letter with spaces removed, which also works for
 * languages written without spaces, such as Japanese.
 */
export function similarity(said, expected) {
  const s1 = normalise(said).replace(/ /g, '');
  const s2 = normalise(expected).replace(/ /g, '');
  if (s1 === s2) return 1;
  if (!s1.length || !s2.length) return 0;
  const a = Array.from(s1);
  const b = Array.from(s2);
  const maxLen = Math.max(a.length, b.length);
  // Cap extreme adversarial inputs (e.g. multi-kilobyte pastes) so UI never stalls.
  if (maxLen > MAX_COMPARE_CHARS) {
    const ca = a.slice(0, MAX_COMPARE_CHARS);
    const cb = b.slice(0, MAX_COMPARE_CHARS);
    const tailPenalty = Math.abs(a.length - b.length);
    return Math.max(0, 1 - (distance(ca, cb) + tailPenalty) / maxLen);
  }
  return 1 - distance(a, b) / maxLen;
}

/** At or above this, an answer counts as matching the model phrase. */
export const PASS = 0.8;

export const matches = (said, expected) => similarity(said, expected) >= PASS;

/**
 * The model phrase word by word, each marked as heard or missed, for showing
 * the learner which words to work on. Words are matched in order.
 * A no-break space does not split a word: French writes one before ? and !,
 * and that punctuation belongs with the word in front of it.
 */
export function wordsHeard(said, expected) {
  const heard = normalise(said).split(' ').filter(Boolean);
  let from = 0;
  return String(expected ?? '')
    .split(/[ \t\n\r]+/)
    .filter(Boolean)
    .map((word) => {
      const wanted = normalise(word);
      if (!wanted) return { word, ok: true }; // punctuation on its own
      const span = wanted.split(' ').length; // e.g. "s'il" -> 2 ("s", "il"), "qu'est-ce" -> 3
      let matchedEnd = -1;
      for (let i = from; i < heard.length; i++) {
        if (span > 1 && i + span <= heard.length) {
          const joined = heard.slice(i, i + span).join(' ');
          if (joined === wanted || similarity(joined, wanted) >= PASS) {
            matchedEnd = i + span;
            break;
          }
        }
        if (heard[i] === wanted || similarity(heard[i], wanted) >= PASS) {
          matchedEnd = i + 1;
          break;
        }
      }
      if (matchedEnd === -1) return { word, ok: false };
      from = matchedEnd;
      return { word, ok: true };
    });
}
