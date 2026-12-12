/**
 * Beginner foundations — taught in the order a real teacher uses:
 *
 *   1. sounds      Sounds & letters: hear each sound, draw/trace the character, type it
 *   2. words       First words: Hello, Thank you, Please, Yes, No, Excuse me — hear, say, type, recall
 *   3. sentences   Word by word: assemble real sentences from word tiles, then type and say them
 *   4. paragraphs  Short paragraphs: connect 3 sentences and speak a full thought aloud
 *
 * Every word, sentence and paragraph is written in all 8 languages, so meanings
 * appear automatically in whatever language the learner speaks.
 */
import { lineIn } from './languages.js';

export const FOUNDATIONS = [
  { id: 'sounds', step: 1, level: 'A1' },
  { id: 'words', step: 2, level: 'A1' },
  { id: 'sentences', step: 3, level: 'A1' },
  { id: 'paragraphs', step: 4, level: 'A1' },
];

export const foundationById = (id) => FOUNDATIONS.find((f) => f.id === id);

/* ---------- 1. Sounds & letters (per target language) ---------- */

const SOUNDS = {
  en: [
    { char: 'H', speak: 'Hello', sound: '/h/', word: 'Hello', roman: '', cue: { en: 'Soft breath — Hello', es: 'Soplo suave — Hello', fr: 'Souffle léger — Hello', de: 'Weiches H — Hello', it: 'Soffio leggero — Hello', pt: 'Sopro leve — Hello', hi: 'हल्की “ह” ध्वनि — Hello', ja: '息を吐く「ハ」— Hello', 'hi-Latn': 'Halki "h" awaaz — Hello' } },
    { char: 'Th', speak: 'Thank you', sound: '/θ/', word: 'Thank you', roman: '', cue: { en: 'Tongue lightly between teeth', es: 'Lengua suave entre los dientes', fr: 'Langue entre les dents', de: 'Zunge leicht zwischen den Zähnen', it: 'Lingua leggera tra i denti', pt: 'Língua leve entre os dentes', hi: 'जीभ दाँतों के बीच हल्की — Thank you', ja: '舌を歯の間に軽く — Thank you', 'hi-Latn': 'Jeebh daanton ke beech — Thank you' } },
    { char: 'W', speak: 'Water', sound: '/w/', word: 'Water', roman: '', cue: { en: 'Round lips — Water', es: 'Labios redondos — Water', fr: 'Lèvres rondes — Water', de: 'Runde Lippen — Water', it: 'Labbra arrotondate — Water', pt: 'Lábios arredondados — Water', hi: 'होंठ गोल करके “व” — Water', ja: '唇を丸めて「ワ」— Water', 'hi-Latn': 'Honth gol karke "w" — Water' } },
    { char: 'R', speak: 'Ready', sound: '/ɹ/', word: 'Ready', roman: '', cue: { en: 'Curl tongue back, no tap', es: 'Lengua hacia atrás, sin vibrar', fr: 'Langue recourbée en arrière', de: 'Zunge leicht zurückrollen', it: 'Lingua curvata indietro', pt: 'Língua curvada para trás', hi: 'जीभ हल्की पीछे मोड़ें — Ready', ja: '舌を巻く「R」— Ready', 'hi-Latn': 'Jeebh peeche modein — Ready' } },
    { char: 'Ch', speak: 'Chair', sound: '/tʃ/', word: 'Chair', roman: '', cue: { en: 'Crisp "ch" — Chair', es: '“Ch” clara — Chair', fr: '« Tch » net — Chair', de: 'Klares „Tsch“ — Chair', it: '“C” dolce — Chair', pt: '“Tch” claro — Chair', hi: 'साफ़ “च” ध्वनि — Chair', ja: 'はっきり「チ」— Chair', 'hi-Latn': 'Saaf "ch" — Chair' } },
    { char: 'Sh', speak: 'Shop', sound: '/ʃ/', word: 'Shop', roman: '', cue: { en: 'Quiet "sh" — Shop', es: '“Sh” suave — Shop', fr: '« Ch » doux — Shop', de: 'Wie „Sch“ — Shop', it: 'Come “sc” in scena', pt: 'Como “ch” em chá', hi: '“श” ध्वनि — Shop', ja: 'やわらかい「シ」— Shop', 'hi-Latn': '"Sh" awaaz — Shop' } },
  ],
  es: [
    { char: 'Ñ', speak: 'Mañana', sound: 'ny', word: 'Mañana', roman: '', cue: { en: 'Like "ny" in canyon', es: 'Como en mañana', fr: 'Comme « gn » dans montagne', de: 'Wie „nj“ in Canyons', it: 'Come “gn” in bagno', pt: 'Como “nh” em manhã', hi: '“न्य” जैसी ध्वनि — Mañana', ja: '「ニャ」の音 — Mañana', 'hi-Latn': '"Ny" jaisi awaaz — Mañana' } },
    { char: 'Á', speak: 'Hola', sound: 'ah', word: 'Más', roman: '', cue: { en: 'Open stressed "ah"', es: '“A” abierta con tilde', fr: '« A » ouvert accentué', de: 'Betontes offenes „a“', it: '“A” aperta accentata', pt: '“A” aberto tônico', hi: 'ज़ोर वाला “आ” — Más', ja: '強く発音する「ア」— Más', 'hi-Latn': 'Zor wala "aa" — Más' } },
    { char: 'J', speak: 'Jugo', sound: 'h', word: 'Jugo', roman: '', cue: { en: 'Strong airy "h" from throat', es: 'Sonido fuerte de garganta', fr: '« H » fort depuis la gorge', de: 'Wie „ch“ in Bach', it: '“H” forte di gola', pt: '“R” forte de garganta', hi: 'गले से हल्का “ख/ह” — Jugo', ja: '喉からの強い「ハ」— Jugo', 'hi-Latn': 'Gale se "h/kh" — Jugo' } },
    { char: 'LL', speak: 'Llamo', sound: 'y', word: 'Me llamo', roman: '', cue: { en: 'Soft "y" — Me llamo', es: 'Suave “y” — Me llamo', fr: '« Y » doux — Me llamo', de: 'Weiches „j“ — Me llamo', it: '“I/gl” dolce — Me llamo', pt: '“I/lh” suave — Me llamo', hi: 'हल्का “य” — Me llamo', ja: 'やさしい「ヤ」— Me llamo', 'hi-Latn': 'Halka "y" — Me llamo' } },
    { char: 'RR', speak: 'Perro', sound: 'rr', word: 'Perro', roman: '', cue: { en: 'Rolled "r" at tongue tip', es: '“R” vibrante fuerte', fr: '« R » roulé', de: 'Gerolltes Zungen-R', it: '“R” vibrata', pt: '“R” vibrante na ponta da língua', hi: 'जीभ से कंपन वाला “र” — Perro', ja: '巻き舌の「R」— Perro', 'hi-Latn': 'Rolled "rr" — Perro' } },
    { char: '¿', speak: '¿Cómo estás?', sound: '?', word: '¿Hola?', roman: '', cue: { en: 'Opens every Spanish question', es: 'Abre toda pregunta', fr: 'Ouvre chaque question', de: 'Öffnet jede Frage', it: 'Apre ogni domanda', pt: 'Abre toda pergunta', hi: 'हर स्पैनिश सवाल की शुरुआत में', ja: '疑問文の最初に置く記号', 'hi-Latn': 'Har Spanish sawaal ki shuruat mein' } },
  ],
  fr: [
    { char: 'É', speak: 'Café', sound: 'ay', word: 'Café', roman: '', cue: { en: 'Crisp "ay" — Café', es: '“E” cerrada — Café', fr: '« É » fermé — Café', de: 'Geschlossenes „e“ — Café', it: '“E” chiusa — Café', pt: '“Ê” fechado — Café', hi: 'साफ़ “ए” — Café', ja: 'はっきりした「エ」— Café', 'hi-Latn': 'Saaf "e" — Café' } },
    { char: 'Ç', speak: 'Ça va', sound: 's', word: 'Ça va', roman: '', cue: { en: 'Soft "s" — Ça va', es: '“S” suave — Ça va', fr: 'C cédille = « s »', de: 'Weiches „s“ — Ça va', it: '“S” sorda — Ça va', pt: 'Como “ç” em açúcar', hi: 'मुलायम “स” — Ça va', ja: '「サ」の音 — Ça va', 'hi-Latn': 'Soft "s" — Ça va' } },
    { char: 'U', speak: 'Tu', sound: 'ü', word: 'Tu', roman: '', cue: { en: 'Say "ee" with rounded lips', es: 'Di “i” con labios en “u”', fr: 'Lèvres arrondies — Tu', de: 'Wie deutsches „ü“', it: 'Dì “i” con labbra a “u”', pt: 'Diga “i” com lábios em “u”', hi: 'होंठ गोल करके “ई” बोलें — Tu', ja: '口を丸めて「イ」— Tu', 'hi-Latn': 'Honth gol karke "ee" — Tu' } },
    { char: 'R', speak: 'Bonjour', sound: 'r', word: 'Bonjour', roman: '', cue: { en: 'Soft back-of-throat "r"', es: '“R” suave de garganta', fr: '« R » doux de gorge', de: 'Weiches Gaumen-R', it: '“R” dolce di gola', pt: '“R” suave de garganta', hi: 'गले से मुलायम “र” — Bonjour', ja: '喉の奥で出す「R」— Bonjour', 'hi-Latn': 'Gale se halka "r" — Bonjour' } },
    { char: 'OU', speak: 'Oui', sound: 'oo', word: 'Bonjour', roman: '', cue: { en: 'Clean "oo" — Bonjour', es: '“U” clara — Bonjour', fr: 'Son « ou » — Bonjour', de: 'Klares „u“ — Bonjour', it: '“U” chiara — Bonjour', pt: '“U” claro — Bonjour', hi: '“ऊ” ध्वनि — Bonjour', ja: '「ウ」の音 — Bonjour', 'hi-Latn': '"Oo" awaaz — Bonjour' } },
    { char: 'ON', speak: 'Bon', sound: 'õ', word: 'Bon', roman: '', cue: { en: 'Nasal "on" — Bon', es: '“On” nasal — Bon', fr: 'Voyelle nasale — Bon', de: 'Nasales „on“ — Bon', it: '“On” nasale — Bon', pt: '“Om” nasal — Bon', hi: 'नाक से “ओं” — Bon', ja: '鼻にかかる「オン」— Bon', 'hi-Latn': 'Naak se "on" — Bon' } },
  ],
  de: [
    { char: 'Ä', speak: 'Spät', sound: 'eh', word: 'Spät', roman: '', cue: { en: 'Open "eh" — Spät', es: '“E” abierta — Spät', fr: '« È » ouvert — Spät', de: 'Offenes „ä“ — Spät', it: '“E” aperta — Spät', pt: '“É” aberto — Spät', hi: 'खुला “ऐ/ए” — Spät', ja: '広めの「エ」— Spät', 'hi-Latn': 'Khula "eh" — Spät' } },
    { char: 'Ö', speak: 'Schön', sound: 'ö', word: 'Schön', roman: '', cue: { en: 'Say "ay" with rounded lips', es: 'Di “e” con labios en “o”', fr: 'Comme « eu » dans peu', de: 'Gerundetes „ö“ — Schön', it: '“E” con labbra a “o”', pt: '“E” com lábios em “o”', hi: 'होंठ गोल करके “ए” — Schön', ja: '口を丸めて「エ」— Schön', 'hi-Latn': 'Honth gol karke "e" — Schön' } },
    { char: 'Ü', speak: 'Tschüss', sound: 'ü', word: 'Tschüss', roman: '', cue: { en: 'Say "ee" with rounded lips', es: 'Di “i” con labios en “u”', fr: 'Comme le « u » français', de: 'Gerundetes „ü“ — Tschüss', it: '“I” con labbra a “u”', pt: '“I” com lábios em “u”', hi: 'होंठ गोल करके “ई” — Tschüss', ja: '口を丸めて「イ」— Tschüss', 'hi-Latn': 'Honth gol karke "ee" — Tschüss' } },
    { char: 'ß', speak: 'Straße', sound: 'ss', word: 'Straße', roman: '', cue: { en: 'Sharp double "s" — Straße', es: '“S” fuerte — Straße', fr: '« S » fort — Straße', de: 'Scharfes S — Straße', it: '“S” forte — Straße', pt: '“SS” forte — Straße', hi: 'तेज़ “स” — Straße', ja: '強い「ス」— Straße', 'hi-Latn': 'Tez "ss" — Straße' } },
    { char: 'CH', speak: 'Ich', sound: 'ch', word: 'Ich', roman: '', cue: { en: 'Soft airy whisper — Ich', es: 'Soplo suave — Ich', fr: 'Souffle doux — Ich', de: 'Weiches „ch“ — Ich', it: 'Soffio leggero — Ich', pt: 'Sopro suave — Ich', hi: 'हल्की सीटी जैसी “ख/श” — Ich', ja: '息を漏らす「ヒ」— Ich', 'hi-Latn': 'Halki hawa jaisi "ch" — Ich' } },
    { char: 'SCH', speak: 'Schön', sound: 'sh', word: 'Schule', roman: '', cue: { en: 'Like "sh" — Schule', es: 'Como “sh” — Schule', fr: 'Comme « ch » — Schule', de: 'Wie „sch“ — Schule', it: 'Come “sc” — Schule', pt: 'Como “ch” — Schule', hi: '“श” ध्वनि — Schule', ja: '「シュ」の音 — Schule', 'hi-Latn': '"Sh" awaaz — Schule' } },
  ],
  it: [
    { char: 'C', speak: 'Ciao', sound: 'ch', word: 'Ciao', roman: '', cue: { en: '"Ch" before i or e — Ciao', es: '“Ch” antes de i/e — Ciao', fr: '« Tch » devant i/e — Ciao', de: '„Tsch“ vor i/e — Ciao', it: 'Dolce prima di i/e — Ciao', pt: '“Tch” antes de i/e — Ciao', hi: 'i/e से पहले “च” — Ciao', ja: 'i/eの前で「チ」— Ciao', 'hi-Latn': 'i/e se pehle "ch" — Ciao' } },
    { char: 'G', speak: 'Giorno', sound: 'j', word: 'Giorno', roman: '', cue: { en: 'Soft "j" before i or e', es: '“Y/dy” antes de i/e', fr: '« Dj » devant i/e', de: '„Dsch“ vor i/e', it: 'Dolce prima di i/e', pt: '“Dj” antes de i/e', hi: 'i/e से पहले “ज” — Giorno', ja: 'i/eの前で「ジ」— Giorno', 'hi-Latn': 'i/e se pehle "j" — Giorno' } },
    { char: 'GN', speak: 'Bagno', sound: 'ny', word: 'Bagno', roman: '', cue: { en: 'Like "ny" in canyon', es: 'Como “ñ” — Bagno', fr: 'Comme « gn » — Bagno', de: 'Wie „nj“ — Bagno', it: 'Suono « gn » — Bagno', pt: 'Como “nh” — Bagno', hi: '“न्य” ध्वनि — Bagno', ja: '「ニャ」の音 — Bagno', 'hi-Latn': '"Ny" awaaz — Bagno' } },
    { char: 'GL', speak: 'Famiglia', sound: 'ly', word: 'Famiglia', roman: '', cue: { en: 'Soft "ly" — Famiglia', es: '“Ll” suave — Famiglia', fr: '« Lli » mouillé', de: 'Weiches „lj“ — Famiglia', it: 'Suono « gl » — Famiglia', pt: 'Como “lh” — Famiglia', hi: 'मुलायम “ल्य” — Famiglia', ja: 'やわらかい「リャ」— Famiglia', 'hi-Latn': 'Soft "ly" — Famiglia' } },
    { char: 'SC', speak: 'Uscita', sound: 'sh', word: 'Uscita', roman: '', cue: { en: '"Sh" before i or e', es: '“Sh” antes de i/e', fr: '« Ch » devant i/e', de: '„Sch“ vor i/e', it: 'Suono « sc » dolce', pt: '“Ch” antes de i/e', hi: 'i/e से पहले “श” — Uscita', ja: 'i/eの前で「シ」— Uscita', 'hi-Latn': 'i/e se pehle "sh" — Uscita' } },
    { char: 'È', speak: 'Caffè', sound: 'eh', word: 'Caffè', roman: '', cue: { en: 'Open stressed "eh" — Caffè', es: '“E” abierta tónica', fr: '« È » ouvert accentué', de: 'Betontes offenes „e“', it: '“E” aperta accentata', pt: '“É” aberto tônico', hi: 'ज़ोर वाला “ए” — Caffè', ja: '強く開く「エ」— Caffè', 'hi-Latn': 'Zor wala "eh" — Caffè' } },
  ],
  pt: [
    { char: 'Ã', speak: 'Não', sound: 'ã', word: 'Não', roman: '', cue: { en: 'Nasal "ah" — Não', es: '“A” nasal — Não', fr: '« A » nasal — Não', de: 'Nasales „a“ — Não', it: '“A” nasale — Não', pt: 'Vogal nasal — Não', hi: 'नाक से “आँ” — Não', ja: '鼻にかかる「ア」— Não', 'hi-Latn': 'Naak se "aan" — Não' } },
    { char: 'Ç', speak: 'Atenção', sound: 's', word: 'Atenção', roman: '', cue: { en: 'Soft "s" — Atenção', es: '“S” suave — Atenção', fr: 'Comme le « ç » français', de: 'Weiches „s“ — Atenção', it: '“S” sorda — Atenção', pt: 'Som de “s” — Atenção', hi: 'मुलायम “स” — Atenção', ja: '「サ」の音 — Atenção', 'hi-Latn': 'Soft "s" — Atenção' } },
    { char: 'NH', speak: 'Manhã', sound: 'ny', word: 'Manhã', roman: '', cue: { en: 'Like "ny" in canyon', es: 'Como “ñ” — Manhã', fr: 'Comme « gn » — Manhã', de: 'Wie „nj“ — Manhã', it: 'Come “gn” — Manhã', pt: 'Som de « nh » — Manhã', hi: '“न्य” ध्वनि — Manhã', ja: '「ニャ」の音 — Manhã', 'hi-Latn': '"Ny" awaaz — Manhã' } },
    { char: 'LH', speak: 'Trabalho', sound: 'ly', word: 'Trabalho', roman: '', cue: { en: 'Soft "ly" — Trabalho', es: '“Ll” suave — Trabalho', fr: '« Lli » doux — Trabalho', de: 'Weiches „lj“ — Trabalho', it: 'Come “gl” — Trabalho', pt: 'Som de « lh » — Trabalho', hi: 'मुलायम “ल्य” — Trabalho', ja: 'やわらかい「リャ」— Trabalho', 'hi-Latn': 'Soft "ly" — Trabalho' } },
    { char: 'Ó', speak: 'Olá', sound: 'aw', word: 'Olá', roman: '', cue: { en: 'Open stressed "aw" — Olá', es: '“O” abierta tónica', fr: '« O » ouvert accentué', de: 'Betontes offenes „o“', it: '“O” aperta accentata', pt: '“O” aberto tônico', hi: 'खुला “ऑ” — Olá', ja: '開いた「オ」— Olá', 'hi-Latn': 'Khula "o" — Olá' } },
    { char: 'ÃO', speak: 'Bom', sound: 'ow̃', word: 'Não', roman: '', cue: { en: 'Nasal "ow" — Não', es: 'Diptongo nasal — Não', fr: 'Diphtongue nasale — Não', de: 'Nasaler Diphthong — Não', it: 'Dittongo nasale — Não', pt: 'Ditongo nasal — Não', hi: 'नाक से “आओं” — Não', ja: '鼻にかかる「アオン」— Não', 'hi-Latn': 'Naak se "aon" — Não' } },
  ],
  hi: [
    { char: 'अ', speak: 'अमर', sound: 'a', word: 'अमर', roman: 'amar', cue: { en: 'Short "uh" — like "a" in about', es: '“A” corta suave', fr: '« A » court doux', de: 'Kurzes „a“', it: '“A” breve', pt: '“A” curto', hi: 'छोटा स्वर “अ”', ja: '短い「ア」', 'hi-Latn': 'Chhota "a" — amar' } },
    { char: 'आ', speak: 'आप', sound: 'ā', word: 'आप', roman: 'aap', cue: { en: 'Long "aa" — aap (you)', es: '“A” larga — aap', fr: '« A » long — aap', de: 'Langes „a“ — aap', it: '“A” lunga — aap', pt: '“A” longo — aap', hi: 'लंबा स्वर “आ” — आप', ja: '長い「アー」— aap', 'hi-Latn': 'Lamba "aa" — aap' } },
    { char: 'न', speak: 'नमस्ते', sound: 'na', word: 'नमस्ते', roman: 'namaste', cue: { en: '"na" — first letter of namaste', es: '“na” — inicio de namaste', fr: '« na » — début de namaste', de: '„na“ — Anfang von namaste', it: '“na” — inizio di namaste', pt: '“na” — início de namaste', hi: '“न” — नमस्ते का पहला अक्षर', ja: '「ナ」— namasteの最初の文字', 'hi-Latn': '"na" — namaste ka pehla akshar' } },
    { char: 'म', speak: 'मेरा', sound: 'ma', word: 'मेरा', roman: 'mera', cue: { en: '"ma" — mera (my)', es: '“ma” — mera (mi)', fr: '« ma » — mera (mon)', de: '„ma“ — mera (mein)', it: '“ma” — mera (mio)', pt: '“ma” — mera (meu)', hi: '“म” — मेरा', ja: '「マ」— mera（私の）', 'hi-Latn': '"ma" — mera' } },
    { char: 'प', speak: 'पानी', sound: 'pa', word: 'पानी', roman: 'paani', cue: { en: '"pa" — paani (water)', es: '“pa” — paani (agua)', fr: '« pa » — paani (eau)', de: '„pa“ — paani (Wasser)', it: '“pa” — paani (acqua)', pt: '“pa” — paani (água)', hi: '“प” — पानी', ja: '「パ」— paani（水）', 'hi-Latn': '"pa" — paani' } },
    { char: 'क', speak: 'क्या', sound: 'ka', word: 'क्या', roman: 'kya', cue: { en: '"ka" — kya (what)', es: '“ka” — kya (qué)', fr: '« ka » — kya (quoi)', de: '„ka“ — kya (was)', it: '“ka” — kya (cosa)', pt: '“ka” — kya (o quê)', hi: '“क” — क्या', ja: '「カ」— kya（何）', 'hi-Latn': '"ka" — kya' } },
  ],
  ja: [
    { char: 'あ', speak: 'ありがとう', sound: 'a', word: 'ありがとう', roman: 'arigatō', cue: { en: 'Open "ah" — arigatō', es: '“A” clara — arigatō', fr: '« A » clair — arigatō', de: 'Klares „a“ — arigatō', it: '“A” chiara — arigatō', pt: '“A” claro — arigatō', hi: '“अ/आ” — arigatō', ja: '母音「あ」— ありがとう', 'hi-Latn': '"a" — arigatō' } },
    { char: 'い', speak: 'いいえ', sound: 'i', word: 'いいえ', roman: 'iie', cue: { en: 'Crisp "ee" — iie (no)', es: '“I” clara — iie (no)', fr: '« I » clair — iie (non)', de: 'Klares „i“ — iie (nein)', it: '“I” chiara — iie (no)', pt: '“I” claro — iie (não)', hi: '“ई” — iie (नहीं)', ja: '母音「い」— いいえ', 'hi-Latn': '"i" — iie (nahin)' } },
    { char: 'う', speak: 'うみ', sound: 'u', word: 'うみ', roman: 'umi', cue: { en: 'Relaxed "oo" — umi (sea)', es: '“U” relajada — umi', fr: '« Ou » doux — umi', de: 'Weiches „u“ — umi', it: '“U” morbida — umi', pt: '“U” suave — umi', hi: 'हल्का “उ” — umi (समुद्र)', ja: '母音「う」— うみ', 'hi-Latn': 'Halka "u" — umi' } },
    { char: 'こ', speak: 'こんにちは', sound: 'ko', word: 'こんにちは', roman: 'konnichiwa', cue: { en: '"ko" — starts konnichiwa', es: '“ko” — inicio de konnichiwa', fr: '« ko » — début de konnichiwa', de: '„ko“ — Anfang von konnichiwa', it: '“ko” — inizio di konnichiwa', pt: '“ko” — início de konnichiwa', hi: '“को” — konnichiwa की शुरुआत', ja: '「こ」— こんにちは', 'hi-Latn': '"ko" — konnichiwa ki shuruat' } },
    { char: 'す', speak: 'すみません', sound: 'su', word: 'すみません', roman: 'sumimasen', cue: { en: '"su" — sumimasen (excuse me)', es: '“su” — sumimasen', fr: '« su » — sumimasen', de: '„su“ — sumimasen', it: '“su” — sumimasen', pt: '“su” — sumimasen', hi: '“सु” — sumimasen', ja: '「す」— すみません', 'hi-Latn': '"su" — sumimasen' } },
    { char: 'ん', speak: 'こんにちは', sound: 'n', word: 'はい', roman: 'hai', cue: { en: 'Syllabic "n" — never starts a word', es: '“N” silábica al final o medio', fr: '« N » syllabique', de: 'Silbisches „n“', it: '“N” sillabica', pt: '“N” silábico', hi: 'आधा/पूर्ण “न” ध्वनि', ja: '撥音「ん」', 'hi-Latn': '"n" awaaz' } },
  ],
};

/* ---------- 2. First words (all 8 languages) ---------- */

const WORDS = [
  { id: 'hello', en: 'Hello', es: 'Hola', fr: 'Bonjour', de: 'Hallo', it: 'Ciao', pt: 'Olá', hi: ['नमस्ते', 'Namaste'], ja: ['こんにちは', 'Konnichiwa'] },
  { id: 'thanks', en: 'Thank you', es: 'Gracias', fr: 'Merci', de: 'Danke', it: 'Grazie', pt: 'Obrigado', hi: ['धन्यवाद', 'Dhanyavaad'], ja: ['ありがとう', 'Arigatō'] },
  { id: 'please', en: 'Please', es: 'Por favor', fr: "S'il vous plaît", de: 'Bitte', it: 'Per favore', pt: 'Por favor', hi: ['कृपया', 'Kripya'], ja: ['お願いします', 'Onegaishimasu'] },
  { id: 'yes', en: 'Yes', es: 'Sí', fr: 'Oui', de: 'Ja', it: 'Sì', pt: 'Sim', hi: ['हाँ', 'Haan'], ja: ['はい', 'Hai'] },
  { id: 'no', en: 'No', es: 'No', fr: 'Non', de: 'Nein', it: 'No', pt: 'Não', hi: ['नहीं', 'Nahin'], ja: ['いいえ', 'Iie'] },
  { id: 'excuse', en: 'Excuse me', es: 'Disculpe', fr: 'Excusez-moi', de: 'Entschuldigung', it: 'Scusi', pt: 'Com licença', hi: ['माफ़ कीजिए', 'Maaf kijiye'], ja: ['すみません', 'Sumimasen'] },
];

/* ---------- 3. Word-by-word sentences (all 8 languages; jaChunks splits Japanese cleanly for word tiles) ---------- */

const SENTENCES = [
  {
    id: 'name',
    en: 'My name is Alex.',
    es: 'Me llamo Alex.',
    fr: "Je m'appelle Alex.",
    de: 'Ich heiße Alex.',
    it: 'Mi chiamo Alex.',
    pt: 'Meu nome é Alex.',
    hi: ['मेरा नाम एलेक्स है।', 'Mera naam Alex hai.'],
    ja: ['私の名前はアレックスです。', 'Watashi no namae wa Arekkusu desu.'],
    jaChunks: ['私の', '名前は', 'アレックス', 'です。'],
  },
  {
    id: 'howareyou',
    en: 'How are you today?',
    es: '¿Cómo estás hoy?',
    fr: 'Comment allez-vous aujourd’hui\u00A0?',
    de: 'Wie geht es dir heute?',
    it: 'Come stai oggi?',
    pt: 'Como você está hoje?',
    hi: ['आज आप कैसे हैं?', 'Aaj aap kaise hain?'],
    ja: ['今日の調子はどうですか？', 'Kyō no chōshi wa dō desu ka?'],
    jaChunks: ['今日の', '調子は', 'どう', 'ですか？'],
  },
  {
    id: 'fine',
    en: 'I am fine, thank you.',
    es: 'Estoy muy bien, gracias.',
    fr: 'Je vais très bien, merci.',
    de: 'Mir geht es gut, danke.',
    it: 'Sto molto bene, grazie.',
    pt: 'Estou muito bem, obrigado.',
    hi: ['मैं बिल्कुल ठीक हूँ, धन्यवाद।', 'Main bilkul theek hoon, dhanyavaad.'],
    ja: ['とても元気です、ありがとう。', 'Totemo genki desu, arigatō.'],
    jaChunks: ['とても', '元気です、', 'ありがとう。'],
  },
  {
    id: 'water',
    en: 'I would like some water, please.',
    es: 'Quisiera un poco de agua, por favor.',
    fr: "Je voudrais de l'eau, s'il vous plaît.",
    de: 'Ich hätte gern etwas Wasser, bitte.',
    it: "Vorrei un po' d'acqua, per favore.",
    pt: 'Eu gostaria de um pouco de água, por favor.',
    hi: ['मुझे थोड़ा पानी चाहिए, कृपया।', 'Mujhe thoda paani chahiye, kripya.'],
    ja: ['お水を少しお願いします。', 'Omizu o sukoshi onegaishimasu.'],
    jaChunks: ['お水を', '少し', 'お願いします。'],
  },
  {
    id: 'slowly',
    en: 'Could you speak a little more slowly?',
    es: '¿Puede hablar un poco más despacio?',
    fr: 'Pouvez-vous parler un peu plus lentement\u00A0?',
    de: 'Können Sie etwas langsamer sprechen?',
    it: 'Può parlare un po’ più lentamente?',
    pt: 'Pode falar um pouco mais devagar?',
    hi: ['क्या आप थोड़ा धीरे बोल सकते हैं?', 'Kya aap thoda dheere bol sakte hain?'],
    ja: ['もう少しゆっくり話していただけますか？', 'Mō sukoshi yukkuri hanashite itadakemasu ka?'],
    jaChunks: ['もう少し', 'ゆっくり', '話して', 'いただけますか？'],
  },
];

/* ---------- 4. Short paragraphs: 3 connected sentences to read, type, and speak aloud ---------- */

const PARAGRAPHS = [
  {
    id: 'intro',
    lines: [
      {
        en: 'Hello! My name is Alex, and I am learning a new language.',
        es: '¡Hola! Me llamo Alex y estoy aprendiendo un nuevo idioma.',
        fr: 'Bonjour\u00A0! Je m’appelle Alex et j’apprends une nouvelle langue.',
        de: 'Hallo! Ich heiße Alex und ich lerne eine neue Sprache.',
        it: 'Ciao! Mi chiamo Alex e sto imparando una nuova lingua.',
        pt: 'Olá! Meu nome é Alex e estou aprendendo um novo idioma.',
        hi: ['नमस्ते! मेरा नाम एलेक्स है और मैं एक नई भाषा सीख रहा हूँ।', 'Namaste! Mera naam Alex hai aur main ek nayi bhasha seekh raha hoon.'],
        ja: ['こんにちは！私の名前はアレックスです。新しい言語を学んでいます。', 'Konnichiwa! Watashi no namae wa Arekkusu desu. Atarashii gengo o manande imasu.'],
      },
      {
        en: 'I practise for ten minutes every day by speaking out loud.',
        es: 'Practico diez minutos cada día hablando en voz alta.',
        fr: 'Je pratique dix minutes chaque jour en parlant à voix haute.',
        de: 'Ich übe jeden Tag zehn Minuten, indem ich laut spreche.',
        it: 'Mi esercito dieci minuti ogni giorno parlando ad alta voce.',
        pt: 'Eu pratico dez minutos todos os dias falando em voz alta.',
        hi: ['मैं रोज़ दस मिनट ज़ोर से बोलकर अभ्यास करता हूँ।', 'Main roz das minute zor se bolkar abhyaas karta hoon.'],
        ja: ['毎日十分間、声に出して練習しています。', 'Mainichi jippunkan, koe ni dashite renshū shite imasu.'],
      },
      {
        en: 'Step by step, speaking feels much more natural.',
        es: 'Paso a paso, hablar se siente mucho más natural.',
        fr: 'Petit à petit, parler devient beaucoup plus naturel.',
        de: 'Schritt für Schritt fühlt sich das Sprechen viel natürlicher an.',
        it: 'Passo dopo passo, parlare sembra molto più naturale.',
        pt: 'Passo a passo, falar parece muito mais natural.',
        hi: ['धीरे-धीरे बोलना बहुत स्वाभाविक लगने लगा है।', 'Dheere-dheere bolna bahut swabhavik lagne laga hai.'],
        ja: ['少しずつ、話すことがずっと自然に感じられるようになりました。', 'Sukoshizutsu, hanasu koto ga zutto shizen ni kanjirareru yō ni narimashita.'],
      },
    ],
  },
  {
    id: 'morning',
    lines: [
      {
        en: 'Every morning I wake up early and make a warm cup of tea.',
        es: 'Cada mañana me despierto temprano y preparo una taza de té caliente.',
        fr: 'Chaque matin, je me lève tôt et je prépare une tasse de thé chaud.',
        de: 'Jeden Morgen wache ich früh auf und mache mir eine Tasse warmen Tee.',
        it: 'Ogni mattina mi sveglio presto e preparo una tazza di tè caldo.',
        pt: 'Toda manhã acordo cedo e preparo uma xícara de chá quente.',
        hi: ['हर सुबह मैं जल्दी उठता हूँ और एक कप गरम चाय बनाता हूँ।', 'Har subah main jaldi uthta hoon aur ek cup garam chai banata hoon.'],
        ja: ['毎朝早く起きて、温かいお茶を一杯いれます。', 'Maiasa hayaku okite, atatakai ocha o ippai iremasu.'],
      },
      {
        en: 'Then I open the window and take a short walk outside.',
        es: 'Luego abro la ventana y doy un paseo corto afuera.',
        fr: 'Ensuite, j’ouvre la fenêtre et je fais une courte promenade dehors.',
        de: 'Dann öffne ich das Fenster und mache einen kurzen Spaziergang draußen.',
        it: 'Poi apro la finestra e faccio una breve passeggiata fuori.',
        pt: 'Depois abro a janela e faço uma pequena caminhada lá fora.',
        hi: ['फिर मैं खिड़की खोलता हूँ और बाहर थोड़ी सैर करता हूँ।', 'Phir main khidki kholta hoon aur bahar thodi sair karta hoon.'],
        ja: ['それから窓を開けて、外を少し散歩します。', 'Sorekara mado o akete, soto o sukoshi sanpo shimasu.'],
      },
      {
        en: 'It helps me start the day calm and focused.',
        es: 'Me ayuda a empezar el día tranquilo y concentrado.',
        fr: 'Cela m’aide à commencer la journée calme et concentré.',
        de: 'Das hilft mir, ruhig und konzentriert in den Tag zu starten.',
        it: 'Mi aiuta a iniziare la giornata calmo e concentrato.',
        pt: 'Isso me ajuda a começar o dia calmo e focado.',
        hi: ['इससे मेरा दिन शांत और एकाग्र होकर शुरू होता है।', 'Isse mera din shaant aur ekaagra hokar shuru hota hai.'],
        ja: ['そうすると、落ち着いて集中して一日を始められます。', 'Sō suru to, ochitsuite shūchū shite ichinichi o hajimeraremasu.'],
      },
    ],
  },
  {
    id: 'weekend',
    lines: [
      {
        en: 'On weekends I like to visit a quiet park near my home.',
        es: 'Los fines de semana me gusta visitar un parque tranquilo cerca de mi casa.',
        fr: 'Le week-end, j’aime visiter un parc calme près de chez moi.',
        de: 'Am Wochenende besuche ich gern einen ruhigen Park in der Nähe meiner Wohnung.',
        it: 'Nel fine settimana mi piace visitare un parco tranquillo vicino a casa mia.',
        pt: 'Nos fins de semana gosto de visitar um parque tranquilo perto de casa.',
        hi: ['सप्ताहांत में मुझे अपने घर के पास एक शांत पार्क में जाना पसंद है।', 'Saptahaant mein mujhe apne ghar ke paas ek shaant park mein jaana pasand hai.'],
        ja: ['週末は家の近くの静かな公園に行くのが好きです。', 'Shūmatsu wa ie no chikaku no shizukana kōen ni iku no ga suki desu.'],
      },
      {
        en: 'I sit under the trees, read a book, and listen to people talking.',
        es: 'Me siento bajo los árboles, leo un libro y escucho hablar a la gente.',
        fr: 'Je m’assois sous les arbres, je lis un livre et j’écoute les gens parler.',
        de: 'Ich sitze unter den Bäumen, lese ein Buch und höre den Menschen beim Reden zu.',
        it: 'Mi siedo sotto gli alberi, leggo un libro e ascolto le persone parlare.',
        pt: 'Sento-me sob as árvores, leio um livro e ouço as pessoas conversando.',
        hi: ['मैं पेड़ों के नीचे बैठता हूँ, किताब पढ़ता हूँ और लोगों की बातें सुनता हूँ।', 'Main pedon ke neeche baithta hoon, kitaab padhta hoon aur logon ki baatein sunta hoon.'],
        ja: ['木の下に座って、本を読んだり、人々の会話を聞いたりします。', 'Ki no shita ni suwatte, hon o yondari, hitobito no kaiwa o kiitari shimasu.'],
      },
      {
        en: 'It is my favorite place to slow down and recharge.',
        es: 'Es mi lugar favorito para bajar el ritmo y recargar energía.',
        fr: 'C’est mon endroit préféré pour ralentir et reprendre des forces.',
        de: 'Es ist mein Lieblingsort, um zur Ruhe zu kommen und Kraft zu tanken.',
        it: 'È il mio posto preferito per rallentare e ricaricarmi.',
        pt: 'É o meu lugar favorito para desacelerar e recarregar as energias.',
        hi: ['यह आराम करने और नई ऊर्जा पाने की मेरी पसंदीदा जगह है।', 'Yeh aaraam karne aur nayi oorja paane ki meri pasandeeda jagah hai.'],
        ja: ['ゆっくり休んで元気を取り戻すための、お気に入りの場所です。', 'Yukkuri yasunde genki o torimodosu tame no, okiniiri no basho desu.'],
      },
    ],
  },
];

/** Splits a sentence into word tiles for word-by-word assembly. */
export function tilesFor(item, learns) {
  if (learns === 'ja' && Array.isArray(item.jaChunks)) return [...item.jaChunks];
  return lineIn(item, learns).text.split(/[ \t\n\r]+/).filter(Boolean);
}

/** Deterministic shuffle (never returns the exact right order when length > 1). */
export function shuffleTiles(tiles, seed = 1) {
  const list = tiles.map((text, index) => ({ id: `${index}:${text}`, text, index }));
  if (list.length <= 1) return list;
  let s = seed * 9301 + 49297;
  for (let i = list.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = s % (i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  if (list.every((tile, i) => tile.index === i)) [list[0], list[1]] = [list[1], list[0]];
  return list;
}

/** Resolves one foundation module for a given learner language pair. */
export function foundationFor(id, { learns, speaks }) {
  if (id === 'sounds') {
    const list = SOUNDS[learns] ?? SOUNDS.es;
    return {
      id: 'sounds',
      items: list.map((item, i) => ({
        id: `sounds:${learns}:${i}`,
        char: item.char,
        speak: item.speak,
        sound: item.sound,
        word: item.word,
        roman: item.roman,
        cue: item.cue[speaks] ?? item.cue.en,
      })),
    };
  }
  if (id === 'words') {
    return {
      id: 'words',
      items: WORDS.map((item) => ({
        id: `words:${item.id}`,
        ...lineIn(item, learns),
        meaning: lineIn(item, speaks).text,
      })),
    };
  }
  if (id === 'sentences') {
    return {
      id: 'sentences',
      items: SENTENCES.map((item, i) => ({
        id: `sentences:${item.id}`,
        ...lineIn(item, learns),
        meaning: lineIn(item, speaks).text,
        tiles: tilesFor(item, learns),
        shuffled: shuffleTiles(tilesFor(item, learns), i + 3),
      })),
    };
  }
  if (id === 'paragraphs') {
    const joiner = learns === 'ja' ? '' : ' ';
    const meanJoiner = speaks === 'ja' ? '' : ' ';
    return {
      id: 'paragraphs',
      items: PARAGRAPHS.map((para) => {
        const sentences = para.lines.map((line, i) => ({
          id: `para:${para.id}:${i}`,
          ...lineIn(line, learns),
          meaning: lineIn(line, speaks).text,
        }));
        return {
          id: `paragraphs:${para.id}`,
          sentences,
          text: sentences.map((s) => s.text).join(joiner),
          roman: sentences.map((s) => s.roman).filter(Boolean).join(' '),
          meaning: sentences.map((s) => s.meaning).join(meanJoiner),
        };
      }),
    };
  }
  return null;
}
