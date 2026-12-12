/**
 * The course notes: short explanations of the things beginners ask about
 * most, kept as fixed text in this file. The tutor is given the ones that fit
 * a question (retrieve.js) and answers from them, so the same question gets
 * the same facts whichever model is connected.
 *
 * The notes were drafted with an AI model and read through once. No native
 * speaker has reviewed them.
 *
 * A note is { id, lang, title, keys, text }.
 *   - lang is the language being learned.
 *   - title is shown to learners of any interface language, so it is written in
 *     the language being learned: the terms the note is about, joined with ' · '.
 *   - keys are the words that bring the note up: the forms a question or a
 *     phrase about the topic would contain, and a few English terms a learner
 *     would use. A word that is common in ordinary English questions ("a",
 *     "do", "no", "I") is never a key, even where it is the very word the
 *     note explains: it would bring the note up for every question.
 *   - text is plain English on one line, with one or two examples.
 *
 * Bump NOTES_VERSION when a note changes: kept answers are stored under it
 * (tutor.js), and the eval report prints it.
 */
export const NOTES_VERSION = '2026-12-02.1';

export const NOTES = [
  /* ---------- Spanish ---------- */
  {
    id: 'es-ser-estar',
    lang: 'es',
    title: 'ser · estar',
    keys: ['ser', 'estar', 'soy', 'estoy', 'es', 'está', 'eres', 'estás', 'somos', 'están', 'to be'],
    text: "Spanish has two verbs for 'to be'. Ser says what something is: identity, origin, profession, the time (Soy profesora. Son las tres.). Estar says how or where it is right now: states, feelings, location (Estoy cansada. El baño está allí.). Where something is located takes estar.",
  },
  {
    id: 'es-el-la',
    lang: 'es',
    title: 'el · la · un · una',
    keys: ['el', 'la', 'un', 'una', 'los', 'las', 'gender', 'masculine', 'feminine', 'article', 'articles'],
    text: 'Every Spanish noun is masculine or feminine. Masculine nouns take el and un, feminine nouns take la and una (el libro, la mesa). Most nouns ending in -o are masculine and most ending in -a are feminine, with common exceptions: el día, el problema, la mano. The plurals are los and las.',
  },
  {
    id: 'es-tu-usted',
    lang: 'es',
    title: 'tú · usted',
    keys: ['tú', 'usted', 'ustedes', 'vosotros', 'formal', 'informal', 'polite', 'politeness', 'respect'],
    text: "Tú is the informal 'you' for friends, family, children and people your own age. Usted is the polite 'you' for strangers, older people and formal situations, and it takes the verb form of he and she: ¿Cómo estás? (tú), ¿Cómo está usted? When unsure, start with usted.",
  },
  {
    id: 'es-por-para',
    lang: 'es',
    title: 'por · para',
    keys: ['por', 'para', 'purpose', 'reason', 'destination', 'deadline', 'exchange'],
    text: 'Por looks back at the cause or the way: reason, exchange, duration, movement through a place (Gracias por tu ayuda. Paseo por el parque.). Para looks ahead to the goal: purpose, recipient, destination, deadline (Este regalo es para ti. Estudio para aprender.).',
  },
  {
    id: 'es-question-marks',
    lang: 'es',
    title: '¿ ? · ¡ !',
    keys: ['question mark', 'question marks', 'exclamation', 'upside down', 'inverted', 'punctuation', 'signos'],
    text: 'Written Spanish opens a question with ¿ and an exclamation with ¡, and closes them with ? and !: ¿Dónde está el baño? ¡Qué bien! The opening mark goes where the question or exclamation begins, which can be in the middle of a sentence: Hola, ¿cómo estás?',
  },
  {
    id: 'es-pronunciation',
    lang: 'es',
    title: 'ñ · rr · h · j',
    keys: ['ñ', 'rr', 'j', 'silent h', 'jota', 'tilde', 'pronunciation', 'pronounce', 'sound', 'sounds'],
    text: 'Ñ sounds like the ny in canyon (año, mañana). The letter h is always silent (hola, hora). J is a rough h made at the back of the throat (jamón, trabajo). Rr, and r at the start of a word, is rolled with several taps of the tongue (perro, rojo).',
  },

  /* ---------- French ---------- */
  {
    id: 'fr-tu-vous',
    lang: 'fr',
    title: 'tu · vous',
    keys: ['tu', 'vous', 'tutoyer', 'vouvoyer', 'formal', 'informal', 'polite', 'politeness', 'respect'],
    text: "Tu is the informal 'you' for one friend, family member or child. Vous is the polite 'you' for a stranger, an older person or anyone in a formal setting, and it is also the plural 'you' for any group: Tu es prêt ? Vous êtes prêt ? When unsure, say vous.",
  },
  {
    id: 'fr-le-la',
    lang: 'fr',
    title: 'le · la · un · une',
    keys: ['le', 'la', 'un', 'une', 'les', 'des', 'gender', 'masculine', 'feminine', 'article', 'articles'],
    text: "Every French noun is masculine or feminine. Masculine nouns take le and un, feminine nouns take la and une (le livre, la table). Before a vowel sound le and la become l' (l'ami, l'école). The plural is les for both. Learn each noun together with its article.",
  },
  {
    id: 'fr-ne-pas',
    lang: 'fr',
    title: 'ne · pas',
    keys: ['ne', 'pas', 'ne pas', 'jamais', 'rien', 'negation', 'negative', 'negatives'],
    text: "To make a sentence negative, put ne before the verb and pas after it: Je ne sais pas. Ne becomes n' before a vowel: Je n'ai pas faim. In everyday speech the ne is often dropped (Je sais pas), but it is kept in writing.",
  },
  {
    id: 'fr-est-ce-que',
    lang: 'fr',
    title: 'est-ce que',
    keys: ['est-ce que', "qu'est-ce que", 'est-ce', 'questions', 'ask a question', 'inversion', 'intonation'],
    text: "There are three ways to ask a yes/no question. Raise your voice at the end: Tu viens ? Put est-ce que in front of the sentence: Est-ce que tu viens ? Or, more formally, swap the verb and the subject: Viens-tu ? Est-ce que becomes est-ce qu' before a vowel.",
  },
  {
    id: 'fr-silent-letters',
    lang: 'fr',
    title: 'lettres muettes · liaison',
    keys: ['liaison', 'silent', 'final letter', 'final letters', 'last letter', 'muet', 'muette', 'pronunciation', 'pronounce'],
    text: 'A final consonant is usually silent in French: petit, vous, grand, Paris. A final e without an accent is silent too (table). The letters c, r, f and l at the end are often pronounced (avec, bonjour, neuf, hôtel). In liaison a normally silent final consonant is sounded before a vowel: in vous avez the s is heard as a z.',
  },
  {
    id: 'fr-etre-avoir',
    lang: 'fr',
    title: 'être · avoir',
    keys: ['être', 'avoir', 'suis', "j'ai", 'sommes', 'avons', 'to be', 'to have', 'hungry', 'years old'],
    text: "Être means 'to be' and avoir means 'to have': je suis, tu es, il est; j'ai, tu as, il a. French uses avoir where English uses 'to be' for age, hunger, thirst, heat and cold: J'ai vingt ans. J'ai faim. J'ai froid.",
  },

  /* ---------- German ---------- */
  {
    id: 'de-der-die-das',
    lang: 'de',
    title: 'der · die · das',
    keys: ['der', 'die', 'das', 'ein', 'eine', 'gender', 'masculine', 'feminine', 'neuter', 'article', 'articles'],
    text: "Every German noun has one of three genders, shown by its article: der (masculine), die (feminine), das (neuter): der Tisch, die Lampe, das Buch. The gender often cannot be guessed, so learn each noun with its article. All plurals take die: die Bücher. 'A' is ein for der and das nouns and eine for die nouns.",
  },
  {
    id: 'de-du-sie',
    lang: 'de',
    title: 'du · Sie',
    keys: ['du', 'sie', 'ihr', 'duzen', 'siezen', 'formal', 'informal', 'polite', 'politeness', 'respect'],
    text: "Du is the informal 'you' for friends, family and children. Sie, always written with a capital S, is the polite 'you' for strangers, officials and most people at work, and it takes the verb form of 'they': Wie heißt du? Wie heißen Sie? When unsure, say Sie.",
  },
  {
    id: 'de-nicht-kein',
    lang: 'de',
    title: 'nicht · kein',
    keys: ['nicht', 'kein', 'keine', 'keinen', 'negation', 'negative', 'negatives'],
    text: 'Kein negates a noun that would have ein or no article: Ich habe kein Auto. Ich habe keine Zeit. Nicht negates everything else: verbs, adjectives, and nouns with der, die, das or a possessive: Ich komme nicht. Das ist nicht gut. Das ist nicht mein Auto.',
  },
  {
    id: 'de-verb-second',
    lang: 'de',
    title: 'Verb an zweiter Stelle',
    keys: ['word order', 'verb second', 'second position', 'verb position', 'order of words', 'sentence order', 'satzbau', 'wortstellung'],
    text: 'In a German statement the conjugated verb is always the second element. If something other than the subject comes first, the subject moves behind the verb: Ich gehe heute ins Kino. Heute gehe ich ins Kino. In a yes/no question the verb comes first: Gehst du ins Kino?',
  },
  {
    id: 'de-accusative',
    lang: 'de',
    title: 'der → den · ein → einen',
    keys: ['den', 'einen', 'accusative', 'akkusativ', 'direct object', 'object', 'case', 'cases'],
    text: 'The direct object of a verb is in the accusative case. Only the masculine article changes: der becomes den and ein becomes einen. Feminine, neuter and plural stay the same: Der Kaffee ist heiß, but Ich möchte einen Kaffee. Ich sehe den Mann, die Frau, das Kind.',
  },
  {
    id: 'de-umlauts',
    lang: 'de',
    title: 'ä · ö · ü · ß',
    keys: ['umlaut', 'umlauts', 'ß', 'eszett', 'sharp s', 'scharfes s', 'dots', 'ae', 'oe', 'ue', 'pronunciation', 'pronounce'],
    text: 'Ä, ö and ü are sounds of their own, not decoration: schon means already and schön means beautiful. Ä is close to the e in bed; for ö and ü say e and i with rounded lips. ß (Eszett) is a voiceless s, as in Straße. On a keyboard without these letters, write ae, oe, ue and ss.',
  },

  /* ---------- Italian ---------- */
  {
    id: 'it-tu-lei',
    lang: 'it',
    title: 'tu · Lei',
    keys: ['tu', 'lei', 'voi', 'dare del tu', 'formal', 'informal', 'polite', 'politeness', 'respect'],
    text: "Tu is the informal 'you' for friends, family, children and people your own age. Lei is the polite 'you' for strangers, older people and formal situations, for a man or a woman, and it takes the verb form of he and she: Come stai? (tu), Come sta? (Lei). When unsure, use Lei.",
  },
  {
    id: 'it-il-lo-la',
    lang: 'it',
    title: 'il · lo · la',
    keys: ['il', 'lo', 'la', 'gli', 'le', 'uno', 'una', 'gender', 'masculine', 'feminine', 'article', 'articles'],
    text: "The word for 'the' depends on the gender and on how the noun begins. Masculine: il before most consonants (il libro), lo before s + consonant, z, gn, ps (lo studente, lo zaino), l' before a vowel (l'amico). Feminine: la, or l' before a vowel (la casa, l'amica). Plurals: i (from il), gli (from lo and masculine l'), le (feminine).",
  },
  {
    id: 'it-c-g',
    lang: 'it',
    title: 'c · g · ch · gh',
    keys: ['c', 'g', 'ch', 'gh', 'ce', 'ci', 'ge', 'gi', 'hard', 'soft', 'pronunciation', 'pronounce', 'sound', 'sounds'],
    text: 'Before e and i, c sounds like the ch in church and g like the j in jam: cena, ciao, gelato, giorno. Before a, o and u they are hard, like k and the g in go: casa, gatto. An h keeps them hard before e and i: che, chi, spaghetti. An i makes them soft before a, o and u and is not itself heard: ciao, giorno.',
  },
  {
    id: 'it-essere-avere',
    lang: 'it',
    title: 'essere · avere',
    keys: ['essere', 'avere', 'sono', 'ho', 'sei', 'hai', 'siamo', 'abbiamo', 'to be', 'to have', 'hungry', 'years old'],
    text: "Essere means 'to be' and avere means 'to have': io sono, tu sei, lui è; io ho, tu hai, lui ha. The h in ho, hai, ha is silent. Italian uses avere where English uses 'to be' for age, hunger, thirst, heat and cold: Ho vent'anni. Ho fame. Ho freddo.",
  },
  {
    id: 'it-subject-pronoun',
    lang: 'it',
    title: 'io · tu · lui · lei',
    keys: ['io', 'lui', 'noi', 'loro', 'subject pronoun', 'subject pronouns', 'pronoun', 'pronouns', 'drop', 'omit', 'leave out'],
    text: "Italian usually leaves out the subject pronoun, because the verb ending already shows who is meant: Parlo italiano means 'I speak Italian', Parli means 'you speak'. Add io, tu, lui, lei, noi, voi or loro only for emphasis or contrast: Io pago, tu guidi.",
  },
  {
    id: 'it-double-consonants',
    lang: 'it',
    title: 'consonanti doppie',
    keys: ['double', 'doppia', 'doppie', 'double consonant', 'double consonants', 'double letters', 'nn', 'tt'],
    text: 'A double consonant is held clearly longer than a single one, and the difference changes the meaning: pala (shovel) and palla (ball), nono (ninth) and nonno (grandfather), caro (dear) and carro (cart). The vowel before a double consonant is short.',
  },

  /* ---------- Portuguese ---------- */
  {
    id: 'pt-ser-estar',
    lang: 'pt',
    title: 'ser · estar',
    keys: ['ser', 'estar', 'sou', 'estou', 'está', 'somos', 'estamos', 'estão', 'to be'],
    text: "Portuguese has two verbs for 'to be'. Ser says what something is: identity, origin, profession, lasting traits (Sou brasileira. Ele é médico.). Estar says how or where something is for now: states, feelings, the weather, where a person or a movable thing is (Estou cansado. O café está frio.).",
  },
  {
    id: 'pt-voce-tu',
    lang: 'pt',
    title: 'você · tu',
    keys: ['você', 'tu', 'vocês', 'senhor', 'senhora', 'formal', 'informal', 'polite', 'politeness', 'brazil', 'portugal'],
    text: "In Brazil você is the everyday 'you' for almost everyone and takes the verb form of he and she: Você fala inglês? In Portugal tu is the informal 'you' for friends and family (Tu falas inglês?), and você is more distant. To be polite in either country, say o senhor to a man and a senhora to a woman.",
  },
  {
    id: 'pt-nasal',
    lang: 'pt',
    title: 'ão · ãe · õe',
    keys: ['ão', 'ãe', 'õe', 'não', 'pão', 'mãe', 'nasal', 'tilde', 'til', 'pronunciation', 'pronounce', 'sound', 'sounds'],
    text: 'A tilde over a vowel makes it nasal: part of the air goes through the nose. Ão is roughly "owng" without the g (não, pão), ãe is roughly "eye" said through the nose (mãe), õe roughly "oy" said through the nose (limões). A vowel before m or n at the end of a syllable is nasal too: bom, sim, canto.',
  },
  {
    id: 'pt-o-a',
    lang: 'pt',
    title: 'o · a · um · uma',
    keys: ['um', 'uma', 'os', 'o or a', 'o and a', 'gender', 'masculine', 'feminine', 'article', 'articles'],
    text: 'Every Portuguese noun is masculine or feminine. Masculine nouns take o and um, feminine nouns take a and uma (o livro, a casa). Most nouns ending in -o are masculine and most ending in -a are feminine, with exceptions such as o dia and o problema. The plurals are os and as, and adjectives agree: o carro novo, a casa nova.',
  },
  {
    id: 'pt-obrigado',
    lang: 'pt',
    title: 'obrigado · obrigada',
    keys: ['obrigado', 'obrigada', 'de nada', 'thank you', 'thanks', 'thank', 'gender'],
    text: "'Thank you' agrees with the person who says it, not with the person thanked: a man says obrigado, a woman says obrigada. Muito obrigado or muito obrigada is 'thank you very much'. The usual reply is de nada.",
  },
  {
    id: 'pt-contractions',
    lang: 'pt',
    title: 'no · na · do · da',
    keys: ['na', 'da', 'nos', 'nas', 'dos', 'das', 'num', 'numa', 'pelo', 'pela', 'contraction', 'contractions'],
    text: 'The prepositions em, de, a and por join the article that follows. Em + o, a gives no, na (no Brasil, na escola). De + o, a gives do, da (o livro do João, a casa da Ana). A + o gives ao, and a + a gives à. Por + o, a gives pelo, pela. The plurals add s: nos, nas, dos, das.',
  },

  /* ---------- Hindi ---------- */
  {
    id: 'hi-aap-tum-tu',
    lang: 'hi',
    title: 'आप · तुम · तू',
    keys: ['आप', 'तुम', 'तू', 'aap', 'tum', 'tu', 'formal', 'informal', 'polite', 'politeness', 'respect'],
    text: "Hindi has three words for 'you'. आप (aap) is polite: for strangers, elders and anyone you respect. तुम (tum) is familiar: for friends and people your own age. तू (tu) is intimate and can sound rude outside the closest family and friends. The verb changes with each: आप कैसे हैं? (Aap kaise hain?), तुम कैसे हो? (Tum kaise ho?). When unsure, say आप.",
  },
  {
    id: 'hi-postpositions',
    lang: 'hi',
    title: 'में · पर · को',
    keys: ['में', 'पर', 'को', 'mein', 'par', 'ko', 'postposition', 'postpositions', 'preposition', 'prepositions'],
    text: "Hindi has postpositions: they come after the noun, not before it. में (mein) is 'in', पर (par) is 'on' or 'at', को (ko) is 'to' and also marks a particular person as the object: घर में (ghar mein) 'in the house', मेज़ पर (mez par) 'on the table', राम को (Raam ko) 'to Ram'.",
  },
  {
    id: 'hi-hai-hain',
    lang: 'hi',
    title: 'है · हैं · हूँ',
    keys: ['है', 'हैं', 'हूँ', 'hai', 'hain', 'hoon', 'hun', 'to be'],
    text: "The verb 'to be' comes at the end of the sentence and changes with the subject: मैं हूँ (main hoon) 'I am', तुम हो (tum ho) 'you are', वह है (vah hai) 'he, she or it is', हम हैं (ham hain) 'we are'. The plural हैं (hain) is also used for one person as a sign of respect: आप कैसे हैं? (Aap kaise hain?).",
  },
  {
    id: 'hi-verb-gender',
    lang: 'hi',
    title: 'करता · करती',
    keys: ['करता', 'करती', 'ता हूँ', 'ती हूँ', 'karta', 'karti', 'gender', 'masculine', 'feminine', 'male', 'female'],
    text: "In the present tense the verb agrees with the gender of its subject, so an 'I' sentence depends on who is speaking. A man says मैं करता हूँ (main karta hoon) 'I do', a woman says मैं करती हूँ (main karti hoon). The same holds for 'you': तुम क्या करते हो? (Tum kya karte ho?) to a man, तुम क्या करती हो? (Tum kya karti ho?) to a woman.",
  },
  {
    id: 'hi-word-order',
    lang: 'hi',
    title: 'क्रिया अंत में',
    keys: ['word order', 'verb last', 'verb at the end', 'verb position', 'order of words', 'sentence order', 'sov'],
    text: "The usual order in Hindi is subject, object, verb: the verb comes last. मैं चाय पीता हूँ (main chai peeta hoon) is word for word 'I tea drink'. A question word usually stays just before the verb: आप क्या चाहते हैं? (Aap kya chahte hain?) 'What do you want?'",
  },
  {
    id: 'hi-nahin',
    lang: 'hi',
    title: 'नहीं · मत',
    keys: ['नहीं', 'nahin', 'nahi', 'negation', 'negative', 'negatives'],
    text: "To make a sentence negative, put नहीं (nahin) just before the verb: मैं नहीं जानता (main nahin jaanta) 'I do not know'. In the present tense the final है is often dropped after नहीं. To tell someone not to do something, use मत (mat): मत जाओ (mat jao) 'do not go'.",
  },
  {
    id: 'hi-ji',
    lang: 'hi',
    title: 'जी',
    keys: ['जी', 'ji', 'ji haan', 'ji nahin', 'honorific', 'polite', 'politeness', 'respect'],
    text: "जी (ji) adds respect. After a name or a title it works like Mr or Ms: शर्मा जी (Sharma ji), डॉक्टर जी (doctor ji). With yes and no it makes the answer polite: जी हाँ (ji haan) 'yes', जी नहीं (ji nahin) 'no'. On its own, जी? means 'yes?' or 'pardon?'",
  },

  /* ---------- Japanese ---------- */
  {
    id: 'ja-wa-ga',
    lang: 'ja',
    title: 'は · が',
    keys: ['は', 'が', 'wa', 'ga', 'particle', 'particles', 'topic', 'subject'],
    text: "は (wa) marks the topic: what the sentence is about, often something already known. が (ga) marks the subject when it is new information or the answer to a question. 私は学生です (Watashi wa gakusei desu) 'I am a student'. 誰が来ますか (Dare ga kimasu ka) 'Who is coming?' 田中さんが来ます (Tanaka-san ga kimasu) 'Tanaka is coming'. As a particle は is read wa, not ha.",
  },
  {
    id: 'ja-desu-masu',
    lang: 'ja',
    title: 'です · ます',
    keys: ['です', 'ます', 'desu', 'masu', 'polite form', 'polite', 'politeness', 'formal', 'casual'],
    text: "です (desu) and ます (masu) make a sentence polite: the style to use with strangers, staff and people older than you. です follows nouns and adjectives: 学生です (Gakusei desu) 'I am a student'. ます is the polite verb ending: 食べます (tabemasu) 'I eat'. The plain forms だ (da) and 食べる (taberu) are for friends and family.",
  },
  {
    id: 'ja-word-order',
    lang: 'ja',
    title: '動詞は最後',
    keys: ['語順', 'word order', 'verb last', 'verb at the end', 'verb position', 'order of words', 'sentence order', 'sov'],
    text: "The verb comes at the end of a Japanese sentence, and particles show what each word does: 私は水を飲みます (Watashi wa mizu o nomimasu) is word for word 'I water drink'. A question keeps the same order and adds か (ka) at the end: 水を飲みますか (Mizu o nomimasu ka) 'Do you drink water?'",
  },
  {
    id: 'ja-scripts',
    lang: 'ja',
    title: 'ひらがな · カタカナ · 漢字',
    keys: ['ひらがな', 'カタカナ', '漢字', 'hiragana', 'katakana', 'kanji', 'kana', 'script', 'scripts', 'alphabet', 'alphabets', 'writing system'],
    text: "Japanese is written with three scripts together. Hiragana (ひらがな) spells grammar endings, particles and many native words. Katakana (カタカナ) spells words borrowed from other languages and foreign names, such as コーヒー (kōhī) 'coffee'. Kanji (漢字) are characters of Chinese origin, used for most nouns and for the stems of verbs and adjectives.",
  },
  {
    id: 'ja-san',
    lang: 'ja',
    title: 'さん',
    keys: ['さん', 'san', 'sama', 'kun', 'chan', 'honorific', 'honorifics', 'mr', 'mrs', 'respect'],
    text: "さん (san) is added after someone's name to show respect, for men and women alike, after a family name or a given name: 田中さん (Tanaka-san). Never add さん to your own name. It also follows some jobs and roles: お医者さん (oisha-san) 'doctor'.",
  },
  {
    id: 'ja-sumimasen',
    lang: 'ja',
    title: 'すみません',
    keys: ['すみません', 'ごめんなさい', 'sumimasen', 'gomen', 'gomennasai', 'excuse me', 'sorry', 'apologize', 'apology'],
    text: "すみません (sumimasen) does three jobs: 'excuse me' to get someone's attention, 'sorry' for a small trouble, and a humble 'thank you' when someone has gone out of their way for you. ごめんなさい (gomen nasai) is a plain 'I am sorry', used more with people you know.",
  },
  {
    id: 'ja-drop-subject',
    lang: 'ja',
    title: '私 · あなた',
    keys: ['私', 'あなた', 'watashi', 'anata', 'subject', 'pronoun', 'pronouns', 'drop', 'omit', 'leave out'],
    text: "Japanese leaves out the subject when it is clear from the situation. 学生です (Gakusei desu) can mean 'I am a student', and 行きますか (Ikimasu ka) 'Are you going?' Repeating 私 (watashi) in every sentence sounds unnatural, and あなた (anata) is avoided: use the person's name with さん (san) instead.",
  },

  /* ---------- English ---------- */
  {
    id: 'en-a-an-the',
    lang: 'en',
    title: 'a · an · the',
    keys: ['an', 'a or an', 'a and an', 'the or a', 'a or the', 'article', 'articles', 'definite', 'indefinite'],
    text: 'Use a or an for one thing that is new to the listener or not a particular one: a book, an apple. An comes before a vowel sound, whatever the letter: an hour, a university. Use the when both people know which one is meant: Close the door. I saw a film; the film was long. Things in general take no article: I like music.',
  },
  {
    id: 'en-do-does',
    lang: 'en',
    title: 'do · does',
    keys: ['does', "doesn't", "don't", 'did', 'do or does', 'do and does', 'auxiliary', 'negative', 'negatives'],
    text: "Questions and negatives in the present simple need the helper do: Do you like tea? I do not (don't) like tea. With he, she and it the helper is does, and the main verb loses its -s: Does she work here? She does not (doesn't) work here. The verb be needs no helper: Are you ready? In the past the helper is did: Did you see it?",
  },
  {
    id: 'en-present',
    lang: 'en',
    title: 'I work · I am working',
    keys: ['present simple', 'present continuous', 'present progressive', 'simple or continuous', 'continuous', 'progressive', 'ing', 'right now', 'habit', 'habits'],
    text: 'The present simple is for habits, facts and things that are generally true: I work in a bank. She drinks coffee every day. The present continuous (am, is, are + -ing) is for something happening now or around now: I am working at home today. Verbs of state such as know, like and want normally stay simple: I know him.',
  },
  {
    id: 'en-could-would',
    lang: 'en',
    title: 'could · would',
    keys: ['could', 'would', 'could you', 'would you', 'would like', 'can i', 'may i', 'request', 'requests', 'polite', 'politeness'],
    text: "Could and would soften a request. 'Could you open the window?' is more polite than 'Can you open the window?', and far more polite than 'Open the window'. 'I would like a coffee' (I'd like) is the polite form of 'I want a coffee'. Adding please makes any of them warmer: Could I have the bill, please?",
  },
  {
    id: 'en-th',
    lang: 'en',
    title: 'th',
    keys: ['th', 'th sound', 'th sounds', 'tongue', 'teeth', 'pronunciation', 'pronounce'],
    text: 'English has two th sounds, both made with the tip of the tongue lightly between the teeth. The voiceless one, made without the voice, is in think, three and bath. The voiced one is in this, that and mother. Neither is t, d, s or z: three is not tree, and think is not sink.',
  },
  {
    id: 'en-phrasal-verbs',
    lang: 'en',
    title: 'get up · look for',
    keys: ['phrasal', 'phrasal verb', 'phrasal verbs', 'get up', 'look for', 'give up', 'turn on', 'turn off', 'particle'],
    text: 'A phrasal verb is a verb plus a small word such as up, on, off or for, and the pair often has a meaning of its own: get up (leave your bed), look for (try to find), give up (stop trying), turn on (start a machine). Learn each one as a single item. With many of them a pronoun goes in the middle: turn it on, not turn on it.',
  },
];
