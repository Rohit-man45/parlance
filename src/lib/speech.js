/**
 * Speaking and listening.
 *
 *   speak(text, locale)      plays a phrase and resolves when it has finished
 *   speakSequence(parts)     plays several phrases one after another
 *   listen(locale, handlers) speech recognition (Chrome, Edge, Safari)
 *
 * Phrases are spoken by the server's neural voice when one is configured
 * (see server/tts.js). Otherwise the browser's own voices are used, picking
 * the most natural installed voice for the language (voices.js) unless the
 * learner chose a specific one.
 */
import { useSyncExternalStore } from 'react';
import { authHeaders } from './api.js';
import { qualityOf, rankVoices } from './voices.js';

const synth = (() => {
  try {
    return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
  } catch {
    return null;
  }
})();
const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export const canListen = Boolean(Recognition);

const PREFS_KEY = 'parlance:voice:v2';
let prefs = { byLang: {}, rate: 0.94 };
try {
  const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY));
  if (saved && typeof saved === 'object') prefs = { ...prefs, ...saved, byLang: { ...saved.byLang } };
} catch {
  /* storage unavailable */
}

let neural = false; // true once the server reports a voice model
let voices = [];
let speaking = null; // id of the phrase being spoken now
let run = 0; // bumped whenever speech starts or stops, so a stale callback knows it was replaced
let sequence = 0; // bumped whenever a sequence is started or cancelled
let audio = null;
let version = 0;
const clips = new Map(); // phrase -> object URL of a neural clip already downloaded
const listeners = new Set();

const emit = () => {
  version += 1;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

function savePrefs(next) {
  prefs = next;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* storage unavailable */
  }
  emit();
}

if (synth) {
  const refresh = () => {
    voices = synth.getVoices();
    emit();
  };
  refresh();
  synth.addEventListener?.('voiceschanged', refresh); // most browsers load voices asynchronously
}

/** Called once the server has said which kind of voice is available. */
export function setNeuralVoice(enabled) {
  neural = Boolean(enabled);
  emit();
}

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;
const baseOf = (locale) => String(locale || 'en').split('-')[0].toLowerCase();

export function voiceOptions(locale) {
  return rankVoices(voices, locale, online()).map(({ voice, score }) => ({
    uri: voice.voiceURI,
    name: voice.name,
    quality: qualityOf(score),
  }));
}

function chosenEntry(locale) {
  const ranked = rankVoices(voices, locale, online());
  const wanted = prefs.byLang[baseOf(locale)];
  return ranked.find((entry) => entry.voice.voiceURI === wanted) ?? ranked[0] ?? null;
}

export function setVoiceFor(locale, uri) {
  savePrefs({ ...prefs, byLang: { ...prefs.byLang, [baseOf(locale)]: uri } });
}

export function setSpeechRate(rate) {
  savePrefs({ ...prefs, rate: Math.min(1.25, Math.max(0.65, Number(rate) || 0.94)) });
}

/** Which voice a phrase in this language will be spoken with: { kind, name, uri, rate, options }. */
export function voiceInfo(locale) {
  const options = voiceOptions(locale);
  if (neural) return { kind: 'neural', name: '', uri: '', rate: prefs.rate, options };
  const best = chosenEntry(locale);
  return best
    ? { kind: qualityOf(best.score), name: best.voice.name, uri: best.voice.voiceURI, rate: prefs.rate, options }
    : { kind: 'none', name: '', uri: '', rate: prefs.rate, options };
}

export function useVoiceInfo(locale) {
  useSyncExternalStore(subscribe, () => version);
  return voiceInfo(locale);
}

/** The id of the phrase being spoken, or null. Components use it to highlight the line and animate the sphere. */
export const useSpeaking = () => useSyncExternalStore(subscribe, () => speaking);

function setSpeaking(id) {
  if (speaking === id) return;
  speaking = id;
  emit();
}

function halt() {
  run += 1;
  synth?.cancel();
  if (audio) {
    audio.onended = audio.onpause = audio.onerror = null;
    audio.pause();
    audio = null;
  }
}

async function playClip(text, slow, mine) {
  let url = clips.get(text);
  if (!url) {
    const res = await fetch('/api/speak', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ text }) });
    if (res.status === 404) neural = false; // no voice model after all: stop asking
    if (!res.ok) throw new Error('no clip');
    url = URL.createObjectURL(await res.blob());
    clips.set(text, url);
  }
  if (mine !== run) return;
  const clip = new Audio(url);
  clip.playbackRate = slow ? 0.72 : prefs.rate; // browsers preserve pitch when changing playbackRate
  audio = clip;
  await new Promise((resolve, reject) => {
    clip.onended = resolve;
    clip.onpause = resolve;
    clip.onerror = reject;
    clip.play().catch(reject);
  });
}

function playBrowser(text, locale, slow, mine) {
  return new Promise((resolve) => {
    if (!synth) return resolve();
    let settled = false;
    let guard;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      resolve();
    };
    // Chrome can drop an utterance queued in the same tick as cancel(), so start on the next one.
    setTimeout(() => {
      if (mine !== run) return finish();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = locale;
      utterance.rate = slow ? 0.62 : prefs.rate;
      const voice = chosenEntry(locale)?.voice;
      if (voice) utterance.voice = voice;
      utterance.onend = finish;
      utterance.onerror = finish;
      // Headless browsers without voices never fire onend; resolve cleanly so sequences never hang.
      // Give slow speech and compact scripts (Japanese, Hindi) generous room so real voices never cut off.
      guard = setTimeout(finish, Math.max(slow ? 3600 : 2200, text.length * (slow ? 280 : 180)));
      synth.speak(utterance);
      synth.resume();
    }, 60);
  });
}

async function say(text, locale, { slow = false, id = text, keep = false } = {}) {
  halt();
  if (!text) return;
  const mine = run;
  setSpeaking(id);
  try {
    if (neural) {
      try {
        return await playClip(text, slow, mine);
      } catch {
        /* fall back to the browser voice below */
      }
    }
    if (mine === run) await playBrowser(text, locale, slow, mine);
  } finally {
    if (mine === run && !keep) setSpeaking(null);
  }
}

/** Speaks one phrase. `id` is what useSpeaking() reports while it plays. */
export function speak(text, locale, options) {
  sequence += 1; // a single phrase replaces any sequence that was playing
  return say(text, locale, options);
}

/** Speaks [{ text, id }] in order with a short pause between them. Stops if anything else is spoken. */
export async function speakSequence(parts, locale) {
  const mine = ++sequence;
  try {
    for (let i = 0; i < parts.length; i++) {
      if (mine !== sequence) return;
      const part = parts[i];
      const more = i < parts.length - 1;
      await say(part.text, part.locale ?? locale, { id: part.id, keep: more });
      if (mine !== sequence) return;
      if (more) {
        setSpeaking('seq:pause');
        await new Promise((resolve) => setTimeout(resolve, 380));
      }
    }
  } finally {
    if (mine === sequence) setSpeaking(null);
  }
}

export function stopSpeaking() {
  sequence += 1;
  halt();
  setSpeaking(null);
}

/* ---------- Listening ---------- */

/** What can go wrong, as a code. The page shows the sentence for it: "mic.<code>" in src/i18n. */
const MIC_ERRORS = {
  'not-allowed': 'blocked',
  'service-not-allowed': 'blocked',
  'audio-capture': 'none',
  network: 'network',
  'language-not-supported': 'language',
};

/**
 * Starts listening in the given language. Returns a function that stops it.
 * onText receives (transcript, isFinal); onError receives one of the codes
 * blocked | none | network | language | unsupported | busy | unclear.
 */
export function listen(locale, { onText, onEnd, onError, continuous = false }) {
  if (!Recognition) {
    onError?.('unsupported');
    onEnd?.('');
    return () => {};
  }
  stopSpeaking(); // otherwise the microphone hears the tutor
  const recognition = new Recognition();
  recognition.lang = locale;
  recognition.interimResults = true;
  recognition.continuous = Boolean(continuous);
  let latest = '';
  recognition.onresult = (event) => {
    latest = Array.from(event.results, (result) => result[0].transcript).join(' ').trim();
    const last = event.results[event.results.length - 1];
    onText?.(latest, Boolean(last?.isFinal));
  };
  recognition.onerror = (event) => {
    if (event.error !== 'aborted' && event.error !== 'no-speech') onError?.(MIC_ERRORS[event.error] ?? 'unclear');
  };
  recognition.onend = () => onEnd?.(latest);
  try {
    recognition.start();
  } catch {
    onError?.('busy');
    onEnd?.('');
  }
  return () => recognition.stop();
}
