import { useEffect, useMemo, useRef, useState } from 'react';
import { SCENARIOS, forLearner, languageByCode, matches, scenarioById, similarity, wordsHeard } from '../../shared/index.js';
import KeyboardBar from '../components/KeyboardBar.jsx';
import ScenePicture from '../components/ScenePicture.jsx';
import Spark from '../components/Spark.jsx';
import { errorKey, useT } from '../i18n/index.js';
import { recapSession, sendTurn } from '../lib/api.js';
import { openConnect, openTutor } from '../lib/assist.js';
import { canListen, listen, setVoiceFor, speak, speakSequence, stopSpeaking, useSpeaking, useVoiceInfo } from '../lib/speech.js';
import { markStep, progressKey, saveCard, useStore } from '../lib/store.js';
import { navigate } from '../route.js';
import { Link } from '../router.jsx';

const STEPS = ['listen', 'speak', 'roleplay'];

/** How the server is told which situation this is: a built-in one by its id, one the model wrote in full. */
const situationOf = (scenario) =>
  scenario.custom
    ? {
        scenario: {
          title: scenario.title,
          role: scenario.role,
          goal: scenario.goal,
          lines: scenario.lines.map(({ who, text, roman, meaning }) => ({ who, text, roman, meaning })),
        },
      }
    : { scenarioId: scenario.id };

/** What the server needs for one turn. It keeps no state, so the whole conversation is sent each time. */
const turnPayload = (scenario, profile, history, message) => ({
  learner: profile,
  ...situationOf(scenario),
  history: history.map((m) => ({ role: m.role, text: m.text })),
  message,
});

/** What the learner said in a role-play, as the coach's notes are asked for: each line, and its correction if it had one. */
const saidTurns = (messages) =>
  messages
    .filter((m) => m.role === 'you')
    .slice(-20)
    .map((m) => {
      const ok = !m.feedback || m.feedback.ok;
      return { said: m.text.slice(0, 600), corrected: ok ? '' : (m.feedback.corrected || '').slice(0, 600), ok };
    });

/** The notes shown when the server could not be asked: the count, and the corrections that were made. */
const plainRecap = (turns) => ({
  score: { ok: turns.filter((turn) => turn.ok).length, total: turns.length },
  summary: '',
  strengths: [],
  fixes: turns
    .filter((turn) => turn.corrected)
    .slice(0, 3)
    .map((turn) => ({ said: turn.said, better: turn.corrected, why: '' })),
  next: null,
});

/** One situation, practised in three steps: listen, speak, role-play. */
export default function Practice({ id, health }) {
  const t = useT();
  const profile = useStore((s) => s.profile);
  const progress = useStore((s) => s.progress);
  const cards = useStore((s) => s.cards);
  const custom = useStore((s) => s.custom);
  const speaking = useSpeaking();

  const learns = languageByCode(profile.learns);
  const learnsName = t(`lang.${profile.learns}`);
  const voice = useVoiceInfo(learns.locale);

  const rawScenario = id === 'custom' ? custom : scenarioById(id) ?? SCENARIOS[0];
  const scenario = useMemo(() => (rawScenario ? forLearner(rawScenario, profile) : null), [rawScenario, profile]);

  const [step, setStep] = useState('listen');
  const [showMeaning, setShowMeaning] = useState(true);
  const [round, setRound] = useState(0); // "Start again" in the role-play begins a new round

  // Stop any audio when the step or the situation changes, and on leaving the page.
  useEffect(() => {
    stopSpeaking();
    return () => stopSpeaking();
  }, [step, id, profile.learns]);

  if (!scenario) {
    return (
      <div className="page page-practice">
        <main className="page-shell">
          <p className="page-sub">{t('prac.notFound')}</p>
          <Link to="learn" className="plus">
            {t('prac.back')}
          </Link>
        </main>
      </div>
    );
  }

  /** Built-in situations are named in the learner's language; one written by the model keeps its own title. */
  const titleOf = (s) => (s.custom ? s.title : t(`scene.${s.id}.title`));
  const title = titleOf(scenario);
  const blurb = scenario.custom ? scenario.blurb : t(`scene.${scenario.id}.blurb`);

  const done = progress[progressKey(profile.learns, scenario.id)] ?? {};
  const track = SCENARIOS.filter((s) => s.level === scenario.level);
  const pool = track.length > 1 ? track : SCENARIOS;
  const nextScenario = pool[(pool.findIndex((s) => s.id === scenario.id) + 1) % pool.length];

  const handleSave = (line, cardId = `${profile.learns}:${line.id}`) => {
    saveCard({
      id: cardId,
      lang: profile.learns,
      locale: learns.locale,
      text: line.text,
      roman: line.roman || '',
      meaning: line.meaning || '',
      from: title,
    });
  };

  /** Opens the tutor on one phrase of this situation, with the first question already asked. */
  const handleExplain = (line) => openTutor({ about: { text: line.text, meaning: line.meaning || '' }, situation: title, question: t('ask.explain') });

  const shared = { t, scenario, learns, learnsName, cards, speaking, showMeaning, onSave: handleSave, onExplain: handleExplain };

  return (
    <div className="page page-practice">
      <main className="page-shell is-lesson">
        <header className="prac-head">
          <div className="prac-top">
            <Link to="learn" id="prac-back" className="prac-back">
              <span aria-hidden="true">←</span> {t('prac.back')}
            </Link>
            <div className="prac-voice-bar">
              {voice.kind !== 'neural' && voice.options.length > 1 && (
                <select aria-label={t('voice.choose')} className="mini-select" value={voice.uri} onChange={(e) => setVoiceFor(learns.locale, e.target.value)}>
                  {voice.options.slice(0, 10).map((opt) => (
                    <option key={opt.uri} value={opt.uri}>
                      {opt.name}
                    </option>
                  ))}
                </select>
              )}
              <button type="button" id="prac-meanings" className={`ghost-btn ${showMeaning ? 'is-on' : ''}`} aria-pressed={showMeaning} onClick={() => setShowMeaning((v) => !v)}>
                {showMeaning ? t('prac.meaningsOn') : t('prac.meaningsOff')}
              </button>
            </div>
          </div>

          <div className="prac-title-row">
            <div className={`prac-badge ${speaking ? 'is-speaking' : ''}`} aria-hidden="true">
              <ScenePicture id={scenario.custom ? 'custom' : scenario.id} />
            </div>
            <div>
              <span className="prac-meta">
                {scenario.level} · {t(`level.${scenario.level}`)} · {learnsName}
              </span>
              <h1 className="prac-title">{title}</h1>
              <p className="prac-goal">{blurb}</p>
            </div>
          </div>

          <nav className="prac-tabs">
            {STEPS.map((s, i) => (
              <button
                key={s}
                id={`tab-${s}`}
                type="button"
                className={`prac-tab ${step === s ? 'is-active' : ''} ${done[s] ? 'is-done' : ''}`}
                aria-current={step === s ? 'step' : undefined}
                onClick={() => setStep(s)}
              >
                <span className="prac-tab-num">0{i + 1}</span>
                <span>{t(`step.${s}`)}</span>
                {done[s] && (
                  <span className="prac-check" aria-label={t('prac.done')}>
                    ✓
                  </span>
                )}
              </button>
            ))}
          </nav>
        </header>

        {step === 'listen' && (
          <ListenStep
            {...shared}
            onNext={() => {
              markStep(scenario.id, 'listen');
              setStep('speak');
            }}
          />
        )}

        {step === 'speak' && (
          <SpeakStep
            {...shared}
            onNext={() => {
              markStep(scenario.id, 'speak');
              setStep('roleplay');
            }}
            onSkip={() => setStep('roleplay')}
          />
        )}

        {step === 'roleplay' && (
          <RolePlayStep
            key={`${scenario.id}:${profile.learns}:${profile.speaks}:${profile.level}:${round}`}
            {...shared}
            title={title}
            profile={profile}
            health={health}
            onFinish={() => markStep(scenario.id, 'roleplay')}
            onRestart={() => setRound((n) => n + 1)}
            nextScenario={nextScenario}
            nextTitle={titleOf(nextScenario)}
          />
        )}
      </main>
    </div>
  );
}

/** The usage note under a phrase, in the learner's own language. */
const tipText = (t, tip) => t(`tip.${tip[0]}`, { text: tip[1] ?? '' });

/* ==================== STEP 1: LISTEN ==================== */

function ListenStep({ t, scenario, learns, cards, speaking, showMeaning, onSave, onExplain, onNext }) {
  const playingAll = Boolean(speaking && speaking.startsWith('seq:'));

  const togglePlayAll = () => {
    if (playingAll) {
      stopSpeaking();
      return;
    }
    speakSequence(
      scenario.lines.map((line) => ({ id: `seq:${line.id}`, text: line.text })),
      learns.locale,
    );
  };

  return (
    <section className="step-panel">
      <p className="step-help">{t('listen.help')}</p>

      <div className="step-bar">
        <button id="play-dialogue" type="button" className="primary-btn" onClick={togglePlayAll}>
          <span aria-hidden="true">{playingAll ? '■' : '▶'}</span> {playingAll ? t('act.stop') : t('listen.playAll')}
        </button>
        <button id="listen-next" type="button" className="plus" onClick={onNext}>
          {t('listen.next')}
        </button>
      </div>

      <ol className="dialogue-list">
        {scenario.lines.map((line) => {
          const isActive = speaking === line.id || speaking === `seq:${line.id}` || speaking === `slow:${line.id}`;
          const saved = Boolean(cards[`${learns.code}:${line.id}`]);
          return (
            <li key={line.id} className={`dline ${line.who === 'you' ? 'is-you' : 'is-them'} ${isActive ? 'is-speaking' : ''}`}>
              <div className="dline-who">{line.who === 'you' ? t('who.you') : t('who.them')}</div>

              <div className="dline-content">
                <button type="button" className="dline-text" lang={learns.code} onClick={() => speak(line.text, learns.locale, { id: line.id })}>
                  {line.text}
                </button>
                {line.roman && <p className="dline-roman">{line.roman}</p>}
                {showMeaning && <p className="dline-meaning">{line.meaning}</p>}
                {line.tip && <p className="dline-tip">{tipText(t, line.tip)}</p>}
              </div>

              <div className="dline-actions">
                <button type="button" className={`ghost-btn ${speaking === line.id ? 'is-on' : ''}`} onClick={() => speak(line.text, learns.locale, { id: line.id })}>
                  <span aria-hidden="true">▶</span> {t('act.play')}
                </button>
                <button
                  type="button"
                  className={`ghost-btn ${speaking === `slow:${line.id}` ? 'is-on' : ''}`}
                  onClick={() => speak(line.text, learns.locale, { slow: true, id: `slow:${line.id}` })}
                >
                  {t('act.slow')}
                </button>
                <button type="button" className={`ghost-btn ${saved ? 'is-saved' : ''}`} onClick={() => onSave(line)}>
                  {saved ? `${t('act.saved')} ✓` : t('act.save')}
                </button>
                <button type="button" className="ghost-btn is-ai" onClick={() => onExplain(line)}>
                  <Spark /> {t('ask.explainBtn')}
                </button>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="step-footer is-end">
        <button type="button" className="primary-btn" onClick={onNext}>
          {t('listen.next')} <span aria-hidden="true">→</span>
        </button>
      </div>
    </section>
  );
}

/* ==================== STEP 2: SPEAK ==================== */

/** From this score (in percent) a failed attempt is called "almost"; below it, simply "try again". */
const CLOSE = 60;

function SpeakStep({ t, scenario, learns, learnsName, cards, speaking, showMeaning, onSave, onExplain, onNext, onSkip }) {
  const prompts = useMemo(
    () => scenario.lines.map((line, i) => ({ line, cue: i > 0 ? scenario.lines[i - 1] : null })).filter((entry) => entry.line.who === 'you'),
    [scenario.lines],
  );

  const [index, setIndex] = useState(0);
  const [hidePhrase, setHidePhrase] = useState(false);
  const [draft, setDraft] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState(''); // a code from lib/speech.js
  const stopMicRef = useRef(null);

  useEffect(() => () => stopMicRef.current?.(), []);

  const current = prompts[index] ?? prompts[0];
  const score = submitted ? Math.round(similarity(submitted, current.line.text) * 100) : null;
  const passed = submitted ? matches(submitted, current.line.text) : false;
  const words = submitted ? wordsHeard(submitted, current.line.text) : [];
  const saved = Boolean(cards[`${learns.code}:${current.line.id}`]);
  const isLast = index >= prompts.length - 1;

  const goTo = (nextIndex) => {
    stopMicRef.current?.();
    setRecording(false);
    setIndex(nextIndex);
    setDraft('');
    setSubmitted('');
    setMicError('');
  };

  const toggleMic = () => {
    if (recording) {
      stopMicRef.current?.();
      setRecording(false);
      return;
    }
    setMicError('');
    setSubmitted('');
    setRecording(true);
    let latest = '';
    stopMicRef.current = listen(learns.locale, {
      onText: (text) => {
        latest = text;
        setDraft(text);
      },
      onError: (code) => setMicError(code),
      onEnd: () => {
        setRecording(false);
        if (latest.trim()) setSubmitted(latest.trim());
      },
    });
  };

  const handleCheck = (event) => {
    event.preventDefault();
    if (draft.trim()) setSubmitted(draft.trim());
  };

  return (
    <section className="step-panel speak-panel">
      <p className="step-help">{t('speak.help')}</p>

      <div className="step-bar">
        <span className="step-count">{t('speak.progress', { n: index + 1, total: prompts.length })}</span>
        <div className="step-bar-actions">
          <button type="button" className={`ghost-btn ${hidePhrase ? 'is-on' : ''}`} aria-pressed={hidePhrase} onClick={() => setHidePhrase((v) => !v)}>
            {hidePhrase ? t('speak.show') : t('speak.hide')}
          </button>
          <button type="button" id="speak-skip" className="plus" onClick={onSkip}>
            {t('speak.skip')}
          </button>
        </div>
      </div>

      {current.cue && (
        <div className="speak-cue">
          <span className="label">{t('speak.theySay')}</span>
          <div className="speak-cue-row">
            <div>
              <p className="speak-cue-text" lang={learns.code}>
                {current.cue.text}
              </p>
              {current.cue.roman && <p className="dline-roman">{current.cue.roman}</p>}
              {showMeaning && <p className="dline-meaning">{current.cue.meaning}</p>}
            </div>
            <button type="button" className={`ghost-btn ${speaking === 'cue' ? 'is-on' : ''}`} onClick={() => speak(current.cue.text, learns.locale, { id: 'cue' })}>
              <span aria-hidden="true">▶</span> {t('act.hear')}
            </button>
          </div>
        </div>
      )}

      <div className="speak-target">
        <span className="label">{t('speak.yourTurn')}</span>

        {hidePhrase ? (
          <p className="speak-hidden">{t('speak.recall', { meaning: current.line.meaning, lang: learnsName })}</p>
        ) : (
          <>
            <p className="speak-phrase" lang={learns.code}>
              {current.line.text}
            </p>
            {current.line.roman && <p className="dline-roman">{current.line.roman}</p>}
            {showMeaning && <p className="dline-meaning">{current.line.meaning}</p>}
            {current.line.tip && <p className="dline-tip">{tipText(t, current.line.tip)}</p>}
          </>
        )}

        <div className="speak-audio-row">
          <button type="button" className={`ghost-btn ${speaking === 'model' ? 'is-on' : ''}`} onClick={() => speak(current.line.text, learns.locale, { id: 'model' })}>
            <span aria-hidden="true">▶</span> {t('act.hear')}
          </button>
          <button
            type="button"
            className={`ghost-btn ${speaking === 'model-slow' ? 'is-on' : ''}`}
            onClick={() => speak(current.line.text, learns.locale, { slow: true, id: 'model-slow' })}
          >
            {t('act.slow')}
          </button>
          <button type="button" className={`ghost-btn ${saved ? 'is-saved' : ''}`} onClick={() => onSave(current.line)}>
            {saved ? `${t('act.saved')} ✓` : t('act.save')}
          </button>
          <button type="button" className="ghost-btn is-ai" onClick={() => onExplain(current.line)}>
            <Spark /> {t('ask.explainBtn')}
          </button>
        </div>
      </div>

      {/* The microphone, with typing as the alternative */}
      <div className="speak-input">
        {canListen && (
          <button id="speak-mic" type="button" className={`mic-btn ${recording ? 'is-live' : ''}`} onClick={toggleMic}>
            <span className="mic-dot" aria-hidden="true" />
            {recording ? t('speak.micLive') : t('speak.mic')}
          </button>
        )}

        <form className="speak-form" onSubmit={handleCheck}>
          <label htmlFor="speak-draft" className="sr-only">
            {t('speak.type')}
          </label>
          <input
            id="speak-draft"
            type="text"
            lang={learns.code}
            placeholder={canListen ? t('speak.typeOr') : t('speak.type')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button id="speak-check" type="submit" className="primary-btn" disabled={!draft.trim()}>
            {t('act.check')}
          </button>
        </form>
        <KeyboardBar key={learns.code} id="speak-kb" lang={learns.code} value={draft} onChange={setDraft} />

        {micError && (
          <p className="inline-error" role="alert">
            {t(`mic.${micError}`)}
          </p>
        )}
      </div>

      {submitted && (
        <div id="speak-result" className={`speak-result ${passed ? 'is-pass' : 'is-retry'}`} role="status">
          <div className="speak-result-head">
            <strong>{t(passed ? 'speak.pass' : score >= CLOSE ? 'speak.retry' : 'speak.far', { score })}</strong>
            <span className="speak-heard">{t('speak.youSaid', { text: submitted })}</span>
          </div>
          <p className="word-chips">
            {words.map((w, i) => (
              <span key={i} className={`wchip ${w.ok ? 'is-ok' : 'is-miss'}`}>
                {w.word}
              </span>
            ))}
          </p>
        </div>
      )}

      <div className="step-footer">
        <button type="button" className="ghost-btn" disabled={index === 0} onClick={() => goTo(index - 1)}>
          <span aria-hidden="true">←</span> {t('act.previous')}
        </button>
        {isLast ? (
          <button id="speak-finish" type="button" className="primary-btn" onClick={onNext}>
            {t('speak.toRoleplay')} <span aria-hidden="true">→</span>
          </button>
        ) : (
          <button id="speak-next" type="button" className="primary-btn" onClick={() => goTo(index + 1)}>
            {t('speak.nextLine')} <span aria-hidden="true">→</span>
          </button>
        )}
      </div>
    </section>
  );
}

/* ==================== STEP 3: ROLE-PLAY ==================== */

function RolePlayStep({ t, scenario, title, profile, learns, learnsName, health, cards, speaking, showMeaning, onSave, onFinish, onRestart, nextScenario, nextTitle }) {
  const live = health?.mode === 'live';
  const learnerOpens = scenario.lines[0]?.who === 'you';

  const [messages, setMessages] = useState([]);
  const [hint, setHint] = useState(() => {
    const first = scenario.lines[0];
    return learnerOpens ? { text: first.text, roman: first.roman, meaning: first.meaning } : null;
  });
  const [showHint, setShowHint] = useState(false);
  const [done, setDone] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(!learnerOpens);
  const [error, setError] = useState(''); // a key in src/i18n
  const [recording, setRecording] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [recap, setRecap] = useState(null); // the coach's notes once the conversation is over: { busy, notes }

  const stopMicRef = useRef(null);
  const endRef = useRef(null);

  // When the other person speaks first, ask for their opening line. This component is
  // re-created (see its `key`) whenever the situation, the learner's choices or the round change.
  useEffect(() => {
    if (learnerOpens) return undefined;
    let cancelled = false;
    sendTurn(turnPayload(scenario, profile, [], ''))
      .then((res) => {
        if (cancelled) return;
        setMessages([{ id: 'open', role: 'them', ...res.reply }]);
        setHint(res.hint);
        if (res.reply?.text) speak(res.reply.text, learns.locale, { id: 'open' });
      })
      .catch((err) => {
        if (!cancelled) setError(errorKey(err));
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [learnerOpens, scenario, profile, learns.locale]);

  useEffect(() => () => stopMicRef.current?.(), []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length, busy]);

  /**
   * Asks for notes on the whole conversation. With a model they are written for this learner;
   * without one the server only counts, and the page says the rest in its own words.
   */
  const askForNotes = (said) => {
    const turns = saidTurns(said);
    setRecap({ busy: true, notes: null });
    recapSession({ learner: profile, ...situationOf(scenario), turns })
      .then((notes) => setRecap({ busy: false, notes }))
      .catch(() => setRecap({ busy: false, notes: plainRecap(turns) }));
  };

  const submitMessage = async (rawText) => {
    const text = rawText.trim();
    if (!text || busy) return;
    setDraft('');
    setError('');
    setShowHint(false);

    const history = messages;
    const userId = `u-${Date.now()}`;
    setMessages((prev) => [...prev, { id: userId, role: 'you', text, pending: true }]);
    setBusy(true);

    try {
      const res = await sendTurn(turnPayload(scenario, profile, history, text));
      const replyId = `t-${Date.now()}`;
      const feedback = res.feedback && { ...res.feedback, scripted: res.trace?.mode === 'demo' };
      setMessages((prev) => [
        ...prev.map((m) => (m.id === userId ? { ...m, pending: false, feedback } : m)),
        ...(res.reply?.text ? [{ id: replyId, role: 'them', ...res.reply }] : []),
      ]);
      setHint(res.hint);
      if (res.done) {
        setDone(true);
        onFinish();
        askForNotes([...history, { role: 'you', text, feedback }]);
      }
      if (autoSpeak && res.reply?.text) speak(res.reply.text, learns.locale, { id: replyId });
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== userId));
      setDraft(text);
      setError(errorKey(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleMic = () => {
    if (recording) {
      stopMicRef.current?.();
      setRecording(false);
      return;
    }
    setError('');
    setRecording(true);
    stopMicRef.current = listen(learns.locale, {
      onText: (text) => setDraft(text),
      onError: (code) => setError(`mic.${code}`),
      onEnd: () => setRecording(false),
    });
  };

  const restart = () => {
    stopSpeaking();
    onRestart();
  };

  /** A correction worth keeping: saved as the scripted line when it is one, so its meaning follows the learner's language. */
  const fixCard = (m) => {
    const scripted = scenario.lines.find((line) => line.text === m.feedback.corrected);
    if (scripted) return { id: `${learns.code}:${scripted.id}`, line: scripted };
    return {
      id: `${learns.code}:fix:${m.feedback.corrected}`,
      line: { text: m.feedback.corrected, roman: '', meaning: (!m.feedback.scripted && m.feedback.note) || m.text },
    };
  };

  return (
    <section className="step-panel roleplay-panel">
      <p className="step-help">{t('rp.help', { lang: learnsName })}</p>

      <div className="step-bar">
        {live ? (
          <button type="button" id="rp-ai-state" className="ai-state" onClick={openConnect}>
            <i className="ai-dot is-live" aria-hidden="true" />
            <span>{t('ai.connected', { model: health.model })}</span>
            <u>{t('ai.change')}</u>
          </button>
        ) : (
          <span />
        )}
        <div className="step-bar-actions">
          <button type="button" className={`ghost-btn ${autoSpeak ? 'is-on' : ''}`} aria-pressed={autoSpeak} onClick={() => setAutoSpeak((v) => !v)}>
            {autoSpeak ? t('rp.voiceOn') : t('rp.voiceOff')}
          </button>
          <button type="button" id="rp-restart" className="ghost-btn" onClick={restart}>
            {t('rp.restart')}
          </button>
        </div>
      </div>

      {!live && (
        <div className="demo-banner">
          <p>{t('rp.demo')}</p>
          <button type="button" id="rp-connect" className="ghost-btn is-ai" onClick={openConnect}>
            <Spark /> {t('ai.connect')}
          </button>
        </div>
      )}

      <div className="chat-log" aria-live="polite">
        {messages.length === 0 && !busy && (
          <div className="chat-empty">
            <strong>{t('rp.youFirst')}</strong>
            <p>{t('rp.youFirstBody', { lang: learnsName })}</p>
          </div>
        )}

        {messages.map((m) => {
          const fix = m.feedback && !m.feedback.ok ? fixCard(m) : null;
          const fixSaved = fix ? Boolean(cards[fix.id]) : false;
          return (
            <div key={m.id} className={`msg ${m.role === 'you' ? 'is-you' : 'is-them'}`}>
              <div className="msg-head">
                <span className="msg-who">{m.role === 'you' ? t('who.you') : t('who.partner')}</span>
                {m.role === 'them' && (
                  <span className="msg-audio">
                    <button type="button" className={`ghost-btn ${speaking === m.id ? 'is-on' : ''}`} onClick={() => speak(m.text, learns.locale, { id: m.id })}>
                      <span aria-hidden="true">▶</span> {t('act.play')}
                    </button>
                    <button
                      type="button"
                      className={`ghost-btn ${speaking === `slow:${m.id}` ? 'is-on' : ''}`}
                      onClick={() => speak(m.text, learns.locale, { slow: true, id: `slow:${m.id}` })}
                    >
                      {t('act.slow')}
                    </button>
                  </span>
                )}
              </div>

              <p className="msg-text" lang={learns.code}>
                {m.text}
              </p>
              {m.roman && <p className="dline-roman">{m.roman}</p>}
              {showMeaning && m.meaning && <p className="dline-meaning">{m.meaning}</p>}

              {m.feedback && (
                <div className={`msg-feedback ${m.feedback.ok ? 'is-ok' : 'is-fix'}`}>
                  {m.feedback.ok ? (
                    <span>✓ {t('rp.good')}</span>
                  ) : (
                    <>
                      <div className="fix-top">
                        <span className="fix-label">{t('rp.better')}</span>
                        <span className="fix-actions">
                          <button type="button" className={`ghost-btn ${fixSaved ? 'is-saved' : ''}`} onClick={() => onSave(fix.line, fix.id)}>
                            {fixSaved ? `${t('act.saved')} ✓` : t('rp.saveFix')}
                          </button>
                          <button
                            type="button"
                            className="ghost-btn is-ai"
                            onClick={() => openTutor({ about: { text: m.feedback.corrected, meaning: '' }, situation: title, question: t('ask.why', { said: m.text }) })}
                          >
                            <Spark /> {t('ask.explainBtn')}
                          </button>
                        </span>
                      </div>
                      <p className="fix-sentence" lang={learns.code}>
                        {m.feedback.corrected}
                      </p>
                      {m.feedback.scripted ? <p className="fix-note">{t('rp.demoNote')}</p> : m.feedback.note && <p className="fix-note">{m.feedback.note}</p>}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {busy && (
          <div className="msg is-them is-thinking">
            <span>{t('rp.thinking')}</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {hint && !done && (
        <div className="hint-strip">
          <button id="rp-hint-toggle" type="button" className="ghost-btn" aria-expanded={showHint} onClick={() => setShowHint((v) => !v)}>
            {showHint ? t('rp.hideHint') : t('rp.hint')}
          </button>

          {showHint && (
            <div className="hint-body">
              <div>
                <p className="hint-text" lang={learns.code}>
                  {hint.text}
                </p>
                {hint.roman && <p className="dline-roman">{hint.roman}</p>}
                {hint.meaning && <p className="dline-meaning">{hint.meaning}</p>}
              </div>
              <div className="hint-actions">
                <button type="button" className="ghost-btn" onClick={() => speak(hint.text, learns.locale, { id: 'hint' })}>
                  <span aria-hidden="true">▶</span> {t('act.hear')}
                </button>
                <button id="rp-use-hint" type="button" className="ghost-btn" onClick={() => setDraft(hint.text)}>
                  {t('rp.useHint')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <p className="inline-error" role="alert">
          {t(error)}
        </p>
      )}

      {done ? (
        <>
          {recap && (
            <section id="rp-recap" className="recap" aria-live="polite">
              <header className="recap-head">
                <span className="label recap-kicker">
                  <Spark /> {t('recap.title')}
                </span>
                {recap.notes && <span className="recap-score">{t('recap.score', { ok: recap.notes.score.ok, total: recap.notes.score.total })}</span>}
              </header>
              {recap.busy ? (
                <p className="tutor-thinking" role="status">
                  <Spark /> {t('recap.busy')}
                </p>
              ) : (
                <RecapNotes t={t} notes={recap.notes} learns={learns} cards={cards} speaking={speaking} live={live} onSave={onSave} />
              )}
            </section>
          )}

          <div className="done-banner" role="status">
            <div>
              <strong>{t('rp.complete')}</strong>
              <p>{t('rp.completeBody', { scene: title, lang: learnsName })}</p>
            </div>
            <div className="done-actions">
              <button type="button" className="ghost-btn" onClick={restart}>
                {t('rp.again')}
              </button>
              <Link to="review" className="ghost-btn">
                {t('rp.toReview')}
              </Link>
              <button type="button" id="rp-next" className="primary-btn" onClick={() => navigate(`learn/${nextScenario.id}`)}>
                {t('rp.next', { scene: nextTitle })} <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="composer-wrap">
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              submitMessage(draft);
            }}
          >
            {canListen && (
              <button type="button" id="rp-mic" className={`ghost-btn ${recording ? 'is-live' : ''}`} onClick={toggleMic}>
                {recording ? `● ${t('act.stop')}` : t('rp.mic')}
              </button>
            )}
            <label htmlFor="rp-input" className="sr-only">
              {t('rp.reply', { lang: learnsName })}
            </label>
            <input
              id="rp-input"
              type="text"
              lang={learns.code}
              placeholder={t('rp.reply', { lang: learnsName })}
              value={draft}
              disabled={busy}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button id="rp-send" type="submit" className="primary-btn" disabled={busy || !draft.trim()}>
              {t('rp.send')}
            </button>
          </form>
          <KeyboardBar key={learns.code} id="rp-kb" lang={learns.code} value={draft} onChange={setDraft} />
        </div>
      )}
    </section>
  );
}

/**
 * The coach's notes after a role-play: a sentence on how it went, what was done well, the
 * corrections worth another look, and one phrase to try next time. With no model connected
 * the server only counts (see /api/recap), so the sentence comes from this page instead.
 */
function RecapNotes({ t, notes, learns, cards, speaking, live, onSave }) {
  const { score, summary, strengths, fixes, next } = notes;
  const nextId = next ? `${learns.code}:ai:${next.text}` : '';
  const nextSaved = next ? Boolean(cards[nextId]) : false;

  return (
    <>
      <p className="recap-summary">{summary || t(score.ok === score.total ? 'recap.plain.all' : 'recap.plain.some')}</p>

      {strengths.length > 0 && (
        <div className="recap-block">
          <span className="label">{t('recap.strengths')}</span>
          <ul className="recap-strengths">
            {strengths.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {fixes.length > 0 && (
        <div className="recap-block">
          <span className="label">{t('recap.fixes')}</span>
          <ul className="recap-fixes">
            {fixes.map((fix, i) => (
              <li key={i} className="recap-fix">
                <p className="recap-said">{fix.said}</p>
                <p className="recap-better" lang={learns.code}>
                  {fix.better}
                </p>
                {fix.why && <p className="recap-why">{fix.why}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {next && (
        <div className="recap-block recap-next">
          <span className="label">{t('recap.next')}</span>
          <p className="recap-better" lang={learns.code}>
            {next.text}
          </p>
          {next.roman && <p className="dline-roman">{next.roman}</p>}
          <p className="dline-meaning">{next.meaning}</p>
          <div className="recap-actions">
            <button type="button" className={`ghost-btn ${speaking === 'recap-next' ? 'is-on' : ''}`} onClick={() => speak(next.text, learns.locale, { id: 'recap-next' })}>
              <span aria-hidden="true">▶</span> {t('act.hear')}
            </button>
            <button type="button" className={`ghost-btn ${nextSaved ? 'is-saved' : ''}`} onClick={() => onSave(next, nextId)}>
              {nextSaved ? `${t('act.saved')} ✓` : t('act.save')}
            </button>
          </div>
        </div>
      )}

      {!live && (
        <div className="recap-connect">
          <p>{t('recap.connect')}</p>
          <button type="button" className="ghost-btn is-ai" onClick={openConnect}>
            <Spark /> {t('ai.connect')}
          </button>
        </div>
      )}
    </>
  );
}
