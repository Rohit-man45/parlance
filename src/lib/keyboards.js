/**
 * On-screen keyboard layouts for every language Parlance teaches.
 * Hindi and Japanese get full two-layer script keyboards; Latin languages with
 * accents or special letters get a compact accent bar right under the input.
 */
const rows = (...r) => r.map((line) => line.split(' '));
const layer = (label, ...r) => ({ label, rows: rows(...r) });

const FULL = {
  hi: [
    layer('क', 'क ख ग घ च छ ज झ ट ठ ड', 'ढ ण त थ द ध न प फ ब भ', 'म य र ल व श ष स ह क्ष ज्ञ', 'ा ि ी ु ू े ै ो ौ ं ्'),
    layer('अ', 'अ आ इ ई उ ऊ ए ऐ ओ औ ऋ', 'ँ ः ़ ृ ॉ ज़ ड़ ढ़ फ़ ञ ङ', '। ? ! , . ० १ २ ३ ४ ५'),
  ],
  ja: [
    layer('あ', 'あ い う え お か き く け こ さ し', 'す せ そ た ち つ て と な に ぬ ね', 'の は ひ ふ へ ほ ま み む め も や', 'ゆ よ ら り る れ ろ わ を ん ー 、'),
    layer('が', 'が ぎ ぐ げ ご ざ じ ず ぜ ぞ だ ぢ', 'づ で ど ば び ぶ べ ぼ ぱ ぴ ぷ ぺ', 'ぽ ゃ ゅ ょ っ 。 ？ ！ 「 」'),
  ],
};

const ACCENTS = {
  es: 'á é í ó ú ü ñ ¿ ¡',
  fr: 'é è ê ë à â ç î ï ô ù û œ',
  de: 'ä ö ü ß Ä Ö Ü',
  it: 'à è é ì ò ù',
  pt: 'á â ã à ç é ê í ó ô õ ú',
};

/** Returns { layers, full } or null (English needs no extra keys). */
export function keyboardFor(code) {
  if (FULL[code]) return { layers: FULL[code], full: true };
  if (ACCENTS[code]) return { layers: [layer('', ACCENTS[code])], full: false };
  return null;
}

/** True for combining vowel signs / diacritics that look clearer on a dotted circle (◌ा). */
export const isCombiningMark = (ch) => /^\p{M}$/u.test(ch);
