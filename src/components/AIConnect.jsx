import { useEffect, useRef, useState } from 'react';
import { errorKey, useT } from '../i18n/index.js';
import { cleanCredentials, clearAI, setAI, useAI } from '../lib/ai.js';
import { checkAI, getTrace } from '../lib/api.js';
import { closeConnect, useAssist } from '../lib/assist.js';
import { useModal } from '../lib/modal.js';
import Rich from './Rich.jsx';
import Spark from './Spark.jsx';

/**
 * The window where the learner connects a language model with a key of their
 * own (see lib/ai.js). The key is tried with one small call before it is
 * saved, so a mistyped key is caught here and not in the middle of a lesson.
 */
export default function AIConnect({ health }) {
  const open = useAssist((state) => state.connect);
  if (!open) return null;
  return <ConnectWindow health={health} />;
}

function ConnectWindow({ health }) {
  const t = useT();
  const saved = useAI();
  const providers = health?.providers ?? [];

  const [providerId, setProviderId] = useState(saved?.provider ?? '');
  const [key, setKey] = useState(saved?.key ?? '');
  const [model, setModel] = useState(saved?.model ?? '');
  const [show, setShow] = useState(false);
  const [result, setResult] = useState({ phase: 'idle' }); // idle | testing | ok { model, ms } | error { key }
  const [traceOpen, setTraceOpen] = useState(false);
  const [trace, setTrace] = useState(null);
  const [traceErr, setTraceErr] = useState('');

  const windowRef = useRef(null);
  const keyRef = useRef(null);
  const aliveRef = useRef(true);
  useModal(windowRef, closeConnect);

  useEffect(() => {
    aliveRef.current = true;
    keyRef.current?.focus();
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const provider = providers.find((p) => p.id === providerId) ?? providers[0];
  const testing = result.phase === 'testing';

  const edit = (apply) => (value) => {
    apply(value);
    if (result.phase !== 'idle' && !testing) setResult({ phase: 'idle' });
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!provider || testing) return;
    const credentials = cleanCredentials({ provider: provider.id, key, model });
    if (!credentials) {
      setResult({ phase: 'error', key: 'ai.connect.invalid' });
      return;
    }
    setResult({ phase: 'testing' });
    try {
      const answer = await checkAI(credentials);
      if (!aliveRef.current) return;
      setAI(credentials);
      setResult({ phase: 'ok', model: answer.model, ms: answer.ms });
    } catch (err) {
      if (aliveRef.current) setResult({ phase: 'error', key: errorKey(err) });
    }
  };

  const disconnect = () => {
    clearAI();
    setKey('');
    setModel('');
    setResult({ phase: 'idle' });
    keyRef.current?.focus();
  };

  return (
    <div className="assist-layer is-connect">
      <div className="assist-backdrop" onClick={closeConnect} />
      <section ref={windowRef} className="connect" role="dialog" aria-modal="true" aria-labelledby="connect-title" data-lenis-prevent>
        <header className="connect-head">
          <span className="label connect-kicker">
            <Spark /> {t('ai.name')}
          </span>
          <button type="button" id="connect-close" className="assist-close" aria-label={t('nav.close')} onClick={closeConnect}>
            <span aria-hidden="true">×</span>
          </button>
        </header>

        <h2 id="connect-title" className="connect-title">
          <Rich text={t('ai.connect.title')} />
        </h2>
        <p className="connect-body">{t('ai.connect.body')}</p>

        {!provider ? (
          <p className="inline-error" role="alert">
            {t('error.offline')}
          </p>
        ) : (
          <form className="connect-form" onSubmit={submit}>
            <fieldset className="connect-field">
              <legend className="label">{t('ai.connect.provider')}</legend>
              <div className="connect-providers">
                {providers.map((p) => (
                  <label key={p.id} className={`connect-provider ${p.id === provider.id ? 'is-on' : ''}`}>
                    <input type="radio" name="ai-provider" value={p.id} checked={p.id === provider.id} onChange={() => edit(setProviderId)(p.id)} />
                    <strong>{p.name}</strong>
                    <span>{p.defaultModel}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="connect-field">
              <div className="connect-field-top">
                <label htmlFor="connect-key" className="label">
                  {t('ai.connect.key')}
                </label>
                <a className="connect-link" href={provider.keyUrl} target="_blank" rel="noreferrer noopener">
                  {t('ai.connect.getKey', { name: provider.name })} <span aria-hidden="true">↗</span>
                </a>
              </div>
              <div className="connect-key-row">
                <input
                  ref={keyRef}
                  id="connect-key"
                  type={show ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck="false"
                  placeholder={t('ai.connect.keyHint')}
                  value={key}
                  onChange={(e) => edit(setKey)(e.target.value)}
                />
                <button type="button" className="ghost-btn" aria-pressed={show} onClick={() => setShow((v) => !v)}>
                  {show ? t('ai.connect.hide') : t('ai.connect.show')}
                </button>
              </div>
            </div>

            <div className="connect-field">
              <label htmlFor="connect-model" className="label">
                {t('ai.connect.model')}
              </label>
              <input
                id="connect-model"
                type="text"
                autoComplete="off"
                spellCheck="false"
                placeholder={provider.defaultModel}
                value={model}
                onChange={(e) => edit(setModel)(e.target.value)}
              />
              <p className="connect-hint">{t('ai.connect.modelHint', { model: provider.defaultModel })}</p>
            </div>

            <div className="connect-actions">
              {result.phase === 'ok' ? (
                <button type="button" id="connect-done" className="primary-btn" onClick={closeConnect}>
                  {t('ai.connect.done')}
                </button>
              ) : (
                <button type="submit" id="connect-test" className="primary-btn" disabled={testing || !key.trim()}>
                  {testing ? t('ai.connect.testing') : t('ai.connect.test')}
                </button>
              )}
              {saved && (
                <button type="button" id="connect-remove" className="ghost-btn" onClick={disconnect}>
                  {t('ai.connect.remove')}
                </button>
              )}
            </div>

            <div className="connect-result" role="status" aria-live="polite">
              {result.phase === 'ok' && (
                <p className="connect-ok">
                  <i className="ai-dot is-live" aria-hidden="true" /> {t('ai.connect.ok', { model: result.model, ms: result.ms })}
                </p>
              )}
              {result.phase === 'error' && <p className="inline-error">{t(result.key)}</p>}
            </div>
          </form>
        )}

        {health?.source === 'server' && !saved && <p className="connect-note">{t('ai.connect.server', { model: health.model })}</p>}
        <p className="connect-note">{t('ai.connect.privacy')}</p>

        <div className="trace-panel">
          <button
            type="button"
            className="ghost-btn trace-toggle"
            aria-expanded={traceOpen}
            onClick={() => {
              const next = !traceOpen;
              setTraceOpen(next);
              if (next) {
                setTraceErr('');
                getTrace()
                  .then((data) => aliveRef.current && setTrace(data))
                  .catch((err) => aliveRef.current && setTraceErr(err.message || 'Could not load AI trace.'));
              }
            }}
          >
            {traceOpen ? 'Hide AI Telemetry' : 'AI Telemetry & Trace'}
          </button>

          {traceOpen && traceErr && <p className="inline-error">{traceErr}</p>}
          {traceOpen && trace && (
            <div className="trace-body">
              <div className="trace-stats">
                <span>Calls: {trace.totals?.calls ?? 0}</span>
                <span>Cached: {trace.totals?.cached ?? 0}</span>
                <span>Avg: {trace.totals?.averageMs ?? 0}ms</span>
                <span>Tokens: {(trace.totals?.tokens?.input ?? 0) + (trace.totals?.tokens?.output ?? 0)}</span>
              </div>
              {trace.calls?.length > 0 ? (
                <ul className="trace-list">
                  {trace.calls.slice(0, 5).map((c) => (
                    <li key={c.id} className="trace-row">
                      <strong>{c.task}</strong>
                      <span>{c.cached ? 'cached' : `${c.ms}ms`}</span>
                      <span>{(c.tokens?.input ?? 0) + (c.tokens?.output ?? 0)} tok</span>
                      {c.tools?.length ? <span className="trace-tag">tools: {c.tools.join(', ')}</span> : null}
                      {c.notes?.length ? <span className="trace-tag">rag: {c.notes.length}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="connect-note">No model calls recorded in this server session yet.</p>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
