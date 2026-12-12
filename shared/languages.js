/**
 * The languages Parlance teaches.
 *
 * Every lesson and scenario line is written in all of them, so any language can
 * be the one you learn and any other the one you read meanings in.
 *
 * `hello` and `bye` are the first and the last word of the home page: it opens by
 * saying hello in the language you are learning and closes by saying see you soon.
 */
export const LANGUAGES = [
  { code: 'en', name: 'English', native: 'English', locale: 'en-US', hello: 'Hello', bye: 'See you soon' },
  { code: 'es', name: 'Spanish', native: 'Español', locale: 'es-ES', hello: 'Hola', bye: 'Hasta pronto' },
  { code: 'fr', name: 'French', native: 'Français', locale: 'fr-FR', hello: 'Bonjour', bye: 'À bientôt' },
  { code: 'de', name: 'German', native: 'Deutsch', locale: 'de-DE', hello: 'Hallo', bye: 'Bis bald' },
  { code: 'it', name: 'Italian', native: 'Italiano', locale: 'it-IT', hello: 'Ciao', bye: 'A presto' },
  { code: 'pt', name: 'Portuguese', native: 'Português', locale: 'pt-BR', hello: 'Olá', bye: 'Até logo' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', locale: 'hi-IN', hello: 'नमस्ते', bye: 'फिर मिलेंगे' },
  { code: 'ja', name: 'Japanese', native: '日本語', locale: 'ja-JP', hello: 'こんにちは', bye: 'またね' },
];

/**
 * What a learner can choose under "I speak". Hinglish is Hindi written in
 * Latin letters: it reuses the Hindi lines and shows their romanization.
 */
export const SPOKEN = [...LANGUAGES, { code: 'hi-Latn', name: 'Hinglish', native: 'Hinglish', locale: 'hi-IN', bye: 'Phir milenge' }];

/**
 * Three real stages of learning:
 *   A1  Beginner      Start from scratch: sounds, letters, first words, sentences, short paragraphs.
 *   B1  Intermediate  Everyday conversations: café, travel, hotel, doctor, shopping, friends.
 *   C1  Professional  Workplace, interviews, persuasion & natural phrasing (helpful for native speakers too).
 */
export const LEVELS = [
  { id: 'A1', label: 'Beginner', guide: 'Very short sentences, present tense, clear everyday words, patient pacing.' },
  { id: 'B1', label: 'Intermediate', guide: 'Natural everyday conversations, common tenses, useful real-life phrasing.' },
  { id: 'C1', label: 'Professional', guide: 'Clear, concise, persuasive phrasing for work, interviews and nuanced discussion, including polish for fluent and native speakers.' },
];

export const DEFAULT_PROFILE = { speaks: 'en', learns: 'es', level: 'A1' };

export const languageByCode = (code) => SPOKEN.find((l) => l.code === code) ?? LANGUAGES[0];
export const levelById = (id) => LEVELS.find((l) => l.id === id) ?? LEVELS[0];

/**
 * One line in one language: { text, roman }.
 * Latin-script languages are stored as a string; Hindi and Japanese as
 * [text, romanization], so learners can read them before they know the script.
 */
export function lineIn(line, code) {
  if (code === 'hi-Latn') return { text: Array.isArray(line.hi) ? line.hi[1] : '', roman: '' };
  const value = line[code];
  if (Array.isArray(value)) return { text: value[0], roman: value[1] ?? '' };
  return { text: value ?? '', roman: '' };
}
