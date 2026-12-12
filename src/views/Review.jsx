import { Fragment, useEffect, useState } from 'react';
import { SCENARIOS, forLearner, foundationFor, languageByCode, lineIn, scenarioById } from '../../shared/index.js';
import Rich from '../components/Rich.jsx';
import Spark from '../components/Spark.jsx';
import { cap, duration, useT } from '../i18n/index.js';
import { openTutor } from '../lib/assist.js';
import { speak, stopSpeaking, useSpeaking } from '../lib/speech.js';
import { GRADES, dueCards, newCard, preview, schedule } from '../lib/srs.js';
import { gradeCard, removeCard, resetEverything, saveCard, useStore } from '../lib/store.js';
import { Link } from '../router.jsx';

/**
 * A saved phrase as the learner should read it now.
 *
 * Phrases from built-in situations and Beginner Foundations are looked up
 * again so their meaning and lesson name always follow "I speak", even if it
 * changed after the phrase was saved. Anything else (AI corrections, custom
 * situations) keeps the text it was saved with.
 */
function present(card, speaks, t) {
  const parts = card.id.split(':');
  const [, kind, itemId, subIdx] = parts;
  const sameLanguage = speaks.split('-')[0] === card.lang;

  // Beginner Foundation cards: "<lang>:words:<id>", "<lang>:sentences:<id>", "<lang>:para:<id>:<idx>"
  if (kind === 'words' || kind === 'sentences') {
    const found = foundationFor(kind, { learns: card.lang, speaks })?.items.find((x) => x.id === `${kind}:${itemId}`);
    if (found) return { meaning: sameLanguage ? card.meaning : found.meaning, from: t(`found.${kind}.title`) };
  }
  if (kind === 'para' && subIdx !== undefined) {
    const para = foundationFor('paragraphs', { learns: card.lang, speaks })?.items.find((x) => x.id === `paragraphs:${itemId}`);
    const sentence = para?.sentences[Number(subIdx)];
    if (sentence) return { meaning: sameLanguage ? card.meaning : sentence.meaning, from: t('found.paragraphs.title') };
  }

  // Situation cards: "<lang>:<sceneId>:<lineIndex>"
  const line = subIdx === undefined ? scenarioById(kind)?.lines[Number(itemId)] : undefined;
  if (!line) return { meaning: card.meaning, from: card.from };
  return { meaning: sameLanguage ? card.meaning : lineIn(line, speaks).text, from: t(`scene.${kind}.title`) };
}

/**
 * The gaps, in days, at which a phrase comes back when it is remembered every time.
 * They are read from the real schedule, so the drawing cannot promise anything else.
 */
const COMEBACK = (() => {
  const gaps = [];
  let card = newCard(0);
  for (let i = 0; i < 4; i++) {
    card = schedule(card, 'good', 0);
    gaps.push(card.interval);
  }
  return gaps;
})();

/**
 * What "comes back just before you would forget it" looks like: one phrase on a line of
 * time, each stop further from the last. Shown while there is nothing to review.
 */
function Comeback({ speaks, nowLabel }) {
  return (
    <div className="comeback" aria-hidden="true">
      <span className="comeback-stop is-now">
        <i />
        <b>{nowLabel}</b>
      </span>
      {COMEBACK.map((days, index) => (
        <Fragment key={days}>
          <span className="comeback-gap" style={{ flexGrow: Math.sqrt(days) }} />
          <span className="comeback-stop" style={{ '--fade': 1 - index * 0.17 }}>
            <i />
            <b>{duration(speaks, days, 'd')}</b>
          </span>
        </Fragment>
      ))}
    </div>
  );
}

/** Saved phrases, brought back at growing intervals (see lib/srs.js). */
export default function Review() {
  const t = useT();
  const profile = useStore((s) => s.profile);
  const cardsMap = useStore((s) => s.cards);
  const speaking = useSpeaking();

  const [revealed, setRevealed] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const all = Object.values(cardsMap);
  const due = dueCards(all);
  const active = due[0] ?? null;
  const shown = active ? present(active, profile.speaks, t) : null;
  const learns = languageByCode(profile.learns);
  const nameOf = (code) => cap(t(`lang.${code}`));
  const starter = SCENARIOS[0];
  const beginnerStarters = profile.level === 'A1';

  useEffect(() => () => stopSpeaking(), []);

  const addStarterPhrases = () => {
    if (beginnerStarters) {
      foundationFor('words', profile)
        .items.slice(0, 4)
        .forEach((word) => {
          saveCard({
            id: `${profile.learns}:${word.id}`,
            lang: profile.learns,
            locale: learns.locale,
            text: word.text,
            roman: word.roman,
            meaning: word.meaning,
            from: t('found.words.title'),
          });
        });
      return;
    }
    forLearner(starter, profile)
      .lines.filter((line) => line.who === 'you')
      .forEach((line) => {
        saveCard({
          id: `${profile.learns}:${line.id}`,
          lang: profile.learns,
          locale: learns.locale,
          text: line.text,
          roman: line.roman,
          meaning: line.meaning,
          from: t(`scene.${starter.id}.title`),
        });
      });
  };

  const handleGrade = (grade) => {
    if (!active) return;
    stopSpeaking();
    gradeCard(active.id, grade);
    setRevealed(false);
  };

  return (
    <div className="page page-review">
      <main className="page-shell is-lesson">
        <header className="page-head">
          <div className="label brace">{t('nav.review')}</div>
          <h1 className="page-title">
            <Rich text={t('review.title')} />
          </h1>
          <p className="page-sub">{t('review.sub')}</p>
        </header>

        <section className="stat-strip">
          <div className="stat-cell">
            <span className="label">{t('review.due')}</span>
            <strong>{due.length}</strong>
          </div>
          <div className="stat-cell">
            <span className="label">{t('review.saved')}</span>
            <strong>{all.length}</strong>
          </div>
          <div className="stat-cell">
            <span className="label">{t('review.learning')}</span>
            <strong>{nameOf(profile.learns)}</strong>
          </div>
        </section>

        {active ? (
          <section className="review-stage">
            <div className="review-meta">
              <span>{shown.from}</span>
              <span>
                {nameOf(active.lang)} · {t('review.left', { n: due.length })}
              </span>
            </div>

            <div className="review-prompt">
              <span className="label">{t('review.ask')}</span>
              <p className="review-meaning">{shown.meaning || t('review.recall')}</p>
            </div>

            {revealed ? (
              <div className="review-answer">
                <p className="review-target" lang={active.lang}>
                  {active.text}
                </p>
                {active.roman && <p className="dline-roman">{active.roman}</p>}
                <div className="review-audio">
                  <button type="button" className={`ghost-btn ${speaking === active.id ? 'is-on' : ''}`} onClick={() => speak(active.text, active.locale, { id: active.id })}>
                    <span aria-hidden="true">▶</span> {t('act.play')}
                  </button>
                  <button
                    type="button"
                    className={`ghost-btn ${speaking === `slow:${active.id}` ? 'is-on' : ''}`}
                    onClick={() => speak(active.text, active.locale, { slow: true, id: `slow:${active.id}` })}
                  >
                    {t('act.slow')}
                  </button>
                  <button
                    type="button"
                    id="review-explain"
                    className="ghost-btn is-ai"
                    onClick={() => openTutor({ about: { text: active.text, meaning: shown.meaning || '' }, situation: shown.from || '', question: t('ask.explain'), learns: active.lang })}
                  >
                    <Spark /> {t('ask.explainBtn')}
                  </button>
                </div>

                <div className="grade-row">
                  {GRADES.map((grade) => {
                    const gap = preview(active, grade);
                    return (
                      <button key={grade} id={`grade-${grade}`} type="button" className="grade-btn" onClick={() => handleGrade(grade)}>
                        <span className="grade-name">{t(`grade.${grade}`)}</span>
                        <span className="grade-gap">{duration(profile.speaks, gap.count, gap.unit)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="review-reveal">
                <button
                  id="review-reveal"
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    setRevealed(true);
                    speak(active.text, active.locale, { id: active.id });
                  }}
                >
                  {t('review.reveal')}
                </button>
              </div>
            )}
          </section>
        ) : (
          <section className="review-empty">
            <div className="review-empty-copy">
              {all.length === 0 ? (
                <>
                  <span className="label brace">{t('review.emptyKicker')}</span>
                  <h2>{t('review.emptyTitle')}</h2>
                  <p>{t('review.emptyBody', { scene: beginnerStarters ? t('found.words.title') : t(`scene.${starter.id}.title`) })}</p>
                  <div className="empty-actions">
                    <button id="add-starters" type="button" className="primary-btn" onClick={addStarterPhrases}>
                      {t('review.addStarters')}
                    </button>
                    <Link to="learn" className="plus">
                      {t('home.choose')}
                    </Link>
                  </div>
                </>
              ) : (
                <>
                  <span className="label brace">{t('review.doneKicker')}</span>
                  <h2>{t('review.doneTitle')}</h2>
                  <p>{t('review.doneBody')}</p>
                  <div className="empty-actions">
                    <Link to="learn" className="plus">
                      {t('home.choose')}
                    </Link>
                  </div>
                </>
              )}
            </div>
            <Comeback speaks={profile.speaks} nowLabel={t('review.today')} />
          </section>
        )}

        {all.length > 0 && (
          <section className="deck-list">
            <div className="deck-head">
              <span className="label brace">{t('review.all', { n: all.length })}</span>
              {confirmReset ? (
                <div className="reset-confirm">
                  <span>{t('review.resetAsk')}</span>
                  <button
                    id="reset-confirm"
                    type="button"
                    className="ghost-btn is-danger"
                    onClick={() => {
                      resetEverything();
                      setConfirmReset(false);
                      setRevealed(false);
                    }}
                  >
                    {t('review.resetYes')}
                  </button>
                  <button id="reset-cancel" type="button" className="ghost-btn" onClick={() => setConfirmReset(false)}>
                    {t('act.cancel')}
                  </button>
                </div>
              ) : (
                <button type="button" id="reset-open" className="ghost-btn" onClick={() => setConfirmReset(true)}>
                  {t('review.reset')}
                </button>
              )}
            </div>

            <ul className="saved-items">
              {all.map((card) => {
                const view = present(card, profile.speaks, t);
                return (
                  <li key={card.id} className="saved-row">
                    <div>
                      <p className="saved-text" lang={card.lang}>
                        {card.text}
                      </p>
                      {card.roman && <p className="dline-roman">{card.roman}</p>}
                      <p className="dline-meaning">
                        {view.meaning}
                        {view.from && <span className="saved-from"> · {view.from}</span>}
                      </p>
                    </div>
                    <div className="saved-actions">
                      <button
                        type="button"
                        className={`ghost-btn ${speaking === `list:${card.id}` ? 'is-on' : ''}`}
                        onClick={() => speak(card.text, card.locale, { id: `list:${card.id}` })}
                      >
                        <span aria-hidden="true">▶</span> {t('act.play')}
                      </button>
                      <button
                        type="button"
                        className="ghost-btn is-ai"
                        onClick={() => openTutor({ about: { text: card.text, meaning: view.meaning || '' }, situation: view.from || '', question: t('ask.explain'), learns: card.lang })}
                      >
                        <Spark /> {t('ask.explainBtn')}
                      </button>
                      <button type="button" className="ghost-btn" onClick={() => removeCard(card.id)}>
                        {t('act.remove')}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
