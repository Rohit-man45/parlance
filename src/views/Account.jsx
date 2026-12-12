import { useEffect, useRef, useState } from 'react';
import { foundationFor } from '../../shared/index.js';
import Rich from '../components/Rich.jsx';
import { useT } from '../i18n/index.js';
import { changePassword, deleteAccount, getAccount, makeRecoveryCode, recover, refresh, rename, signIn, signOut, signUp, useAccount } from '../lib/account.js';
import { EMAIL, lengthProblem, problem } from '../lib/accountForm.js';
import { useStore } from '../lib/store.js';
import { navigate, previousRoute } from '../route.js';
import { Link } from '../router.jsx';

/** The pages that belong to the account: none of them is a place to go back to after signing in. */
const OWN_PAGES = ['login', 'signup', 'reset', 'account', 'privacy'];

/**
 * A recovery code that has not been confirmed as saved yet. It is held for this tab until then
 * (sessionStorage), so that a reload, or a phone that drops the page while the code is being put
 * into a password manager, does not lose the one time it is shown.
 */
const CODE_KEY = 'parlance:code';
let heldCode = '';

function holdCode(code) {
  heldCode = code;
  try {
    if (code) window.sessionStorage.setItem(CODE_KEY, code);
    else window.sessionStorage.removeItem(CODE_KEY);
  } catch {
    /* storage unavailable: the code is held for as long as the page stays open */
  }
}

function codeHeld() {
  if (heldCode) return heldCode;
  try {
    return window.sessionStorage.getItem(CODE_KEY) || '';
  } catch {
    return '';
  }
}

/**
 * Counts down the seconds the server asked to wait. Returns [secondsLeft, start]: the form keeps
 * its button off until the count reaches zero, so the next try is not refused as well.
 */
function useWait() {
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!until) return undefined;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(seconds);
      if (!seconds) setUntil(0);
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [until]);
  return [left, (seconds) => setUntil(Date.now() + seconds * 1000)];
}

/** One request at a time for a small form: [{ busy, error, done }, run, reset]. `error` is what problem() returned. */
function useAction() {
  const [state, setState] = useState({ busy: false, error: null, done: false });
  const busyRef = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = async (work) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setState({ busy: true, error: null, done: false });
    try {
      await work();
      if (alive.current) setState({ busy: false, error: null, done: true });
    } catch (err) {
      if (alive.current) setState({ busy: false, error: problem(err), done: false });
    } finally {
      busyRef.current = false;
    }
  };
  return [state, run, () => setState({ busy: false, error: null, done: false })];
}

/**
 * A label, its field, and the line under it: a hint, or what is wrong, read out when it appears.
 * `quiet` keeps the label for screen readers only, where a heading right above says the same.
 */
function Field({ id, label, aside, hint, hintOk = false, error, quiet = false, children }) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={`auth-field ${error ? 'has-error' : ''}`}>
      <div className={quiet ? 'sr-only' : 'auth-field-top'}>
        <label htmlFor={id} className="label">
          {label}
        </label>
        {aside && <span className="auth-aside">{aside}</span>}
      </div>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {error ? (
        <p id={`${id}-error`} className="auth-error" role="alert">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className={`auth-hint ${hintOk ? 'is-ok' : ''}`}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}

/** A password field with a button that shows what was typed, and a warning while Caps Lock is on. */
function PasswordField({ id, name, label, autoComplete, value, onChange, hint, hintOk, error, inputRef, disabled }) {
  const t = useT();
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const watchCaps = (event) => setCaps(Boolean(event.getModifierState?.('CapsLock')));
  return (
    <Field id={id} label={label} hint={caps ? t('auth.caps') : hint} hintOk={!caps && hintOk} error={error}>
      {(aria) => (
        <div className="auth-secret">
          <input
            {...aria}
            ref={inputRef}
            name={name}
            className="auth-input"
            type={show ? 'text' : 'password'}
            autoComplete={autoComplete}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck="false"
            maxLength={1000}
            value={value}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={watchCaps}
            onKeyUp={watchCaps}
            onBlur={() => setCaps(false)}
          />
          <button type="button" className="ghost-btn auth-show" aria-pressed={show} aria-controls={id} onClick={() => setShow((shown) => !shown)}>
            {show ? t('ai.connect.hide') : t('ai.connect.show')}
          </button>
        </div>
      )}
    </Field>
  );
}

/** The recovery code, in its four groups so that it breaks between them on a narrow screen, with a button that copies it. */
function CodeBox({ code }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const valueRef = useRef(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // No clipboard here (an old browser, a frame without the permission): select the code, so one key press copies it.
      const selection = window.getSelection?.();
      if (selection && valueRef.current) selection.selectAllChildren(valueRef.current);
    }
  };

  return (
    <div className="code-box">
      <output id="code-value" ref={valueRef} className="code-value" aria-label={t('auth.code')}>
        {code.split('-').map((group, index, groups) => (
          <span key={index}>
            {group}
            {index < groups.length - 1 && '-'}
          </span>
        ))}
      </output>
      <button type="button" id="code-copy" className="ghost-btn" onClick={copy}>
        {copied ? t('auth.saved.copied') : t('auth.saved.copy')}
      </button>
      <span className="sr-only" role="status">
        {copied ? t('auth.saved.copied') : ''}
      </span>
    </div>
  );
}

/** Shown once, right after an account is created or a password is reset: the code that is the way back in. */
function SaveCode({ code, onDone }) {
  const t = useT();
  const [saved, setSaved] = useState(false);
  const titleRef = useRef(null);
  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  return (
    <section className="auth-card" aria-labelledby="code-title">
      <h2 id="code-title" ref={titleRef} tabIndex={-1} className="auth-card-title">
        <Rich text={t('auth.saved.title')} />
      </h2>
      <p className="auth-card-body">{t('auth.saved.body')}</p>
      <CodeBox code={code} />
      <label className="auth-check">
        <input type="checkbox" id="code-check" checked={saved} onChange={(event) => setSaved(event.target.checked)} />
        <span>{t('auth.saved.check')}</span>
      </label>
      <button type="button" id="code-done" className="primary-btn auth-submit" disabled={!saved} onClick={onDone}>
        {t('auth.saved.done')}
      </button>
    </section>
  );
}

/** The sunrise of the home page as a quiet horizon along the lower edge of the page. Decoration only. */
function Horizon() {
  return (
    <div className="auth-sky" aria-hidden="true">
      <i className="auth-sun" />
      <i className="auth-planet" />
      <i className="auth-flare" />
    </div>
  );
}

/** Signing in, creating an account, or setting a new password with the recovery code. `mode` is 'in' | 'up' | 'reset'. */
function Entry({ mode, back, off, gated, pending, setPending, onCode, onHome, flash }) {
  const t = useT();
  const notice = useAccount((account) => account.notice);
  const profile = useStore((state) => state.profile);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState({}); // field -> the key of its message
  const [banner, setBanner] = useState(null); // { key, values }: a failure that belongs to no field
  const [waiting, startWait] = useWait();

  const emailRef = useRef(null);
  const codeRef = useRef(null);
  const passwordRef = useRef(null);
  const submitRef = useRef(false);
  const focusField = (field) => ({ email: emailRef, code: codeRef, password: passwordRef })[field]?.current?.focus();

  // What was wrong with one way in says nothing about another.
  const [shownMode, setShownMode] = useState(mode);
  if (shownMode !== mode) {
    setShownMode(mode);
    setErrors({});
    setBanner(null);
  }

  // A keyboard that opens by itself would cover half of a phone's screen, so the first field is focused only where there is a pointer.
  useEffect(() => {
    if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) emailRef.current?.focus({ preventScroll: true });
  }, []);

  const edit = (field, apply) => (value) => {
    apply(value);
    if (errors[field]) setErrors((current) => ({ ...current, [field]: '' }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (submitRef.current || pending || waiting > 0) return;
    const address = email.normalize('NFKC').trim().toLowerCase().normalize('NFKC');
    const found = {};
    if (!EMAIL.test(address) || address.length > 254) found.email = 'auth.err.email';
    if (mode === 'reset' && !code.replace(/[^0-9a-z]/gi, '')) found.code = 'auth.err.empty';
    if (mode === 'in') {
      if (!password) found.password = 'auth.err.empty';
    } else if (lengthProblem(password)) {
      found.password = lengthProblem(password);
    }
    setErrors(found);
    setBanner(null);
    const first = ['email', 'code', 'password'].find((field) => found[field]);
    if (first) {
      focusField(first);
      return;
    }

    submitRef.current = true;
    setPending(true);
    try {
      if (mode === 'in') {
        await signIn({ email: address, password });
        // A code that was waiting to be shown belonged to whoever was signed in before.
        holdCode('');
        onCode('');
        onHome();
        navigate(back);
      } else {
        const result = mode === 'up' ? await signUp({ email: address, password, name }) : await recover({ email: address, code, password });
        holdCode(result.recoveryCode);
        onCode(result.recoveryCode);
      }
    } catch (err) {
      const failure = problem(err);
      if (failure.wait) startWait(failure.wait);
      if (['email', 'code', 'password'].includes(failure.field)) {
        setErrors({ [failure.field]: failure.key });
        focusField(failure.field);
      } else {
        setBanner(failure);
      }
    } finally {
      submitRef.current = false;
      setPending(false);
    }
  };

  const hello = foundationFor('words', profile)?.items?.[0];
  const title = mode === 'up' ? t('auth.title.up') : mode === 'reset' ? t('auth.title.reset') : t('auth.title.in');
  const sub = mode === 'up' ? t('auth.sub.up') : mode === 'reset' ? t('auth.sub.reset') : t('auth.sub.in');
  const action = mode === 'up' ? t('auth.create') : mode === 'reset' ? t('auth.submit.reset') : t('nav.signin');
  const passwordOk = mode !== 'in' && !lengthProblem(password);

  return (
    <>
      <section className="auth-intro">
        {hello && (
          <span className="auth-hello" lang={profile.learns} aria-hidden="true">
            {hello.text}
          </span>
        )}
        <div className="label brace">{t('auth.kicker')}</div>
        <h1 className="page-title">
          <Rich text={title} />
        </h1>
        <p className="page-sub">{sub}</p>
        <ul className="auth-points">
          <li>{t('auth.point.sync')}</li>
          <li>{t('auth.point.review')}</li>
          <li>{t('auth.point.private')}</li>
        </ul>
      </section>

      <section className="auth-card" aria-label={action}>
        {off ? (
          <p className="inline-error auth-banner" role="alert">
            {t('auth.err.off')}
          </p>
        ) : (
          <>
            {mode === 'reset' ? (
              <Link to="login" id="auth-back" className="auth-link auth-back">
                <span aria-hidden="true">←</span> {t('auth.back')}
              </Link>
            ) : (
              <nav className="auth-tabs" aria-label={t('auth.kicker')}>
                <Link to="login" id="auth-tab-in" className={`auth-tab ${mode === 'in' ? 'is-on' : ''}`} aria-current={mode === 'in' ? 'page' : undefined}>
                  {t('nav.signin')}
                </Link>
                <Link to="signup" id="auth-tab-up" className={`auth-tab ${mode === 'up' ? 'is-on' : ''}`} aria-current={mode === 'up' ? 'page' : undefined}>
                  {t('auth.create')}
                </Link>
              </nav>
            )}

            <form id="auth-form" className="auth-form" noValidate aria-busy={pending} onSubmit={submit}>
              {flash && !banner && (
                <p className="auth-note" role="status">
                  {t(flash)}
                </p>
              )}
              {notice === 'expired' && mode === 'in' && !banner && !flash && (
                <p className="auth-note is-warn" role="status">
                  {t('auth.expired')}
                </p>
              )}
              {gated && mode === 'in' && !banner && !flash && notice !== 'expired' && (
                <p id="auth-gate" className="auth-note" role="status">
                  {t('auth.gate')}
                </p>
              )}
              {banner && (
                <p id="auth-banner" className="inline-error auth-banner" role="alert">
                  {t(banner.key, banner.wait ? { seconds: Math.max(waiting, 1) } : banner.values)}
                </p>
              )}

              <Field id="auth-email" label={t('auth.email')} error={errors.email && t(errors.email)}>
                {(aria) => (
                  <input
                    {...aria}
                    ref={emailRef}
                    name="email"
                    className="auth-input"
                    type="email"
                    inputMode="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck="false"
                    maxLength={254}
                    value={email}
                    disabled={pending}
                    onChange={(event) => edit('email', setEmail)(event.target.value)}
                  />
                )}
              </Field>

              {mode === 'reset' && (
                <Field id="auth-code" label={t('auth.code')} error={errors.code && t(errors.code)}>
                  {(aria) => (
                    <input
                      {...aria}
                      ref={codeRef}
                      name="code"
                      className="auth-input is-code"
                      type="text"
                      autoComplete="off"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck="false"
                      maxLength={80}
                      placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                      value={code}
                      disabled={pending}
                      onChange={(event) => edit('code', setCode)(event.target.value)}
                    />
                  )}
                </Field>
              )}

              <PasswordField
                id="auth-password"
                name="password"
                label={mode === 'in' ? t('auth.password') : t('auth.password.new')}
                autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                value={password}
                onChange={edit('password', setPassword)}
                hint={mode === 'in' ? '' : t('auth.password.rule')}
                hintOk={passwordOk}
                error={errors.password && t(errors.password)}
                inputRef={passwordRef}
                disabled={pending}
              />

              {mode === 'up' && (
                <Field id="auth-name" label={t('auth.name')} aside={t('auth.name.hint')}>
                  {(aria) => (
                    <input
                      {...aria}
                      name="name"
                      className="auth-input"
                      type="text"
                      autoComplete="name"
                      maxLength={60}
                      value={name}
                      disabled={pending}
                      onChange={(event) => setName(event.target.value)}
                    />
                  )}
                </Field>
              )}

              <button type="submit" id="auth-submit" className="primary-btn auth-submit" disabled={pending || waiting > 0}>
                {pending ? t('auth.working') : action}
              </button>

              {mode === 'in' && (
                <Link to="reset" id="auth-forgot" className="auth-link">
                  {t('auth.forgot')}
                </Link>
              )}
            </form>
          </>
        )}

        <div className="auth-guest">
          <Link to={off ? 'learn' : ''} id="auth-home" className="auth-link" onClick={onHome}>
            <span aria-hidden="true">←</span> {off ? t('nav.learn') : t('nav.home')}
          </Link>
          {!off && <p>{t('auth.required')}</p>}
        </div>

        <p className="auth-privacy">
          {t('auth.privacy')}{' '}
          <Link to="privacy" id="auth-privacy" className="auth-link">
            {t('auth.privacy.link')}
          </Link>
        </p>
      </section>
    </>
  );
}

/* ---------- The account page ---------- */

/** The name Parlance greets the learner by. */
function NameCard({ user }) {
  const t = useT();
  const [name, setName] = useState(user.name);
  const [state, run, reset] = useAction();
  // The server tidies a name (spaces, length), and another device may change it: the field follows the account.
  const [shown, setShown] = useState(user.name);
  if (shown !== user.name) {
    setShown(user.name);
    setName(user.name);
  }
  const changed = name.trim() !== user.name;
  return (
    <form
      className="acct-card is-name"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) run(() => rename(name));
      }}
    >
      <h2 className="acct-card-title">{t('auth.name')}</h2>
      <Field id="acct-name" label={t('auth.name')} hint={t('acct.name.body')} quiet>
        {(aria) => (
          <input
            {...aria}
            name="name"
            className="auth-input"
            type="text"
            autoComplete="name"
            maxLength={60}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (state.done || state.error) reset();
            }}
          />
        )}
      </Field>
      <div className="acct-actions">
        <button type="submit" id="acct-name-save" className="ghost-btn" disabled={!changed || state.busy}>
          {state.busy ? t('auth.working') : t('act.save')}
        </button>
        <span className="acct-result" role="status">
          {state.done && !changed && <span className="acct-ok">{t('act.saved')}</span>}
          {state.error && <span className="acct-bad">{t(state.error.key, state.error.values)}</span>}
        </span>
      </div>
    </form>
  );
}

/** A new password. The other devices are signed out by the server; this one stays. */
function PasswordCard({ user }) {
  const t = useT();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState({});
  const [state, run, reset] = useAction();
  const currentRef = useRef(null);
  const nextRef = useRef(null);

  const failure = state.error;
  const currentError = errors.current || (failure?.field === 'current' ? failure.key : '');
  const nextError = errors.next || (failure?.field === 'password' ? failure.key : '');
  const other = failure && !failure.field ? failure : null;

  const edit = (apply) => (value) => {
    apply(value);
    if (errors.current || errors.next) setErrors({});
    if (state.done || state.error) reset();
  };

  const submit = (event) => {
    event.preventDefault();
    const found = {};
    if (!current) found.current = 'auth.err.empty';
    if (lengthProblem(next)) found.next = lengthProblem(next);
    setErrors(found);
    if (found.current) return currentRef.current?.focus();
    if (found.next) return nextRef.current?.focus();
    return run(async () => {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
    });
  };

  return (
    <form className="acct-card is-password" noValidate onSubmit={submit}>
      <h2 className="acct-card-title">{t('acct.password.title')}</h2>
      {/* Password managers look for the account's name beside a new password. */}
      <input type="text" name="email" autoComplete="username" value={user.email} readOnly hidden />
      <PasswordField
        id="acct-pass-current"
        name="current-password"
        label={t('acct.password.current')}
        autoComplete="current-password"
        value={current}
        onChange={edit(setCurrent)}
        error={currentError && t(currentError)}
        inputRef={currentRef}
        disabled={state.busy}
      />
      <PasswordField
        id="acct-pass-new"
        name="new-password"
        label={t('auth.password.new')}
        autoComplete="new-password"
        value={next}
        onChange={edit(setNext)}
        hint={t('auth.password.rule')}
        hintOk={!lengthProblem(next)}
        error={nextError && t(nextError)}
        inputRef={nextRef}
        disabled={state.busy}
      />
      <div className="acct-actions">
        <button type="submit" id="acct-pass-save" className="ghost-btn" disabled={state.busy}>
          {state.busy ? t('auth.working') : t('acct.password.title')}
        </button>
        <span className="acct-result" role="status">
          {state.done && <span className="acct-ok">{t('acct.password.done')}</span>}
          {other && <span className="acct-bad">{t(other.key, other.values)}</span>}
        </span>
      </div>
    </form>
  );
}

/** A new recovery code, for someone who lost the one they saved. The password confirms it. */
function CodeCard() {
  const t = useT();
  const [password, setPassword] = useState('');
  const [made, setMade] = useState('');
  const [empty, setEmpty] = useState(false);
  const [state, run, reset] = useAction();
  const inputRef = useRef(null);
  const failure = state.error;

  const submit = (event) => {
    event.preventDefault();
    if (!password) {
      setEmpty(true);
      return inputRef.current?.focus();
    }
    return run(async () => {
      setMade(await makeRecoveryCode(password));
      setPassword('');
    });
  };

  return (
    <form className="acct-card is-code" noValidate onSubmit={submit}>
      <h2 className="acct-card-title">{t('auth.code')}</h2>
      <p className="acct-card-body">{t('acct.code.body')}</p>
      {made ? (
        <>
          <CodeBox code={made} />
          <p className="acct-card-body">{t('auth.saved.body')}</p>
        </>
      ) : (
        <>
          <PasswordField
            id="acct-code-pass"
            name="password"
            label={t('acct.confirm')}
            autoComplete="current-password"
            value={password}
            onChange={(value) => {
              setPassword(value);
              setEmpty(false);
              if (state.error) reset();
            }}
            error={empty ? t('auth.err.empty') : failure?.field === 'current' ? t(failure.key) : ''}
            inputRef={inputRef}
            disabled={state.busy}
          />
          <div className="acct-actions">
            <button type="submit" id="acct-code-make" className="ghost-btn" disabled={state.busy}>
              {state.busy ? t('auth.working') : t('acct.code.make')}
            </button>
            <span className="acct-result" role="status">
              {failure && failure.field !== 'current' && <span className="acct-bad">{t(failure.key, failure.values)}</span>}
            </span>
          </div>
        </>
      )}
    </form>
  );
}

/** Signing out, and deleting the account. Both say first what goes with them. */
function LeaveCard({ onDeleted }) {
  const t = useT();
  const [unsaved, setUnsaved] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [empty, setEmpty] = useState(false);
  const [state, run, reset] = useAction();
  const inputRef = useRef(null);
  const failure = state.error;

  useEffect(() => {
    if (confirming) inputRef.current?.focus();
  }, [confirming]);

  const leave = async (force) => {
    if (leavingRef.current || leaving) return;
    leavingRef.current = true;
    setLeaving(true);
    try {
      await signOut({ force });
    } catch {
      // Something has not reached the account, and the server cannot be reached to take it: the person decides.
      setUnsaved(true);
    } finally {
      leavingRef.current = false;
      setLeaving(false);
    }
  };

  const remove = (event) => {
    event.preventDefault();
    if (!password) {
      setEmpty(true);
      return inputRef.current?.focus();
    }
    return run(async () => {
      await deleteAccount(password);
      onDeleted();
    });
  };

  return (
    <div className="acct-card is-leave">
      <section>
        <h2 className="acct-card-title">{t('acct.out')}</h2>
        {unsaved ? (
          <>
            <p className="acct-card-body is-warn" role="alert">
              {t('acct.out.unsaved')}
            </p>
            <div className="acct-actions">
              <button type="button" id="acct-out-anyway" className="ghost-btn is-danger" disabled={leaving} onClick={() => leave(true)}>
                {t('acct.out.anyway')}
              </button>
              <button type="button" id="acct-out-stay" className="ghost-btn" onClick={() => setUnsaved(false)}>
                {t('act.cancel')}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="acct-card-body">{t('acct.out.note')}</p>
            <div className="acct-actions">
              <button type="button" id="acct-out" className="ghost-btn" disabled={leaving} onClick={() => leave(false)}>
                {leaving ? t('auth.working') : t('acct.out')}
              </button>
            </div>
          </>
        )}
      </section>

      <section className="acct-danger">
        <h2 className="acct-card-title">{t('acct.delete.title')}</h2>
        <p className="acct-card-body">{t('acct.delete.body')}</p>
        {confirming ? (
          <form noValidate onSubmit={remove}>
            <PasswordField
              id="acct-delete-pass"
              name="password"
              label={t('acct.confirm')}
              autoComplete="current-password"
              value={password}
              onChange={(value) => {
                setPassword(value);
                setEmpty(false);
                if (state.error) reset();
              }}
              error={empty ? t('auth.err.empty') : failure?.field === 'current' ? t(failure.key) : ''}
              inputRef={inputRef}
              disabled={state.busy}
            />
            <div className="acct-actions">
              <button type="submit" id="acct-delete-go" className="ghost-btn is-danger" disabled={state.busy}>
                {state.busy ? t('auth.working') : t('acct.delete.go')}
              </button>
              <button
                type="button"
                id="acct-delete-cancel"
                className="ghost-btn"
                disabled={state.busy}
                onClick={() => {
                  setConfirming(false);
                  setPassword('');
                  setEmpty(false);
                  reset();
                }}
              >
                {t('act.cancel')}
              </button>
              <span className="acct-result" role="status">
                {failure && failure.field !== 'current' && <span className="acct-bad">{t(failure.key, failure.values)}</span>}
              </span>
            </div>
          </form>
        ) : (
          <div className="acct-actions">
            <button type="button" id="acct-delete" className="ghost-btn is-danger" onClick={() => setConfirming(true)}>
              {t('acct.delete.title')}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

/** A date as the learner's language writes it. Hinglish writes dates the English way. */
function dayOf(time, speaks) {
  try {
    return new Intl.DateTimeFormat(speaks === 'hi-Latn' ? 'en' : speaks, { dateStyle: 'medium' }).format(new Date(time));
  } catch {
    return new Date(time).toISOString().slice(0, 10);
  }
}

/** The account of someone who is signed in: who they are, whether everything is saved, and the few things that can be changed. */
function Manage({ onDeleted }) {
  const t = useT();
  const user = useAccount((account) => account.user);
  const sync = useAccount((account) => account.sync);
  const speaks = useStore((state) => state.profile.speaks);
  const progress = useStore((state) => state.progress);
  const cards = useStore((state) => state.cards);

  // What another device did since this page was opened shows as soon as the account page is looked at.
  useEffect(() => {
    refresh();
  }, []);

  if (!user) return null;
  const called = user.name.replace(/\*/g, '').trim(); // an asterisk in a name would be read as emphasis
  const steps = Object.values(progress).reduce((sum, flags) => sum + Object.keys(flags).length, 0);
  const status = sync === 'saved' ? t('acct.sync.saved') : sync === 'offline' ? t('acct.sync.offline') : sync === 'error' ? t('acct.sync.error') : t('acct.sync.saving');

  return (
    <div className="page page-account">
      <main className="page-shell is-lesson">
        <header className="page-head">
          <div className="label brace">{t('nav.account')}</div>
          <h1 className="page-title acct-title">
            <Rich text={called ? t('acct.title', { name: called }) : t('acct.title.plain')} />
          </h1>
          <p className="page-sub acct-sub">{t('acct.sub', { email: user.email })}</p>
          <p id="acct-sync" className={`acct-sync is-${sync}`} role="status">
            <i aria-hidden="true" />
            <span>{status}</span>
          </p>
        </header>

        <section className="stat-strip">
          <div className="stat-cell">
            <span className="label">{t('acct.stat.steps')}</span>
            <strong id="acct-steps">{steps}</strong>
          </div>
          <div className="stat-cell">
            <span className="label">{t('review.saved')}</span>
            <strong id="acct-phrases">{Object.keys(cards).length}</strong>
          </div>
          <div className="stat-cell">
            <span className="label">{t('acct.stat.since')}</span>
            <strong>{dayOf(user.createdAt, speaks)}</strong>
          </div>
        </section>

        <div className="acct-grid">
          <div className="acct-col">
            <NameCard user={user} />
            <CodeCard />
          </div>
          <div className="acct-col">
            <PasswordCard user={user} />
            <LeaveCard onDeleted={onDeleted} />
          </div>
        </div>

        <p className="auth-privacy acct-privacy">
          {t('auth.privacy')}{' '}
          <Link to="privacy" className="auth-link">
            {t('auth.privacy.link')}
          </Link>
        </p>
      </main>
    </div>
  );
}

/**
 * Everything about the account on one route family: #/login, #/signup and #/reset for someone
 * who is not signed in, #/account for someone who is. Whoever opens the wrong one for their
 * state is shown the right one.
 */
export default function Account({ page, health, intended = '', gated = false }) {
  const status = useAccount((account) => account.status);
  const [pending, setPending] = useState(false); // a sign-in, a new account or a reset is under way
  // A recovery code that has to be seen before anything else. It belongs to whoever is signed in, so it is shown to nobody else.
  const [code, setCode] = useState(() => (getAccount().status === 'in' ? codeHeld() : ''));
  const [flash, setFlash] = useState(''); // the key of something to say once on the sign-in form
  const [origin] = useState(previousRoute); // where the person was before coming here
  const [savedIntended, setSavedIntended] = useState('');

  if (intended && intended !== savedIntended && !OWN_PAGES.includes(intended.split('/')[0])) {
    setSavedIntended(intended);
  }
  const from = savedIntended || (origin && !OWN_PAGES.includes(origin.split('/')[0]) ? origin : '');
  const back = from || 'learn';
  const mode = page === 'signup' ? 'up' : page === 'reset' ? 'reset' : 'in';

  const showCode = Boolean(code) && status === 'in';

  if (status === 'in' && !pending && !showCode) {
    return (
      <Manage
        onDeleted={() => {
          setSavedIntended('');
          setFlash('auth.deleted');
          navigate('login');
        }}
      />
    );
  }

  return (
    <div className="page page-auth">
      <Horizon />
      <main className={`page-shell auth-shell ${showCode ? 'is-code' : ''}`}>
        {showCode ? (
          <SaveCode
            code={code}
            onDone={() => {
              holdCode('');
              setCode('');
              setSavedIntended('');
              navigate(back);
            }}
          />
        ) : (
          <Entry
            mode={mode}
            back={back}
            off={health?.accounts === false}
            gated={gated}
            pending={pending}
            setPending={setPending}
            onCode={setCode}
            onHome={() => {
              setSavedIntended('');
            }}
            flash={flash}
          />
        )}
      </main>
    </div>
  );
}
