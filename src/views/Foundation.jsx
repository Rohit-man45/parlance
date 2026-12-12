import { useEffect, useMemo, useRef, useState } from 'react';
import { FOUNDATIONS, foundationFor, languageByCode, matches, normalise, similarity, wordsHeard } from '../../shared/index.js';
import KeyboardBar from '../components/KeyboardBar.jsx';
import ScenePicture from '../components/ScenePicture.jsx';
import WritePad from '../components/WritePad.jsx';
import { useT } from '../i18n/index.js';
import { canListen, listen, speak, speakSequence, stopSpeaking, useSpeaking } from '../lib/speech.js';
import { isFoundationDone, markFoundation, saveCard, setProfile, useStore } from '../lib/store.js';
import { navigate } from '../route.js';
import { Link } from '../router.jsx';

const CLOSE = 60;

/** Thin glowing progress rail with clickable pips so a learner always knows where they are. */
function LessonMeter({ index, total, doneMap, items, onSelect }) {
  const pct = Math.round(((index + 1) / Math.max(1, total)) * 100);
  return (
    <div className="lesson-meter" aria-hidden="true">
      <div className="lesson-meter-track">
        <div className="lesson-meter-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="lesson-pips">
        {items.map((item, i) => (
          <button
            key={item.id}
            type="button"
            tabIndex={-1}
            className={`lesson-pip ${i === index ? 'is-now' : ''} ${doneMap?.[item.id] ? 'is-done' : ''}`}
            onClick={() => onSelect(i)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Live character-by-character spelling feedback as the learner types.
 * Normalises Latin accents and case per character so typing "cafe" lights up "café" cleanly.
 */
function LiveSpelling({ target, typed, lang }) {
  const expected = Array.from(target);
  const got = Array.from(typed);
  const same = (a, b) => normalise(a) === normalise(b) || a.toLowerCase() === b.toLowerCase();

  return (
    <div className="live-spell" lang={lang} aria-hidden="true">
      {expected.map((ch, i) => {
        let cls = 'is-wait';
        if (i < got.length) cls = same(got[i], ch) ? 'is-hit' : 'is-err';
        else if (i === got.length) cls = 'is-cur';
        return (
          <span key={i} className={`live-ch ${cls}`}>
            {ch === ' ' ? '\u00A0' : ch}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Beginner teacher-guided lessons, in natural learning order:
 *   01 sounds      Hear sounds, draw/trace letters, type a word
 *   02 words       First words (Hello, Thank you, Please...): hear, say, type, quick recall
 *   03 sentences   Word-by-word sentence building with word tiles, then type & say
 *   04 paragraphs  Short 3-sentence paragraphs: listen, then speak aloud word by word
 */
export default function Foundation({ id }) {
  const t = useT();
  const profile = useStore((s) => s.profile);
  const progress = useStore((s) => s.progress);
  const cards = useStore((s) => s.cards);
  const speaking = useSpeaking();

  const learns = languageByCode(profile.learns);
  const learnsName = t(`lang.${profile.learns}`);
  const meta = FOUNDATIONS.find((f) => f.id === id) ?? FOUNDATIONS[0];
  const data = useMemo(() => foundationFor(meta.id, profile), [meta.id, profile]);

  useEffect(() => {
    stopSpeaking();
    return () => stopSpeaking();
  }, [meta.id, profile.learns]);

  const idx = FOUNDATIONS.findIndex((f) => f.id === meta.id);
  const nextModule = FOUNDATIONS[idx + 1] ?? null;

  const finishModule = () => {
    markFoundation(meta.id);
    if (nextModule) {
      navigate(`foundation/${nextModule.id}`);
    } else {
      setProfile({ level: 'B1' });
      navigate('learn');
    }
  };

  const handleSave = (item) => {
    saveCard({
      id: `${profile.learns}:${item.id}`,
      lang: profile.learns,
      locale: learns.locale,
      text: item.text,
      roman: item.roman || '',
      meaning: item.meaning || '',
      from: t(`found.${meta.id}.title`),
    });
  };

  return (
    <div className="page page-foundation">
      <main className="page-shell is-lesson">
        <header className="prac-head">
          <div className="prac-top">
            <Link to="learn" id="found-back" className="prac-back">
              <span aria-hidden="true">←</span> {t('found.back')}
            </Link>
          </div>

          <div className="prac-title-row">
            <div className={`prac-badge ${speaking ? 'is-speaking' : ''}`} aria-hidden="true">
              <ScenePicture id={meta.id} />
            </div>
            <div>
              <span className="prac-meta">
                A1 · {t('level.A1')} · {learnsName}
              </span>
              <h1 className="prac-title">{t(`found.${meta.id}.title`)}</h1>
              <p className="prac-goal">{t(`found.${meta.id}.blurb`)}</p>
            </div>
          </div>

          <nav className="prac-tabs is-four">
            {FOUNDATIONS.map((f) => {
              const done = isFoundationDone(progress, profile.learns, f.id);
              return (
                <button
                  key={f.id}
                  id={`ftab-${f.id}`}
                  type="button"
                  className={`prac-tab ${meta.id === f.id ? 'is-active' : ''} ${done ? 'is-done' : ''}`}
                  aria-current={meta.id === f.id ? 'step' : undefined}
                  onClick={() => navigate(`foundation/${f.id}`)}
                >
                  <span className="prac-tab-num">0{f.step}</span>
                  <span>{t(`found.${f.id}.short`)}</span>
                  {done && (
                    <span className="prac-check" aria-label={t('prac.done')}>
                      ✓
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </header>

        {meta.id === 'sounds' && <SoundsLesson key={learns.code} items={data.items} learns={learns} speaking={speaking} onFinish={finishModule} />}
        {meta.id === 'words' && <WordsLesson key={learns.code} items={data.items} learns={learns} speaking={speaking} cards={cards} onSave={handleSave} onFinish={finishModule} />}
        {meta.id === 'sentences' && <SentencesLesson key={learns.code} items={data.items} learns={learns} speaking={speaking} cards={cards} onSave={handleSave} onFinish={finishModule} />}
        {meta.id === 'paragraphs' && <ParagraphsLesson key={learns.code} items={data.items} learns={learns} speaking={speaking} cards={cards} onSave={handleSave} onFinish={finishModule} />}
      </main>
    </div>
  );
}

/* ==================== 01. SOUNDS & LETTERS (HEAR, DRAW, TYPE) ==================== */

function SoundsLesson({ items, learns, speaking, onFinish }) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState('draw'); // 'draw' | 'type' — keeps the whole studio above the fold
  const [drawn, setDrawn] = useState({});
  const [typedMap, setTypedMap] = useState({});
  const [draft, setDraft] = useState('');
  const [checked, setChecked] = useState('');

  const item = items[index];
  const isLast = index === items.length - 1;
  const liveOk = draft.trim().length > 0 && matches(draft.trim(), item.word);
  const typedOk = liveOk || (checked ? matches(checked, item.word) : false);
  const completed = Object.fromEntries(items.map((it) => [it.id, Boolean(drawn[it.id] || typedMap[it.id])]));

  const goTo = (next) => {
    stopSpeaking();
    setIndex(next);
    setDraft('');
    setChecked('');
  };

  const updateDraft = (value) => {
    setDraft(value);
    if (value.trim() && matches(value.trim(), item.word)) {
      setTypedMap((m) => ({ ...m, [item.id]: true }));
    }
  };

  return (
    <section className="step-panel">
      <p className="step-help">{t('found.sounds.help')}</p>
      <LessonMeter index={index} total={items.length} doneMap={completed} items={items} onSelect={goTo} />

      <div className="step-bar">
        <span className="step-count">{t('found.progress', { n: index + 1, total: items.length })}</span>
        <div className="step-bar-actions">
          <button type="button" className={`ghost-btn ${speaking === item.id ? 'is-on' : ''}`} onClick={() => speak(item.speak, learns.locale, { id: item.id })}>
            <span aria-hidden="true">▶</span> {t('act.hear')}
          </button>
          <button type="button" className={`ghost-btn ${speaking === `slow:${item.id}` ? 'is-on' : ''}`} onClick={() => speak(item.speak, learns.locale, { slow: true, id: `slow:${item.id}` })}>
            {t('act.slow')}
          </button>
        </div>
      </div>

      <div key={item.id} className="sound-grid is-enter">
        <div className="sound-card">
          <div>
            <span className="label">{t('found.sounds.letter')}</span>
            <button
              type="button"
              className="sound-glyph-btn"
              lang={learns.code}
              onClick={() => speak(item.speak, learns.locale, { id: item.id })}
              title={t('act.hear')}
            >
              <span className="sound-glyph">{item.char}</span>
            </button>
            <p className="sound-cue">{item.cue}</p>
          </div>
          <div className="sound-example">
            <span className="label">{t('found.sounds.example')}</span>
            <button type="button" className="dline-text" lang={learns.code} onClick={() => speak(item.word, learns.locale, { id: `ex:${item.id}` })}>
              {item.word}
            </button>
            {item.roman && <p className="dline-roman">{item.roman}</p>}
          </div>
        </div>

        <div className="sound-draw">
          <div className="studio-modes" role="tablist">
            <button
              id="mode-draw"
              type="button"
              role="tab"
              aria-selected={mode === 'draw'}
              className={`studio-mode ${mode === 'draw' ? 'is-on' : ''}`}
              onClick={() => setMode('draw')}
            >
              <span>{t('found.sounds.draw')}</span>
              {drawn[item.id] && <span className="prac-check">✓</span>}
            </button>
            <button
              id="mode-type"
              type="button"
              role="tab"
              aria-selected={mode === 'type'}
              className={`studio-mode ${mode === 'type' ? 'is-on' : ''}`}
              onClick={() => setMode('type')}
            >
              <span>{t('found.sounds.typeWord', { word: item.word })}</span>
              {typedMap[item.id] && <span className="prac-check">✓</span>}
            </button>
          </div>

          {mode === 'draw' ? (
            <WritePad key={item.id} text={item.char} lang={learns.code} onPass={() => setDrawn((d) => ({ ...d, [item.id]: true }))} />
          ) : (
            <div className="studio-type">
              <LiveSpelling target={item.word} typed={draft} lang={learns.code} />
              <form
                className="speak-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.trim()) {
                    setChecked(draft.trim());
                    if (matches(draft.trim(), item.word)) setTypedMap((m) => ({ ...m, [item.id]: true }));
                  }
                }}
              >
                <input id="sound-draft" type="text" lang={learns.code} value={draft} placeholder={item.word} onChange={(e) => updateDraft(e.target.value)} />
                <button id="sound-check" type="submit" className="primary-btn" disabled={!draft.trim()}>
                  {t('act.check')}
                </button>
              </form>
              <KeyboardBar key={learns.code} id="sound-kb" lang={learns.code} value={draft} onChange={updateDraft} defaultOpen />
              {(checked || liveOk) && (
                <p className={`found-feedback ${typedOk ? 'is-ok' : 'is-miss'}`} role="status">
                  {typedOk ? t('found.great') : t('found.tryWord', { word: item.word })}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="step-footer">
        <button type="button" className="ghost-btn" disabled={index === 0} onClick={() => goTo(index - 1)}>
          <span aria-hidden="true">←</span> {t('act.previous')}
        </button>
        {isLast ? (
          <button id="found-finish" type="button" className="primary-btn" onClick={onFinish}>
            {t('found.toWords')} <span aria-hidden="true">→</span>
          </button>
        ) : (
          <button id="found-next" type="button" className="primary-btn" onClick={() => goTo(index + 1)}>
            {t('found.nextSound')} <span aria-hidden="true">→</span>
          </button>
        )}
      </div>
    </section>
  );
}

/* ==================== 02. FIRST WORDS (HEAR, SAY, TYPE, RECALL) ==================== */

function WordsLesson({ items, learns, speaking, cards, onSave, onFinish }) {
  const t = useT();
  const [phase, setPhase] = useState('learn'); // 'learn' | 'quiz'
  const [index, setIndex] = useState(0);
  const [doneMap, setDoneMap] = useState({});
  const [draft, setDraft] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState('');
  const [quizIdx, setQuizIdx] = useState(0);
  const [picked, setPicked] = useState(null);
  const stopMicRef = useRef(null);

  useEffect(() => () => stopMicRef.current?.(), []);

  if (phase === 'quiz') {
    const target = items[quizIdx];
    const choices = [items[quizIdx], items[(quizIdx + 1) % items.length], items[(quizIdx + 2) % items.length]].sort((a, b) => a.id.localeCompare(b.id));
    const right = picked === target.id;
    const isLastQuiz = quizIdx === items.length - 1;

    return (
      <section className="step-panel">
        <p className="step-help">{t('found.words.quizHelp')}</p>
        <LessonMeter index={quizIdx} total={items.length} doneMap={{}} items={items} onSelect={(i) => { setQuizIdx(i); setPicked(null); }} />

        <div className="step-bar">
          <span className="step-count">{t('found.progress', { n: quizIdx + 1, total: items.length })}</span>
          <button type="button" className="ghost-btn" onClick={() => speak(target.text, learns.locale, { id: `q:${target.id}` })}>
            <span aria-hidden="true">▶</span> {t('act.hear')}
          </button>
        </div>

        <div key={target.id} className="speak-target is-enter">
          <span className="label">{t('review.ask')}</span>
          <p className="speak-phrase">{target.meaning}</p>
        </div>

        <div className="quiz-grid">
          {choices.map((c) => {
            const chosen = picked === c.id;
            const cls = chosen ? (c.id === target.id ? 'is-ok' : 'is-miss') : '';
            return (
              <button
                key={c.id}
                type="button"
                className={`quiz-opt ${cls}`}
                lang={learns.code}
                onClick={() => {
                  setPicked(c.id);
                  speak(c.text, learns.locale, { id: `pick:${c.id}` });
                }}
              >
                <span>{c.text}</span>
                {c.roman && <small>{c.roman}</small>}
              </button>
            );
          })}
        </div>

        {picked && (
          <p className={`found-feedback ${right ? 'is-ok' : 'is-miss'}`} role="status">
            {right ? t('found.great') : t('found.tryWord', { word: target.text })}
          </p>
        )}

        <div className="step-footer">
          <button type="button" className="ghost-btn" onClick={() => setPhase('learn')}>
            <span aria-hidden="true">←</span> {t('act.previous')}
          </button>
          {isLastQuiz ? (
            <button id="found-finish" type="button" className="primary-btn" disabled={!right} onClick={onFinish}>
              {t('found.toSentences')} <span aria-hidden="true">→</span>
            </button>
          ) : (
            <button
              id="quiz-next"
              type="button"
              className="primary-btn"
              disabled={!right}
              onClick={() => {
                setQuizIdx(quizIdx + 1);
                setPicked(null);
              }}
            >
              {t('speak.nextLine')} <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  const item = items[index];
  const saved = Boolean(cards[`${learns.code}:${item.id}`]);
  const isLast = index === items.length - 1;
  const pct = submitted ? Math.round(similarity(submitted, item.text) * 100) : 0;
  const passed = submitted ? matches(submitted, item.text) : false;

  const goTo = (next) => {
    stopSpeaking();
    stopMicRef.current?.();
    setRecording(false);
    setIndex(next);
    setDraft('');
    setSubmitted('');
    setMicError('');
  };

  const checkAnswer = (text) => {
    const clean = text.trim();
    if (!clean) return;
    setSubmitted(clean);
    if (matches(clean, item.text)) setDoneMap((m) => ({ ...m, [item.id]: true }));
  };

  const toggleMic = () => {
    if (recording) {
      stopMicRef.current?.();
      setRecording(false);
      return;
    }
    setMicError('');
    setRecording(true);
    stopMicRef.current = listen(learns.locale, {
      onText: (text, final) => {
        setDraft(text);
        if (final) checkAnswer(text);
      },
      onError: (code) => setMicError(`mic.${code}`),
      onEnd: (finalText) => {
        setRecording(false);
        if (finalText) checkAnswer(finalText);
      },
    });
  };

  return (
    <section className="step-panel">
      <p className="step-help">{t('found.words.help')}</p>
      <LessonMeter index={index} total={items.length} doneMap={doneMap} items={items} onSelect={goTo} />

      <div className="step-bar">
        <span className="step-count">{t('found.progress', { n: index + 1, total: items.length })}</span>
        <button type="button" className="plus" onClick={() => setPhase('quiz')}>
          {t('found.words.toQuiz')}
        </button>
      </div>

      <div key={item.id} className="speak-target is-enter">
        <span className="label">{t('speak.yourTurn')}</span>
        <p className="speak-phrase" lang={learns.code}>
          {item.text}
        </p>
        {item.roman && <p className="dline-roman">{item.roman}</p>}
        <p className="dline-meaning">{item.meaning}</p>

        <div className="speak-audio-row">
          <button type="button" className={`ghost-btn ${speaking === item.id ? 'is-on' : ''}`} onClick={() => speak(item.text, learns.locale, { id: item.id })}>
            <span aria-hidden="true">▶</span> {t('act.hear')}
          </button>
          <button type="button" className={`ghost-btn ${speaking === `slow:${item.id}` ? 'is-on' : ''}`} onClick={() => speak(item.text, learns.locale, { slow: true, id: `slow:${item.id}` })}>
            {t('act.slow')}
          </button>
          <button type="button" className={`ghost-btn ${saved ? 'is-saved' : ''}`} onClick={() => onSave(item)}>
            {saved ? `${t('act.saved')} ✓` : t('act.save')}
          </button>
        </div>
      </div>

      <div className="speak-input">
        <LiveSpelling target={item.text} typed={draft} lang={learns.code} />

        {canListen && (
          <button type="button" className={`mic-btn ${recording ? 'is-live' : ''}`} onClick={toggleMic}>
            <span className="mic-dot" aria-hidden="true" />
            {recording ? t('speak.micLive') : t('speak.mic')}
          </button>
        )}

        <form
          className="speak-form"
          onSubmit={(e) => {
            e.preventDefault();
            checkAnswer(draft);
          }}
        >
          <input id="word-draft" type="text" lang={learns.code} value={draft} placeholder={t('speak.type')} onChange={(e) => setDraft(e.target.value)} />
          <button id="word-check" type="submit" className="primary-btn" disabled={!draft.trim()}>
            {t('act.check')}
          </button>
        </form>
        <KeyboardBar key={learns.code} id="word-kb" lang={learns.code} value={draft} onChange={setDraft} defaultOpen />

        {micError && (
          <p className="inline-error" role="alert">
            {t(micError)}
          </p>
        )}

        {submitted && (
          <div className={`speak-result ${passed ? 'is-pass' : 'is-retry'}`} role="status">
            <div className="speak-result-head">
              <strong>{t(passed ? 'speak.pass' : pct >= CLOSE ? 'speak.retry' : 'speak.far', { score: pct })}</strong>
              <span className="speak-heard">{t('speak.youSaid', { text: submitted })}</span>
            </div>
          </div>
        )}
      </div>

      <div className="step-footer">
        <button type="button" className="ghost-btn" disabled={index === 0} onClick={() => goTo(index - 1)}>
          <span aria-hidden="true">←</span> {t('act.previous')}
        </button>
        {isLast ? (
          <button id="words-quiz-start" type="button" className="primary-btn" onClick={() => setPhase('quiz')}>
            {t('found.words.toQuiz')} <span aria-hidden="true">→</span>
          </button>
        ) : (
          <button id="found-next" type="button" className="primary-btn" onClick={() => goTo(index + 1)}>
            {t('speak.nextLine')} <span aria-hidden="true">→</span>
          </button>
        )}
      </div>
    </section>
  );
}

/* ==================== 03. WORD BY WORD -> SENTENCES ==================== */

function SentencesLesson({ items, learns, speaking, cards, onSave, onFinish }) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [doneMap, setDoneMap] = useState({});
  const [pickedIds, setPickedIds] = useState([]);
  const [draft, setDraft] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState('');
  const stopMicRef = useRef(null);

  useEffect(() => () => stopMicRef.current?.(), []);

  const item = items[index];
  const isLast = index === items.length - 1;
  const saved = Boolean(cards[`${learns.code}:${item.id}`]);

  const byId = Object.fromEntries(item.shuffled.map((tile) => [tile.id, tile]));
  const built = pickedIds.map((tid) => byId[tid]).filter(Boolean);
  const builtText = built.map((tile) => tile.text).join(learns.code === 'ja' ? '' : ' ');
  const tilesDone = built.length === item.tiles.length;
  const tilesRight = tilesDone && matches(builtText, item.text);

  const pct = submitted ? Math.round(similarity(submitted, item.text) * 100) : 0;
  const passed = submitted ? matches(submitted, item.text) : false;
  const words = submitted ? wordsHeard(submitted, item.text) : [];

  const goTo = (next) => {
    stopSpeaking();
    stopMicRef.current?.();
    setRecording(false);
    setIndex(next);
    setPickedIds([]);
    setDraft('');
    setSubmitted('');
    setMicError('');
  };

  const addTile = (tile) => {
    const next = [...pickedIds, tile.id];
    setPickedIds(next);
    if (next.length === item.tiles.length) {
      const assembled = next.map((tid) => byId[tid].text).join(learns.code === 'ja' ? '' : ' ');
      if (matches(assembled, item.text)) {
        setDoneMap((m) => ({ ...m, [item.id]: true }));
        speak(item.text, learns.locale, { id: `built:${item.id}` });
      }
    } else {
      // Speak each word as it clicks into place, like a patient teacher.
      speak(tile.text, learns.locale, { id: `tile:${tile.id}` });
    }
  };

  const removeTile = (tileId) => setPickedIds((prev) => prev.filter((id) => id !== tileId));

  const checkAnswer = (text) => {
    const clean = text.trim();
    if (!clean) return;
    setSubmitted(clean);
    if (matches(clean, item.text)) setDoneMap((m) => ({ ...m, [item.id]: true }));
  };

  const toggleMic = () => {
    if (recording) {
      stopMicRef.current?.();
      setRecording(false);
      return;
    }
    setMicError('');
    setRecording(true);
    stopMicRef.current = listen(learns.locale, {
      onText: (text, final) => {
        setDraft(text);
        if (final) checkAnswer(text);
      },
      onError: (code) => setMicError(`mic.${code}`),
      onEnd: (finalText) => {
        setRecording(false);
        if (finalText) checkAnswer(finalText);
      },
    });
  };

  return (
    <section className="step-panel">
      <p className="step-help">{t('found.sentences.help')}</p>
      <LessonMeter index={index} total={items.length} doneMap={doneMap} items={items} onSelect={goTo} />

      <div className="step-bar">
        <span className="step-count">{t('found.progress', { n: index + 1, total: items.length })}</span>
        <div className="step-bar-actions">
          <button type="button" className={`ghost-btn ${speaking === item.id ? 'is-on' : ''}`} onClick={() => speak(item.text, learns.locale, { id: item.id })}>
            <span aria-hidden="true">▶</span> {t('act.hear')}
          </button>
          <button type="button" className={`ghost-btn ${speaking === `slow:${item.id}` ? 'is-on' : ''}`} onClick={() => speak(item.text, learns.locale, { slow: true, id: `slow:${item.id}` })}>
            {t('act.slow')}
          </button>
          <button type="button" className={`ghost-btn ${saved ? 'is-saved' : ''}`} onClick={() => onSave(item)}>
            {saved ? `${t('act.saved')} ✓` : t('act.save')}
          </button>
        </div>
      </div>

      <div key={item.id} className="speak-cue is-enter">
        <span className="label">{t('found.sentences.meaning')}</span>
        <p className="speak-cue-text">{item.meaning}</p>
        {item.roman && <p className="dline-roman">{item.roman}</p>}
      </div>

      {/* Step 1: Tap words in order to assemble the sentence */}
      <div className="found-box">
        <div className="step-bar">
          <span className="label">{t('found.sentences.build')}</span>
          {pickedIds.length > 0 && (
            <button type="button" className="ghost-btn" onClick={() => setPickedIds([])}>
              {t('draw.clear')}
            </button>
          )}
        </div>

        <div className={`tile-answer ${tilesDone ? (tilesRight ? 'is-pass' : 'is-miss') : ''}`} lang={learns.code}>
          {built.length === 0 ? (
            <span className="tile-placeholder">{t('found.sentences.tapWords')}</span>
          ) : (
            built.map((tile) => (
              <button key={tile.id} type="button" className="tile is-placed" onClick={() => removeTile(tile.id)}>
                {tile.text}
              </button>
            ))
          )}
        </div>

        <div className="tile-bank" lang={learns.code}>
          {item.shuffled.map((tile) => {
            const used = pickedIds.includes(tile.id);
            return (
              <button key={tile.id} type="button" className={`tile ${used ? 'is-used' : ''}`} disabled={used} onClick={() => addTile(tile)}>
                {tile.text}
              </button>
            );
          })}
        </div>

        {tilesDone && (
          <p className={`found-feedback ${tilesRight ? 'is-ok' : 'is-miss'}`} role="status">
            {tilesRight ? t('found.great') : t('found.sentences.reorder')}
          </p>
        )}
      </div>

      {/* Step 2: Type or say the sentence aloud */}
      <div className="found-box">
        <span className="label">{t('found.sentences.sayOrType')}</span>
        <div className="speak-input">
          {canListen && (
            <button type="button" className={`mic-btn ${recording ? 'is-live' : ''}`} onClick={toggleMic}>
              <span className="mic-dot" aria-hidden="true" />
              {recording ? t('speak.micLive') : t('speak.mic')}
            </button>
          )}
          <form
            className="speak-form"
            onSubmit={(e) => {
              e.preventDefault();
              checkAnswer(draft);
            }}
          >
            <input id="sent-draft" type="text" lang={learns.code} value={draft} placeholder={t('speak.type')} onChange={(e) => setDraft(e.target.value)} />
            <button id="sent-check" type="submit" className="primary-btn" disabled={!draft.trim()}>
              {t('act.check')}
            </button>
          </form>
          <KeyboardBar key={learns.code} id="sent-kb" lang={learns.code} value={draft} onChange={setDraft} />
          {micError && (
            <p className="inline-error" role="alert">
              {t(micError)}
            </p>
          )}
          {submitted && (
            <div className={`speak-result ${passed ? 'is-pass' : 'is-retry'}`} role="status">
              <div className="speak-result-head">
                <strong>{t(passed ? 'speak.pass' : pct >= CLOSE ? 'speak.retry' : 'speak.far', { score: pct })}</strong>
                <span className="speak-heard">{t('speak.youSaid', { text: submitted })}</span>
              </div>
              <p className="word-chips" lang={learns.code}>
                {words.map((w, i) => (
                  <span key={i} className={`wchip ${w.ok ? 'is-ok' : 'is-miss'}`}>
                    {w.word}
                  </span>
                ))}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="step-footer">
        <button type="button" className="ghost-btn" disabled={index === 0} onClick={() => goTo(index - 1)}>
          <span aria-hidden="true">←</span> {t('act.previous')}
        </button>
        {isLast ? (
          <button id="found-finish" type="button" className="primary-btn" onClick={onFinish}>
            {t('found.toParagraphs')} <span aria-hidden="true">→</span>
          </button>
        ) : (
          <button id="found-next" type="button" className="primary-btn" onClick={() => goTo(index + 1)}>
            {t('speak.nextLine')} <span aria-hidden="true">→</span>
          </button>
        )}
      </div>
    </section>
  );
}

/* ==================== 04. SHORT PARAGRAPHS (LISTEN & SPEAK ALOUD) ==================== */

function ParagraphsLesson({ items, learns, speaking, cards, onSave, onFinish }) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [doneMap, setDoneMap] = useState({});
  const [draft, setDraft] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState('');
  const stopMicRef = useRef(null);

  useEffect(() => () => stopMicRef.current?.(), []);

  const item = items[index];
  const isLast = index === items.length - 1;
  const playingAll = Boolean(speaking && speaking.startsWith('seq:'));

  const pct = submitted ? Math.round(similarity(submitted, item.text) * 100) : 0;
  const passed = submitted ? matches(submitted, item.text) : false;
  const words = submitted ? wordsHeard(submitted, item.text) : [];

  const goTo = (next) => {
    stopSpeaking();
    stopMicRef.current?.();
    setRecording(false);
    setIndex(next);
    setDraft('');
    setSubmitted('');
    setMicError('');
  };

  const togglePlayAll = () => {
    if (playingAll) return stopSpeaking();
    speakSequence(
      item.sentences.map((s) => ({ id: `seq:${s.id}`, text: s.text })),
      learns.locale,
    );
  };

  const checkAnswer = (text) => {
    const clean = text.trim();
    if (!clean) return;
    setSubmitted(clean);
    if (matches(clean, item.text)) setDoneMap((m) => ({ ...m, [item.id]: true }));
  };

  const toggleMic = () => {
    if (recording) {
      stopMicRef.current?.();
      setRecording(false);
      return;
    }
    setMicError('');
    setRecording(true);
    stopMicRef.current = listen(learns.locale, {
      continuous: true,
      onText: (text) => setDraft(text),
      onError: (code) => setMicError(`mic.${code}`),
      onEnd: (finalText) => {
        setRecording(false);
        if (finalText) checkAnswer(finalText);
      },
    });
  };

  return (
    <section className="step-panel">
      <p className="step-help">{t('found.paragraphs.help')}</p>
      <LessonMeter index={index} total={items.length} doneMap={doneMap} items={items} onSelect={goTo} />

      <div className="step-bar">
        <span className="step-count">{t('found.progress', { n: index + 1, total: items.length })}</span>
        <button id="para-play-all" type="button" className="primary-btn" onClick={togglePlayAll}>
          <span aria-hidden="true">{playingAll ? '■' : '▶'}</span> {playingAll ? t('act.stop') : t('found.paragraphs.playAll')}
        </button>
      </div>

      <ol key={item.id} className="dialogue-list is-enter">
        {item.sentences.map((s, i) => {
          const active = speaking === s.id || speaking === `seq:${s.id}` || speaking === `slow:${s.id}`;
          const saved = Boolean(cards[`${learns.code}:${s.id}`]);
          return (
            <li key={s.id} className={`dline is-you ${active ? 'is-speaking' : ''}`}>
              <span className="dline-who">0{i + 1}</span>
              <div className="dline-body">
                <button type="button" className="dline-text" lang={learns.code} onClick={() => speak(s.text, learns.locale, { id: s.id })}>
                  {s.text}
                </button>
                {s.roman && <p className="dline-roman">{s.roman}</p>}
                <p className="dline-meaning">{s.meaning}</p>
              </div>
              <div className="dline-actions">
                <button type="button" className={`ghost-btn ${speaking === s.id ? 'is-on' : ''}`} onClick={() => speak(s.text, learns.locale, { id: s.id })}>
                  <span aria-hidden="true">▶</span> {t('act.play')}
                </button>
                <button type="button" className={`ghost-btn ${speaking === `slow:${s.id}` ? 'is-on' : ''}`} onClick={() => speak(s.text, learns.locale, { slow: true, id: `slow:${s.id}` })}>
                  {t('act.slow')}
                </button>
                <button type="button" className={`ghost-btn ${saved ? 'is-saved' : ''}`} onClick={() => onSave(s)}>
                  {saved ? `${t('act.saved')} ✓` : t('act.save')}
                </button>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="found-box">
        <span className="label">{t('found.paragraphs.speakAll')}</span>
        <div className="speak-input">
          {canListen && (
            <button type="button" className={`mic-btn ${recording ? 'is-live' : ''}`} onClick={toggleMic}>
              <span className="mic-dot" aria-hidden="true" />
              {recording ? t('speak.micLive') : t('speak.mic')}
            </button>
          )}
          <form
            className="speak-form is-para"
            onSubmit={(e) => {
              e.preventDefault();
              checkAnswer(draft);
            }}
          >
            <textarea
              id="para-draft"
              rows={3}
              lang={learns.code}
              value={draft}
              placeholder={t('found.paragraphs.placeholder')}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button id="para-check" type="submit" className="primary-btn" disabled={!draft.trim()}>
              {t('act.check')}
            </button>
          </form>
          <KeyboardBar key={learns.code} id="para-kb" lang={learns.code} value={draft} onChange={setDraft} />
          {micError && (
            <p className="inline-error" role="alert">
              {t(micError)}
            </p>
          )}
          {submitted && (
            <div className={`speak-result ${passed ? 'is-pass' : 'is-retry'}`} role="status">
              <div className="speak-result-head">
                <strong>{t(passed ? 'speak.pass' : pct >= CLOSE ? 'speak.retry' : 'speak.far', { score: pct })}</strong>
              </div>
              <p className="word-chips" lang={learns.code}>
                {words.map((w, i) => (
                  <span key={i} className={`wchip ${w.ok ? 'is-ok' : 'is-miss'}`}>
                    {w.word}
                  </span>
                ))}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="step-footer">
        <button type="button" className="ghost-btn" disabled={index === 0} onClick={() => goTo(index - 1)}>
          <span aria-hidden="true">←</span> {t('act.previous')}
        </button>
        {isLast ? (
          <button id="found-finish" type="button" className="primary-btn" onClick={onFinish}>
            {t('found.toIntermediate')} <span aria-hidden="true">→</span>
          </button>
        ) : (
          <button id="found-next" type="button" className="primary-btn" onClick={() => goTo(index + 1)}>
            {t('speak.nextLine')} <span aria-hidden="true">→</span>
          </button>
        )}
      </div>
    </section>
  );
}
