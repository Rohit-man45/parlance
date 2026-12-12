/**
 * Choosing a browser voice (pure functions, no browser APIs).
 *
 * A browser lists several voices per language, and the first is often the
 * oldest and most robotic. The name is the only quality signal available, so
 * voices are scored by the families known to sound natural.
 */
const GOOD = [
  [/natural|neural/i, 100], // Microsoft "Online (Natural)" voices in Edge
  [/online/i, 70],
  [/^google/i, 60], // Chrome's network voices
  [/premium|enhanced/i, 55], // downloadable Apple voices
  [/siri/i, 40],
];
const BAD = [
  [/e-?speak/i, -80], // the formant synthesiser shipped with Linux
  [/compact/i, -25],
  [/\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox)\b/i, -90], // macOS novelty voices
];

const tagOf = (voice) => voice.lang.replace('_', '-').toLowerCase();

/** Higher is better. -Infinity means the voice speaks another language. */
export function scoreVoice(voice, locale, online = true) {
  const tag = tagOf(voice);
  const wanted = locale.toLowerCase();
  if (tag.split('-')[0] !== wanted.split('-')[0]) return -Infinity;
  let score = tag === wanted ? 12 : 0;
  const good = GOOD.find(([pattern]) => pattern.test(voice.name));
  if (good) score += good[1];
  for (const [pattern, points] of BAD) if (pattern.test(voice.name)) score += points;
  // Network voices sound better but are silent without a connection.
  if (!voice.localService) score += online ? 6 : -200;
  if (voice.default) score += 2;
  return score;
}

/** Voices for a language, best first: [{ voice, score }]. */
export function rankVoices(voices, locale, online = true) {
  return voices
    .map((voice) => ({ voice, score: scoreVoice(voice, locale, online) }))
    .filter((entry) => entry.score > -Infinity)
    .sort((a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name));
}

export const qualityOf = (score) => (score >= 50 ? 'natural' : score >= 0 ? 'standard' : 'basic');
