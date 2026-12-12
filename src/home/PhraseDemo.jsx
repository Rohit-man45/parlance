import { useState } from 'react';
import { foundationFor, languageByCode, lineIn, scenarioById } from '../../shared/index.js';
import Spark from '../components/Spark.jsx';
import { errorKey, useT } from '../i18n/index.js';
import { useAccount } from '../lib/account.js';
import { sayIt } from '../lib/api.js';
import { openConnect } from '../lib/assist.js';
import { speak, useSpeaking } from '../lib/speech.js';
import { saveCard, useStore } from '../lib/store.js';
import { navigate } from '../route.js';

/** Intermediate & Professional hero samples: [situation, line number]. */
const SCENE_SAMPLES = {
  B1: [
    ['cafe', 1],
    ['directions', 0],
    ['doctor', 1],
    ['friends', 3],
  ],
  C1: [
    ['interview', 1],
    ['pitch', 0],
    ['work', 1],
    ['interview', 7],
  ],
};

/**
 * A live playable phrase right on the hero screen, adapted to the learner's
 * chosen stage: warm starter phrases for Beginners, everyday or professional
 * lines for Intermediate and Professional learners.
 *
 * Under it the learner can type anything, in any language, and the tutor says
 * it in the language being learned (/api/say). The answer takes the place of
 * the sample until the next phrase is asked for.
 */
export default function PhraseDemo({ health }) {
  const t = useT();
  const profile = useStore((state) => state.profile);
  const cards = useStore((state) => state.cards);
  const signedIn = useAccount((account) => account.status === 'in');
  const speaking = useSpeaking();
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState('');
  const [said, setSaid] = useState(null); // the tutor's answer, with what was asked and the course it was asked in
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(''); // a key in src/i18n

  const learns = languageByCode(profile.learns);
  const learnsName = t(`lang.${profile.learns}`);
  const live = health?.mode === 'live';
  const locked = health?.accounts !== false && !signedIn;

  // An answer belongs to the course it was asked in: after a change of language the samples come back.
  const answer = said && said.learns === profile.learns && said.speaks === profile.speaks ? said : null;

  let kicker;
  let phrase;
  let meaning;

  if (answer) {
    kicker = t('ai.name');
    phrase = answer.phrase;
    meaning = answer.phrase.meaning;
  } else if (profile.level === 'A1') {
    const words = foundationFor('words', profile).items;
    const sentences = foundationFor('sentences', profile).items;
    const samples = [
      { item: words[0], label: t('found.words.short') },
      { item: sentences[0], label: t('found.sentences.short') },
      { item: sentences[2], label: t('found.sentences.short') },
      { item: sentences[3], label: t('found.sentences.short') },
    ];
    const pick = samples[index % samples.length];
    kicker = `${t('home.try')} · ${pick.label}`;
    phrase = { text: pick.item.text, roman: pick.item.roman };
    meaning = pick.item.meaning;
  } else {
    const list = SCENE_SAMPLES[profile.level] ?? SCENE_SAMPLES.B1;
    const [sceneId, lineNumber] = list[index % list.length];
    const line = scenarioById(sceneId).lines[lineNumber];
    kicker = `${t('home.try')} · ${t(`scene.${sceneId}.title`)}`;
    phrase = lineIn(line, profile.learns);
    meaning = lineIn(line, profile.speaks).text;
  }

  const playing = speaking === 'home-phrase';
  const playingSlow = speaking === 'home-phrase-slow';
  const cardId = `${profile.learns}:ai:${phrase.text}`;
  const saved = Boolean(cards[cardId]);

  const handleSay = async (event) => {
    event.preventDefault();
    const text = typed.trim();
    if (!text || busy) return;
    if (locked) {
      navigate('login');
      return;
    }
    // Saying something new is the model's work. Without one, the next step is to connect it; what was typed stays.
    if (!live) {
      openConnect();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await sayIt({ learner: profile, text });
      setSaid({ ...result, asked: text, learns: profile.learns, speaks: profile.speaks });
      setTyped('');
      speak(result.phrase.text, learns.locale, { id: 'home-phrase' });
    } catch (err) {
      setError(errorKey(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="phrase sunlit">
      <p className={`phrase-kicker label ${answer ? 'is-answer' : ''}`}>
        {answer && <Spark />} {kicker}
      </p>
      {answer && <p className="phrase-asked">“{answer.asked}”</p>}
      <p className="phrase-text" lang={learns.code}>
        {phrase.text}
      </p>
      {phrase.roman && <p className="phrase-roman">{phrase.roman}</p>}
      <p className="phrase-meaning">{meaning}</p>
      {answer?.note && <p className="phrase-note">{answer.note}</p>}

      <div className="phrase-actions">
        <button
          type="button"
          id="home-phrase-play"
          className={`chip ${playing ? 'is-on' : ''}`}
          data-cursor="▶"
          onClick={() => speak(phrase.text, learns.locale, { id: 'home-phrase' })}
        >
          <span aria-hidden="true">▶</span> {t('act.play')}
        </button>
        <button
          type="button"
          id="home-phrase-slow"
          className={`chip ${playingSlow ? 'is-on' : ''}`}
          data-cursor="▶"
          onClick={() => speak(phrase.text, learns.locale, { slow: true, id: 'home-phrase-slow' })}
        >
          {t('act.slow')}
        </button>
        {answer && (
          <button
            type="button"
            id="home-phrase-save"
            className={`chip ${saved ? 'is-on' : ''}`}
            onClick={() =>
              saveCard({ id: cardId, lang: profile.learns, locale: learns.locale, text: phrase.text, roman: phrase.roman || '', meaning: meaning || '', from: t('ai.name') })
            }
          >
            {saved ? `${t('act.saved')} ✓` : t('act.save')}
          </button>
        )}
        <button
          type="button"
          id="home-phrase-next"
          className="chip"
          data-cursor="→"
          onClick={() => {
            setSaid(null);
            setIndex((i) => i + 1);
          }}
        >
          {t('home.next')}
        </button>
      </div>

      <form className="phrase-say" onSubmit={handleSay}>
        <Spark />
        <label htmlFor="home-say" className="sr-only">
          {t('say.placeholder', { lang: learnsName })}
        </label>
        <input
          id="home-say"
          type="text"
          maxLength={300}
          autoComplete="off"
          placeholder={t('say.placeholder', { lang: learnsName })}
          value={typed}
          disabled={busy}
          onChange={(e) => {
            setTyped(e.target.value);
            if (error) setError('');
          }}
        />
        <button type="submit" id="home-say-go" className="phrase-say-go" data-cursor="→" aria-label={t('say.submit')} disabled={busy || !typed.trim()}>
          <span aria-hidden="true">{busy ? '…' : '→'}</span>
        </button>
      </form>
      {error && (
        <p className="phrase-error" role="alert">
          {t(error)}
        </p>
      )}
    </div>
  );
}
