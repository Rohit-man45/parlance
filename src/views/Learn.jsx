import { useRef, useState } from 'react';
import { FOUNDATIONS, LANGUAGES, LEVELS, SCENARIOS, SPOKEN, foundationFor, languageByCode } from '../../shared/index.js';
import Rich from '../components/Rich.jsx';
import ScenePlate from '../components/ScenePlate.jsx';
import Spark from '../components/Spark.jsx';
import { cap, errorKey, useT } from '../i18n/index.js';
import { buildScenario } from '../lib/api.js';
import { openConnect, openTutor } from '../lib/assist.js';
import { setSpeechRate, setVoiceFor, speak, useSpeaking, useVoiceInfo } from '../lib/speech.js';
import { isComplete, isFoundationDone, progressKey, setCustom, setProfile, suggested, useStore } from '../lib/store.js';
import { navigate } from '../route.js';
import { Link } from '../router.jsx';

const STEPS = ['listen', 'speak', 'roleplay'];

/** Situations a learner might type, offered as a start for the lesson the AI writes. */
const EXAMPLES = ['custom.ex1', 'custom.ex2', 'custom.ex3'];

/**
 * The learning path:
 *   A1 Beginner      Teacher-guided basics: sounds & drawing -> first words -> word-by-word sentences -> short paragraphs
 *   B1 Intermediate  Everyday real-life conversations (café, directions, hotel, doctor, shopping, help, friends)
 *   C1 Professional  Job interviews, presenting ideas, workplace clarity (useful for fluent & native speakers too)
 *
 * The page reads from top to bottom as: who you are learning as, what to do now (the next
 * lesson, or one the AI writes for a situation of your own), then everything in your level.
 */
export default function Learn({ health }) {
  const t = useT();
  const profile = useStore((s) => s.profile);
  const progress = useStore((s) => s.progress);
  const custom = useStore((s) => s.custom);
  const speaking = useSpeaking();

  const learns = languageByCode(profile.learns);
  const voice = useVoiceInfo(learns.locale);
  const nameOf = (code) => t(`lang.${code}`);
  const live = health?.mode === 'live';

  const trackScenarios = SCENARIOS.filter((s) => s.level === profile.level);
  const nextScenario = trackScenarios.length ? suggested(progress, profile.learns, trackScenarios) : null;
  const nextFoundation = FOUNDATIONS.find((f) => !isFoundationDone(progress, profile.learns, f.id)) ?? FOUNDATIONS[0];

  // A real sample from each Beginner lesson, in the language being learned, shown under its drawing
  const soundSample = foundationFor('sounds', profile).items[0];
  const wordSample = foundationFor('words', profile).items[0];
  const sentSample = foundationFor('sentences', profile).items[0];
  const paraSample = foundationFor('paragraphs', profile).items[0];
  const previews = {
    sounds: soundSample.char,
    words: wordSample.text,
    sentences: sentSample.tiles.slice(0, 3).join(' · '),
    paragraphs: paraSample.sentences[0].text,
  };

  // The one lesson to do now: the first unfinished one of the chosen level.
  const beginner = profile.level === 'A1' || !nextScenario;
  const nextSteps = beginner ? {} : (progress[progressKey(profile.learns, nextScenario.id)] ?? {});
  const next = beginner
    ? {
        to: `foundation/${nextFoundation.id}`,
        title: t(`found.${nextFoundation.id}.title`),
        blurb: t(`found.${nextFoundation.id}.blurb`),
        started: false,
        done: isFoundationDone(progress, profile.learns, nextFoundation.id),
      }
    : {
        to: `learn/${nextScenario.id}`,
        title: t(`scene.${nextScenario.id}.title`),
        blurb: t(`scene.${nextScenario.id}.blurb`),
        started: STEPS.some((step) => nextSteps[step]),
        done: isComplete(progress, profile.learns, nextScenario.id),
      };
  const nextLabel = next.done ? t('learn.again') : next.started ? t('learn.continue') : t('act.start');

  const [situation, setSituation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(''); // a key in src/i18n, so the message follows the language
  const situationRef = useRef(null);

  // The learner's own lesson keeps its three steps like any other situation.
  const customSteps = custom ? (progress[progressKey(profile.learns, custom.id)] ?? {}) : {};

  /** From the empty place at the end of the grid, up to the field where a situation is described. */
  const writeOwn = () => {
    situationRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    situationRef.current?.focus({ preventScroll: true });
  };

  const handleCreate = async (event) => {
    event.preventDefault();
    const trimmed = situation.trim();
    if (trimmed.length < 8) {
      setError('custom.tooShort');
      return;
    }
    // Writing a lesson is the model's work. Without one, the next step is to connect it; what was typed stays.
    if (!live) {
      openConnect();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { scenario } = await buildScenario({ learner: profile, situation: trimmed });
      setCustom(scenario);
      navigate('learn/custom');
    } catch (err) {
      setError(errorKey(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page page-learn">
      <main className="page-shell">
        <header className="page-head">
          <div className="label brace">{t('nav.learn')}</div>
          <h1 className="page-title">
            <Rich text={t('learn.title', { lang: nameOf(profile.learns) })} />
          </h1>
          <p className="page-sub">{t('learn.sub')}</p>
        </header>

        {/* The course: two languages and the voice that reads them */}
        <section className="course-bar" aria-label={t('footer.course')}>
          <div className="course-pick">
            <label htmlFor="learn-speaks" className="label">
              {t('set.speaks')}
            </label>
            <select id="learn-speaks" value={profile.speaks} onChange={(e) => setProfile({ speaks: e.target.value })}>
              {SPOKEN.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.native}
                </option>
              ))}
            </select>
          </div>

          <span className="course-arrow" aria-hidden="true">
            →
          </span>

          <div className="course-pick">
            <label htmlFor="learn-learns" className="label">
              {t('set.learns')}
            </label>
            <select id="learn-learns" value={profile.learns} onChange={(e) => setProfile({ learns: e.target.value })}>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {cap(nameOf(l.code))} · {l.native}
                </option>
              ))}
            </select>
          </div>

          <div className="course-voice">
            <span className="label">
              {t('voice.label')} · {t(`voice.${voice.kind}`)}
            </span>
            <div className="voice-row">
              {voice.kind !== 'neural' && voice.options.length > 1 && (
                <select id="learn-voice" aria-label={t('voice.choose')} value={voice.uri} onChange={(e) => setVoiceFor(learns.locale, e.target.value)}>
                  {voice.options.slice(0, 12).map((opt) => (
                    <option key={opt.uri} value={opt.uri}>
                      {opt.name}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                id="voice-test"
                className={`ghost-btn ${speaking === 'voice-test' ? 'is-on' : ''}`}
                onClick={() => speak(learns.hello, learns.locale, { id: 'voice-test' })}
              >
                <span aria-hidden="true">▶</span> {speaking === 'voice-test' ? t('voice.playing') : t('voice.test', { word: learns.hello })}
              </button>

              <button
                type="button"
                id="voice-speed"
                className="ghost-btn"
                title={t('voice.speed')}
                aria-label={t('voice.speed')}
                onClick={() => setSpeechRate(voice.rate < 0.85 ? 0.94 : 0.78)}
              >
                {voice.rate < 0.85 ? '0.8×' : '1.0×'}
              </button>
            </div>
          </div>
        </section>

        {/* What to do now: the next lesson, or a lesson the AI writes for a situation of your own */}
        <section className="learn-now">
          <Link to={next.to} id="learn-next" className="next-card">
            <figure className="next-media">
              <ScenePlate id={beginner ? nextFoundation.id : nextScenario.id} lang={profile.learns} />
            </figure>
            <div className="next-body">
              <span className="label next-kicker">{t('learn.next')}</span>
              <h2 className="next-title">{next.title}</h2>
              <p className="next-blurb">{next.blurb}</p>
              <span className="primary-btn next-go">
                {nextLabel} <span aria-hidden="true">→</span>
              </span>
            </div>
          </Link>

          <div className="ai-card">
            <span className="label ai-kicker">
              <Spark /> {t('custom.kicker')}
            </span>
            <h2 className="ai-title">
              <Rich text={t('custom.title')} />
            </h2>
            <p className="ai-body">{t('custom.body')}</p>

            <form className="custom-form" onSubmit={handleCreate}>
              <label htmlFor="custom-situation" className="sr-only">
                {t('custom.label')}
              </label>
              <input
                ref={situationRef}
                id="custom-situation"
                type="text"
                maxLength={300}
                placeholder={t('custom.placeholder')}
                value={situation}
                onChange={(e) => {
                  setSituation(e.target.value);
                  if (error) setError('');
                }}
                disabled={busy}
              />
              <button id="custom-submit" type="submit" className="primary-btn" disabled={busy}>
                {busy ? t('custom.busy') : live ? t('custom.submit') : t('ai.connect')}
              </button>
            </form>

            <div className="ai-examples">
              {EXAMPLES.map((key) => (
                <button
                  key={key}
                  type="button"
                  className="ai-example"
                  disabled={busy}
                  onClick={() => {
                    setSituation(t(key));
                    setError('');
                    situationRef.current?.focus();
                  }}
                >
                  {t(key)}
                </button>
              ))}
            </div>

            {error && (
              <p className="inline-error" role="alert">
                {t(error)}
              </p>
            )}

            <div className="custom-foot">
              <button type="button" id="learn-ai-state" className="ai-state" onClick={openConnect}>
                <i className={`ai-dot ${live ? 'is-live' : ''}`} aria-hidden="true" />
                <span>{live ? t('ai.connected', { model: health.model }) : t('ai.off')}</span>
                {live && <u>{t('ai.change')}</u>}
              </button>
              {custom && (
                <Link to="learn/custom" className="plus">
                  {t('custom.resume', { title: custom.title })}
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* Three clear stages: Beginner -> Intermediate -> Professional */}
        <nav className="stage-tabs" aria-label={t('set.level')}>
          {LEVELS.map((lv, i) => {
            const active = profile.level === lv.id;
            const total = lv.id === 'A1' ? FOUNDATIONS.length : SCENARIOS.filter((s) => s.level === lv.id).length;
            const doneCount =
              lv.id === 'A1'
                ? FOUNDATIONS.filter((f) => isFoundationDone(progress, profile.learns, f.id)).length
                : SCENARIOS.filter((s) => s.level === lv.id && isComplete(progress, profile.learns, s.id)).length;
            const pct = total ? Math.round((doneCount / total) * 100) : 0;
            return (
              <button
                key={lv.id}
                id={`track-${lv.id}`}
                type="button"
                className={`stage-tab ${active ? 'is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setProfile({ level: lv.id })}
              >
                <span className="stage-tab-top">
                  <span className="stage-tab-num">
                    <span className="stage-tab-order">0{i + 1} · </span>
                    {lv.id}
                  </span>
                  <span className={`stage-tab-score ${doneCount === total && total > 0 ? 'is-done' : ''}`}>
                    {doneCount} / {total}
                  </span>
                </span>
                <strong className="stage-tab-name">{t(`level.${lv.id}`)}</strong>
                <span className="stage-tab-desc">{t(`track.${lv.id}.desc`)}</span>
                <span className="stage-tab-meter" aria-hidden="true">
                  <i style={{ width: `${pct}%` }} />
                </span>
              </button>
            );
          })}
        </nav>
        {/* On a narrow screen the tabs carry only a name: what the chosen stage holds is said once, here */}
        <p className="stage-note">{t(`track.${profile.level}.desc`)}</p>

        {/* STAGE 1: BEGINNER FOUNDATIONS (step-by-step like a human teacher) */}
        {profile.level === 'A1' && (
          <>
            <section className="scene-grid" aria-label={t('level.A1')}>
              {FOUNDATIONS.map((mod) => {
                const done = isFoundationDone(progress, profile.learns, mod.id);
                const isNext = mod.id === nextFoundation.id && !done;
                return (
                  <Link key={mod.id} to={`foundation/${mod.id}`} id={`found-${mod.id}`} className={`scene-card ${isNext ? 'is-next' : ''}`}>
                    <figure className="scene-media">
                      <ScenePlate id={mod.id} lang={profile.learns} />
                      <span className="scene-index">0{mod.step}</span>
                      {isNext && <span className="scene-flag">{t('learn.startHere')}</span>}
                      <span className="scene-sample" lang={learns.code}>
                        {previews[mod.id]}
                      </span>
                    </figure>

                    <div className="scene-body">
                      <span className="scene-meta">
                        A1 · {t('level.A1')} · {t(`found.${mod.id}.tag`)}
                      </span>
                      <h2 className="scene-title">{t(`found.${mod.id}.title`)}</h2>
                      <p className="scene-blurb">{t(`found.${mod.id}.blurb`)}</p>

                      <div className="scene-foot">
                        <span className={`step-dot ${done ? 'is-done' : ''}`}>
                          <i />
                          {done ? t('prac.done') : t(`found.${mod.id}.short`)}
                        </span>
                        <span className="scene-go">
                          {done ? t('learn.again') : t('act.start')} <span aria-hidden="true">→</span>
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </section>

            <div className="track-bridge">
              <p>{t('track.A1.next')}</p>
              <button type="button" className="ghost-btn" onClick={() => setProfile({ level: 'B1' })}>
                {t('level.B1')} <span aria-hidden="true">→</span>
              </button>
            </div>
          </>
        )}

        {/* STAGE 2 & 3: INTERMEDIATE (Real Life) & PROFESSIONAL (Work, Interviews, Native Polish) */}
        {profile.level !== 'A1' && (
          <section className="scene-grid" aria-label={t('home.situations')}>
            {trackScenarios.map((scenario, idx) => {
              const done = progress[progressKey(profile.learns, scenario.id)] ?? {};
              const started = STEPS.some((step) => done[step]);
              const complete = isComplete(progress, profile.learns, scenario.id);
              const isNext = nextScenario && scenario.id === nextScenario.id && !complete;
              return (
                <Link key={scenario.id} to={`learn/${scenario.id}`} id={`scene-${scenario.id}`} className={`scene-card ${isNext ? 'is-next' : ''}`}>
                  <figure className="scene-media">
                    <ScenePlate id={scenario.id} lang={profile.learns} />
                    <span className="scene-index">{String(idx + 1).padStart(2, '0')}</span>
                    {isNext && <span className="scene-flag">{started ? t('learn.continue') : t('learn.startHere')}</span>}
                  </figure>

                  <div className="scene-body">
                    <span className="scene-meta">
                      {scenario.level} · {t(`level.${scenario.level}`)} · {t('learn.lines', { n: scenario.lines.length })}
                    </span>
                    <h2 className="scene-title">{t(`scene.${scenario.id}.title`)}</h2>
                    <p className="scene-blurb">{t(`scene.${scenario.id}.blurb`)}</p>

                    <div className="scene-foot">
                      <div className="scene-steps">
                        {STEPS.map((step) => (
                          <span key={step} className={`step-dot ${done[step] ? 'is-done' : ''}`}>
                            <i />
                            {t(`step.${step}`)}
                          </span>
                        ))}
                      </div>
                      <span className="scene-go">
                        {complete ? t('learn.again') : started ? t('learn.continue') : t('act.start')} <span aria-hidden="true">→</span>
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}

            {/* The last place is the learner's own: the lesson the AI wrote, or the way to one */}
            {custom ? (
              <Link to="learn/custom" id="scene-custom" className="scene-card is-own">
                <figure className="scene-media">
                  <ScenePlate id="custom" lang={profile.learns} />
                  <span className="scene-index">
                    <Spark />
                  </span>
                </figure>

                <div className="scene-body">
                  <span className="scene-meta">
                    {t('custom.kicker')} · {t('learn.lines', { n: custom.lines.length })}
                  </span>
                  <h2 className="scene-title">{custom.title}</h2>
                  <p className="scene-blurb">{custom.blurb}</p>

                  <div className="scene-foot">
                    <div className="scene-steps">
                      {STEPS.map((step) => (
                        <span key={step} className={`step-dot ${customSteps[step] ? 'is-done' : ''}`}>
                          <i />
                          {t(`step.${step}`)}
                        </span>
                      ))}
                    </div>
                    <span className="scene-go">
                      {STEPS.some((step) => customSteps[step]) ? t('learn.continue') : t('act.start')} <span aria-hidden="true">→</span>
                    </span>
                  </div>
                </div>
              </Link>
            ) : (
              <button type="button" id="scene-own" className="scene-card is-own is-empty" onClick={writeOwn}>
                <span className="own-plus" aria-hidden="true">
                  +
                </span>
                <strong className="own-title">{t('custom.kicker')}</strong>
                <span className="own-go">
                  <Spark /> {t('custom.submit')}
                </span>
              </button>
            )}
          </section>
        )}

        {/* The tutor answers anything the lessons do not */}
        <aside className="ask-strip">
          <p>
            <Spark /> {t('learn.ask', { lang: nameOf(profile.learns) })}
          </p>
          <button type="button" id="learn-ask" className="ghost-btn" onClick={() => openTutor()}>
            {t('ask.open')}
          </button>
        </aside>
      </main>
    </div>
  );
}
