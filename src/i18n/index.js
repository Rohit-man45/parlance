/**
 * The interface in the learner's own language.
 *
 * "I speak" (profile.speaks) sets the language of the whole interface, as well
 * as the language phrases are explained in. Each language is one flat file of
 * { key: text } in this folder. English (en.js) is the reference: it has every
 * key, and its text is used for anything another language has not translated.
 *
 *   const t = useT();
 *   t('learn.title', { lang: t('lang.es') })   // "Learn *Spanish* for real situations."
 *
 * A text may contain {placeholders}, *emphasis* (drawn by components/Rich.jsx
 * and home/Split.jsx) and, in large headlines, line breaks.
 */
import { useCallback } from 'react';
import { useStore } from '../lib/store.js';
import de from './de.js';
import en from './en.js';
import es from './es.js';
import fr from './fr.js';
import hiLatn from './hi-Latn.js';
import hi from './hi.js';
import it from './it.js';
import ja from './ja.js';
import pt from './pt.js';

/** Keyed by the same codes as SPOKEN in shared/languages.js. */
export const LOCALES = { en, es, fr, de, it, pt, hi, ja, 'hi-Latn': hiLatn };

export function translate(lang, key, values) {
  const text = LOCALES[lang]?.[key] ?? en[key] ?? key;
  if (!values) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name) => (name in values ? String(values[name]) : whole));
}

/** t(key, values) in the language the learner speaks. Components re-render when that language changes. */
export function useT() {
  const lang = useStore((state) => state.profile.speaks);
  return useCallback((key, values) => translate(lang, key, values), [lang]);
}

/** First letter in capitals: several languages write language names in lower case inside a sentence. */
export const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);

const UNITS = { min: 'minute', d: 'day', mo: 'month' };

/**
 * A length of time such as "10 min", "3 days" or "2 mths", written by the browser in the
 * learner's language with the right plural. `unit` is 'min' | 'd' | 'mo' (see lib/srs.js).
 */
export function duration(lang, count, unit) {
  const locale = lang === 'hi-Latn' ? 'en' : lang; // Hinglish writes units the English way
  try {
    return new Intl.NumberFormat(locale, { style: 'unit', unit: UNITS[unit], unitDisplay: 'short' }).format(count);
  } catch {
    return `${count} ${unit}`; // a very old browser without unit formatting
  }
}

const SCALE = { K: 1e3, M: 1e6, B: 1e9 };

/**
 * A rounded figure as the data files write it ("560M+", "1.4B", "21"), written by the browser
 * in the learner's language: "560 Mio.+" in German, "5.6億+" in Japanese. "B" for a thousand
 * million is English; elsewhere it reads as a million million.
 */
export function figure(lang, text) {
  const parts = /^([\d.]+)([KMB]?)(\+?)$/.exec(String(text));
  if (!parts) return String(text);
  const locale = lang === 'hi-Latn' ? 'en' : lang;
  try {
    return new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 3 }).format(Number(parts[1]) * (SCALE[parts[2]] ?? 1)) + parts[3];
  } catch {
    return String(text); // a very old browser without compact numbers
  }
}

/** Which message to show for a failed request (see lib/api.js). */
export function errorKey(error) {
  const status = error?.status;
  if (error?.code === 'bad_key') return 'error.badKey';
  if (status === 0) return 'error.offline';
  if (status === 429) return 'error.busy';
  if (status === 503) return 'error.needsModel';
  if (status === 502 || status === 504) return 'error.model';
  return 'error.generic';
}
