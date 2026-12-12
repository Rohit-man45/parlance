import { useCallback, useEffect, useRef, useState } from 'react';
import { languageByCode } from '../../shared/index.js';
import { errorKey, useT } from '../i18n/index.js';
import { askCoach, askTutor } from '../lib/api.js';
import { closeTutor, openConnect, useAssist } from '../lib/assist.js';
import { useModal } from '../lib/modal.js';
import { speak, stopSpeaking, useSpeaking } from '../lib/speech.js';
import { saveCard, useStore } from '../lib/store.js';
import { Link } from '../router.jsx';
import Rich from './Rich.jsx';
import Spark from './Spark.jsx';

/** How many earlier questions go back to the model with a follow-up, and how much of each answer (the server's limits). */
const REMEMBERED = 4;
const ANSWER_KEPT = 1200;

/**
 * The tutor: a sheet at the side of any page where the learner asks about the
 * language in their own words and gets an answer in their own language, with
 * example phrases to hear and to keep. A page can open it about one phrase
 * ("Explain") or with a question already asked (see lib/assist.js).
 */
export default function AskTutor({ health }) {
  const tutor = useAssist((state) => state.tutor);
  if (!tutor) return null;
  return <TutorSheet key={tutor.id} context={tutor} health={health} />;
}

function TutorSheet({ context, health }) {
  const t = useT();
  const profile = useStore((state) => state.profile);
  const cards = useStore((state) => state.cards);
  const progress = useStore((state) => state.progress);
  const speaking = useSpeaking();

  // Explore can ask about a language that is not the one being learned, as long as it is not the learner's own.
  const learnsCode = context.learns && context.learns !== profile.speaks.split('-')[0] ? context.learns : profile.learns;
  const learns = languageByCode(learnsCode);
  const learnsName = t(`lang.${learnsCode}`);
  const live = health?.mode === 'live';

  // A question the page asked for is under way from the first frame, if there is a model to answer it.
  const asked = context.question.slice(0, 400);
  const opening = live ? asked : '';
  const [thread, setThread] = useState(() => (opening ? [{ id: 0, q: opening, a: null, error: '' }] : []));
  const [draft, setDraft] = useState(opening ? '' : asked);
  const [busy, setBusy] = useState(Boolean(opening));
  const [agentMode, setAgentMode] = useState(false);

  const sheetRef = useRef(null);
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const threadRef = useRef(thread);
  const startedRef = useRef(false);
  const aliveRef = useRef(true);
  useModal(sheetRef, closeTutor);

  useEffect(() => {
    threadRef.current = thread;
  }, [thread]);

  /** Sends one question, with the last few answered ones before it, and writes the answer into its place. */
  const send = useCallback(
    (id, question, earlier, useAgent = agentMode) => {
      const history = earlier
        .filter((turn) => turn.a)
        .slice(-REMEMBERED)
        .map((turn) => ({ q: turn.q, a: turn.a.answer.slice(0, ANSWER_KEPT) }));
      const settle = (patch) => {
        if (!aliveRef.current) return;
        setThread((turns) => turns.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)));
        setBusy(false);
      };
      if (useAgent) {
        const langCards = Object.values(cards)
          .filter((c) => c.lang === learnsCode)
          .slice(0, 60)
          .map(({ text, meaning, roman, lapses }) => ({ text, meaning: meaning || '', roman: roman || '', lapses: lapses || 0 }));
        const done = Object.entries(progress)
          .filter(([key, val]) => key.startsWith(`${learnsCode}:`) && val?.done)
          .map(([key]) => key.slice(learnsCode.length + 1));
        askCoach({
          learner: { ...profile, learns: learnsCode },
          message: question,
          history,
          memory: { cards: langCards, done },
        })
          .then((res) => {
            for (const act of res.actions ?? []) {
              if (act.type === 'save_phrase' && act.phrase?.text) {
                saveCard({
                  id: `${learnsCode}:ai:${act.phrase.text}`,
                  lang: learnsCode,
                  locale: learns.locale,
                  text: act.phrase.text,
                  roman: act.phrase.roman || '',
                  meaning: act.phrase.meaning || '',
                  from: 'Coach Agent',
                });
              }
            }
            settle({ a: { answer: res.answer, examples: [], tip: '', sources: res.sources ?? [], toolCalls: res.toolCalls ?? [], actions: res.actions ?? [], trace: res.trace } });
          })
          .catch((err) => settle({ error: errorKey(err) }));
        return;
      }
      askTutor({
        learner: { ...profile, learns: learnsCode },
        question,
        about: context.about ? { text: context.about.text.slice(0, 240), meaning: (context.about.meaning || '').slice(0, 360) } : null,
        situation: context.situation.slice(0, 120),
        history,
      })
        .then((answer) => settle({ a: answer }))
        .catch((err) => settle({ error: errorKey(err) }));
    },
    [profile, learnsCode, learns, context, agentMode, cards, progress],
  );

  // The question a page opened the sheet with is sent once, however often this effect runs again.
  useEffect(() => {
    aliveRef.current = true;
    if (opening && !startedRef.current) {
      startedRef.current = true;
      send(0, opening, []);
    }
    return () => {
      aliveRef.current = false;
    };
  }, [opening, send]);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
    return () => stopSpeaking();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [thread, busy]);

  const ask = (raw) => {
    const question = raw.trim().slice(0, 400);
    if (!question || busy) return;
    if (!live) {
      setDraft(question);
      openConnect();
      return;
    }
    const id = Date.now();
    const earlier = threadRef.current;
    setDraft('');
    setBusy(true);
    setThread((turns) => [...turns, { id, q: question, a: null, error: '' }]);
    send(id, question, earlier, agentMode);
  };

  const cardId = (phrase) => `${learnsCode}:ai:${phrase.text}`;
  const keep = (phrase) =>
    saveCard({ id: cardId(phrase), lang: learnsCode, locale: learns.locale, text: phrase.text, roman: phrase.roman || '', meaning: phrase.meaning || '', from: t('ai.name') });

  const suggestions = context.about ? [t('ask.explain'), t('ask.p1'), t('ask.p2')] : [t('ask.s1'), t('ask.s2'), t('ask.s3')];

  return (
    <div className="assist-layer is-tutor">
      <div className="assist-backdrop" onClick={closeTutor} />
      <aside ref={sheetRef} className="tutor" role="dialog" aria-modal="true" aria-labelledby="tutor-title" data-lenis-prevent>
        <header className="tutor-head">
          <div>
            <span className="label tutor-kicker">
              <Spark /> {t('ai.name')} · {learnsName}
            </span>
            <h2 id="tutor-title" className="tutor-title">
              <Rich text={t('ask.title')} />
            </h2>
          </div>
          <button type="button" id="tutor-close" className="assist-close" aria-label={t('nav.close')} onClick={closeTutor}>
            <span aria-hidden="true">×</span>
          </button>
        </header>

        <div className="tutor-bar">
          <button type="button" id="tutor-status" className={`tutor-status ${live ? 'is-live' : ''}`} onClick={openConnect}>
            <i className={`ai-dot ${live ? 'is-live' : ''}`} aria-hidden="true" />
            <span className="tutor-status-text">{live ? t('ai.connected', { model: health.model }) : t('ai.off')}</span>
            <span className="tutor-status-act">{live ? t('ai.change') : t('ai.connect')}</span>
          </button>
          <button
            type="button"
            id="tutor-agent-toggle"
            className={`tutor-agent-pill ${agentMode ? 'is-on' : ''}`}
            aria-pressed={agentMode}
            onClick={() => setAgentMode((v) => !v)}
          >
            {agentMode ? 'Agent On · Tools + RAG' : 'Agent Mode'}
          </button>
        </div>

        <div className="tutor-scroll">
          {context.about && (
            <div className="tutor-about">
              <span className="label">{t('ask.about')}</span>
              <p className="tutor-about-text" lang={learnsCode}>
                {context.about.text}
              </p>
              {context.about.meaning && <p className="tutor-about-meaning">{context.about.meaning}</p>}
            </div>
          )}

          {thread.length === 0 && (
            <div className="tutor-empty">
              <p>{live ? t('ask.sub', { lang: learnsName }) : t('ask.needs')}</p>
              <div className="tutor-suggest">
                {suggestions.map((text) => (
                  <button key={text} type="button" className="tutor-chip" onClick={() => ask(text)}>
                    {text}
                  </button>
                ))}
              </div>
            </div>
          )}

          {thread.map((turn) => (
            <article key={turn.id} className="tutor-turn">
              <p className="tutor-q">{turn.q}</p>
              {turn.error ? (
                <div className="tutor-a">
                  <p className="inline-error" role="alert">
                    {t(turn.error)}
                  </p>
                  {turn.error === 'error.badKey' || turn.error === 'error.needsModel' ? (
                    <button type="button" className="ghost-btn" onClick={openConnect}>
                      {t('ai.connect')}
                    </button>
                  ) : null}
                </div>
              ) : !turn.a ? (
                <p className="tutor-thinking" role="status">
                  <Spark /> {t('rp.thinking')}
                </p>
              ) : (
                <div className="tutor-a">
                  {turn.a.answer
                    .split(/\n+/)
                    .filter(Boolean)
                    .map((paragraph, index) => (
                      <p key={index} className="tutor-answer">
                        {paragraph}
                      </p>
                    ))}

                  {turn.a.examples.length > 0 && (
                    <ul className="tutor-examples" aria-label={t('ask.examples')}>
                      {turn.a.examples.map((phrase, index) => {
                        const playId = `tutor:${turn.id}:${index}`;
                        const saved = Boolean(cards[cardId(phrase)]);
                        return (
                          <li key={index} className="tutor-example">
                            <div>
                              <p className="tutor-example-text" lang={learnsCode}>
                                {phrase.text}
                              </p>
                              {phrase.roman && <p className="dline-roman">{phrase.roman}</p>}
                              <p className="tutor-example-meaning">{phrase.meaning}</p>
                            </div>
                            <div className="tutor-example-actions">
                              <button
                                type="button"
                                className={`ghost-btn ${speaking === playId ? 'is-on' : ''}`}
                                aria-label={`${t('act.play')}: ${phrase.text}`}
                                onClick={() => speak(phrase.text, learns.locale, { id: playId })}
                              >
                                <span aria-hidden="true">▶</span>
                              </button>
                              <button type="button" className={`ghost-btn ${saved ? 'is-saved' : ''}`} onClick={() => keep(phrase)}>
                                {saved ? `${t('act.saved')} ✓` : t('act.save')}
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {turn.a.tip && <p className="tutor-tip">{turn.a.tip}</p>}

                  {/* The course notes the answer rests on (server/notes.js): their titles are the terms themselves */}
                  {turn.a.sources?.length > 0 && (
                    <p className="tutor-sources">
                      <span className="tutor-sources-label">{t('ask.sources')}</span>
                      {turn.a.sources.map((source) => (
                        <span key={source.id} className="tutor-source" lang={learnsCode}>
                          {source.title}
                        </span>
                      ))}
                    </p>
                  )}

                  {turn.a.toolCalls?.length > 0 && (
                    <div className="tutor-agent-meta">
                      {turn.a.toolCalls.map((call, idx) => (
                        <span key={idx} className="tutor-tool-pill">
                          {call.name}
                        </span>
                      ))}
                      {turn.a.actions?.map((act, idx) =>
                        act.type === 'recommend_situation' && act.scenario?.id ? (
                          <Link key={`rec-${idx}`} to={`learn/${act.scenario.id}`} className="tutor-action-link" onClick={closeTutor}>
                            {act.scenario.title} →
                          </Link>
                        ) : null,
                      )}
                      {turn.a.trace ? (
                        <span className="tutor-trace-stat">
                          {turn.a.trace.ms}ms · {(turn.a.trace.tokens?.input ?? 0) + (turn.a.trace.tokens?.output ?? 0)} tok
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>
              )}
            </article>
          ))}
          <div ref={endRef} />
        </div>

        <form
          className="tutor-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (live) ask(draft);
            else openConnect();
          }}
        >
          <label htmlFor="tutor-input" className="sr-only">
            {t('ask.placeholder', { lang: learnsName })}
          </label>
          <input
            ref={inputRef}
            id="tutor-input"
            type="text"
            maxLength={400}
            autoComplete="off"
            placeholder={t('ask.placeholder', { lang: learnsName })}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" id="tutor-send" className="primary-btn" disabled={live && (busy || !draft.trim())}>
            {live ? t('ask.send') : t('ai.connect')}
          </button>
        </form>
      </aside>
    </div>
  );
}
