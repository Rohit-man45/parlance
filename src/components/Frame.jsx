import { useEffect, useState, useSyncExternalStore } from 'react';
import { LANGUAGES, LEVELS, SPOKEN } from '../../shared/index.js';
import { cap, useT } from '../i18n/index.js';
import { useAccount } from '../lib/account.js';
import { openConnect, openTutor } from '../lib/assist.js';
import { dueCards } from '../lib/srs.js';
import { setProfile, useStore } from '../lib/store.js';
import { navigate, useRoute } from '../route.js';
import { Link } from '../router.jsx';
import Spark from './Spark.jsx';

/** Pages other than home scroll the window itself. True once the window has left its top. */
const watchScroll = (listener) => {
  window.addEventListener('scroll', listener, { passive: true });
  return () => window.removeEventListener('scroll', listener);
};
const hasScrolled = () => window.scrollY > 240;

/**
 * What stays on screen on every page:
 *   top-left      Parlance · what it is
 *   top-right     Learn, Explore, Review, the AI tutor, the interface language ("I speak"), the account and the menu
 *   bottom-left   how far the home page is scrolled, or the current course
 *   bottom-right  back to top
 * plus the menu drawer, which holds the navigation and the learner's choices.
 */
export default function Frame({ health, scrollPct = 0, hidden = false, lightTop = false, lightBottom = false, onBackToTop }) {
  const t = useT();
  const route = useRoute();
  const [page] = route;
  // The menu remembers the address it was opened on, so it closes by itself when the page changes.
  const address = route.join('/');
  const [openOn, setOpenOn] = useState(null);
  const open = openOn === address;
  const setOpen = (value) => setOpenOn(value ? address : null);
  const profile = useStore((s) => s.profile);
  const cards = useStore((s) => s.cards);
  const due = dueCards(Object.values(cards)).length;
  const live = health?.mode === 'live';
  // The way to the account: "Sign in" for a visitor, the first letter of their name for someone who is signed in.
  // A server that has no accounts shows neither.
  const user = useAccount((account) => account.user);
  const expired = useAccount((account) => account.notice) === 'expired';
  const hasAccounts = Boolean(user) || health?.accounts !== false;
  const locked = health?.accounts !== false && !user;
  const accountLabel = user ? t('nav.account') : t('nav.signin');
  const initial = user ? [...(user.name || user.email)][0].toUpperCase() : '';

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setOpenOn(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const scrolled = useSyncExternalStore(watchScroll, hasScrolled);

  const home = page === '';
  const world = page === 'world' || page === 'explore';
  // The hero and the globe keep both bottom corners clear. Elsewhere the course stays in view,
  // and "back to top" appears once there is a top to go back to.
  // Which place in the navigation the current page belongs to: the first lessons are part of Learn.
  const gated = locked && !['', 'login', 'signup', 'reset', 'privacy'].includes(page);
  const here = gated ? 'account' : world ? 'world' : page === 'foundation' ? 'learn' : ['login', 'signup', 'reset'].includes(page) ? 'account' : page;
  const quietCourse = (home && scrollPct < 1) || (world && !gated);
  const atTop = home ? scrollPct < 1 : (world && !gated) || !scrolled;
  const nameOf = (code) => cap(t(`lang.${code}`));
  const course = `${nameOf(profile.speaks)} → ${nameOf(profile.learns)} · ${profile.level}`;
  const light = lightTop ? 'is-light' : '';

  const links = [
    { to: '', label: t('nav.home') },
    { to: 'learn', label: t('nav.learn') },
    { to: 'world', label: t('nav.explore') },
    { to: 'review', label: t('nav.review'), count: due },
  ];

  const scrollTop = () => {
    if (onBackToTop) onBackToTop();
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      <header className={`chrome ${hidden ? 'is-hidden' : ''}`}>
        <Link to="" className={`chrome-corner chrome-tl label ${light}`} data-cursor={t('nav.home')} onClick={() => setOpen(false)}>
          Parlance
          <span className="chrome-tagline"> · {t('nav.tagline')}</span>
        </Link>

        <nav className={`chrome-corner chrome-tr ${light}`} aria-label={t('nav.menu')}>
          <Link to="learn" className={`chrome-item chrome-link label ${here === 'learn' ? 'is-active' : ''}`} data-cursor={t('nav.learn')}>
            {t('nav.learn')}
          </Link>
          <Link to="world" id="nav-world" className={`chrome-item chrome-link label ${world && !gated ? 'is-active' : ''}`} data-cursor="→">
            {t('nav.explore')}
          </Link>
          <Link to="review" className={`chrome-item chrome-link label ${page === 'review' && !gated ? 'is-active' : ''}`} data-cursor={t('nav.review')}>
            {t('nav.review')}
            {due > 0 && !locked && <span className="chrome-count">{due}</span>}
          </Link>
          <button
            type="button"
            id="nav-ai"
            className="chrome-item chrome-ai label"
            data-cursor={t('ask.send')}
            aria-label={t('ai.name')}
            onClick={() => (locked ? navigate('login') : openTutor())}
          >
            <Spark />
            <span className="chrome-ai-text">{t('ai.name')}</span>
            <i className={`ai-dot ${live ? 'is-live' : ''}`} aria-hidden="true" />
          </button>
          <label className="chrome-item chrome-lang label" title={t('set.speaks')}>
            <span aria-hidden="true">{SPOKEN.find((l) => l.code === profile.speaks)?.native}</span>
            <span className="sr-only">{t('set.speaks')}</span>
            <select id="ui-language" value={profile.speaks} onChange={(e) => setProfile({ speaks: e.target.value })}>
              {SPOKEN.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.native}
                </option>
              ))}
            </select>
          </label>
          {hasAccounts && (
            <Link
              to={user ? 'account' : 'login'}
              id="nav-account"
              className={`chrome-item chrome-link chrome-acct label ${here === 'account' ? 'is-active' : ''} ${expired ? 'has-notice' : ''}`}
              data-cursor={accountLabel}
              aria-label={accountLabel}
              title={user ? user.email : undefined}
            >
              {user ? (
                <span className="chrome-avatar" aria-hidden="true">
                  {initial}
                </span>
              ) : (
                <>
                  <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                    <circle cx="8" cy="5.4" r="2.7" />
                    <path d="M2.6 14.2c.5-2.9 2.6-4.5 5.4-4.5s4.9 1.6 5.4 4.5" />
                  </svg>
                  <span className="chrome-acct-text">{accountLabel}</span>
                </>
              )}
            </Link>
          )}
          <button
            id="menu-open"
            type="button"
            className="chrome-item label brace"
            data-cursor={t('nav.menu')}
            aria-expanded={open}
            aria-controls="site-drawer"
            onClick={() => setOpen(true)}
          >
            {t('nav.menu')}
          </button>
        </nav>

        <div className={`chrome-corner chrome-bl label ${lightBottom ? 'is-light' : ''} ${quietCourse ? 'is-quiet' : ''}`}>
          {home ? `${t('nav.scroll')} ${scrollPct}%` : course}
        </div>

        <button
          id="back-to-top"
          type="button"
          className={`chrome-corner chrome-br label ${lightBottom ? 'is-light' : ''} ${atTop ? 'is-quiet' : ''}`}
          data-cursor="↑"
          tabIndex={atTop ? -1 : 0}
          onClick={scrollTop}
        >
          {t('nav.top')}
        </button>
      </header>

      <div className={`drawer-backdrop ${open ? 'is-open' : ''}`} aria-hidden={!open} onClick={() => setOpen(false)} />

      <aside id="site-drawer" className={`drawer ${open ? 'is-open' : ''}`} aria-hidden={!open} aria-label={t('nav.menu')} data-lenis-prevent>
        <button
          id="menu-close"
          type="button"
          className="drawer-close label brace"
          data-cursor={t('nav.close')}
          tabIndex={open ? 0 : -1}
          onClick={() => setOpen(false)}
        >
          {t('nav.close')}
        </button>

        <div className="drawer-inner">
          <nav aria-label={t('nav.menu')}>
            <ul className="drawer-nav">
              {links.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className={`drawer-link ${here === item.to ? 'is-active' : ''}`}
                    aria-current={here === item.to ? 'page' : undefined}
                    data-cursor="→"
                    tabIndex={open ? 0 : -1}
                    onClick={() => setOpen(false)}
                  >
                    <span>{item.label}</span>
                    {item.count > 0 && !locked && <span className="drawer-count">{item.count}</span>}
                  </Link>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  id="drawer-tutor"
                  className="drawer-link drawer-link-ai"
                  data-cursor={t('ask.send')}
                  tabIndex={open ? 0 : -1}
                  onClick={() => {
                    setOpen(false);
                    if (locked) navigate('login');
                    else openTutor();
                  }}
                >
                  <span>{t('ai.name')}</span>
                  <Spark />
                </button>
              </li>
              {hasAccounts && (
                <li>
                  <Link
                    to={user ? 'account' : 'login'}
                    id="drawer-account"
                    className={`drawer-link ${here === 'account' ? 'is-active' : ''} ${expired ? 'has-notice' : ''}`}
                    aria-current={here === 'account' ? 'page' : undefined}
                    data-cursor="→"
                    tabIndex={open ? 0 : -1}
                    onClick={() => setOpen(false)}
                  >
                    <span>{accountLabel}</span>
                  </Link>
                </li>
              )}
            </ul>
          </nav>

          <div className="drawer-meta">
            <div className="drawer-field">
              <label htmlFor="drawer-speaks" className="label">
                {t('set.speaks')}
              </label>
              <select id="drawer-speaks" value={profile.speaks} tabIndex={open ? 0 : -1} onChange={(e) => setProfile({ speaks: e.target.value })}>
                {SPOKEN.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.native}
                  </option>
                ))}
              </select>
            </div>

            <div className="drawer-field">
              <label htmlFor="drawer-learns" className="label">
                {t('set.learns')}
              </label>
              <select id="drawer-learns" value={profile.learns} tabIndex={open ? 0 : -1} onChange={(e) => setProfile({ learns: e.target.value })}>
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {nameOf(l.code)} · {l.native}
                  </option>
                ))}
              </select>
            </div>

            <div className="drawer-field drawer-field-wide">
              <span className="label">{t('set.level')}</span>
              <div className="drawer-levels">
                {LEVELS.map((lv) => (
                  <button
                    key={lv.id}
                    type="button"
                    tabIndex={open ? 0 : -1}
                    className={`drawer-lvl ${profile.level === lv.id ? 'is-on' : ''}`}
                    aria-pressed={profile.level === lv.id}
                    onClick={() => setProfile({ level: lv.id })}
                  >
                    {lv.id} · {t(`level.${lv.id}`)}
                  </button>
                ))}
              </div>
              <p className="drawer-hint">{t('set.levelHint')}</p>
            </div>

            <div className="drawer-status">
              <button
                type="button"
                id="drawer-ai"
                className="drawer-ai"
                tabIndex={open ? 0 : -1}
                onClick={() => {
                  setOpen(false);
                  if (locked) navigate('login');
                  else openConnect();
                }}
              >
                <i className={`ai-dot ${live ? 'is-live' : ''}`} aria-hidden="true" />
                <span>{live ? t('ai.connected', { model: health.model }) : t('ai.off')}</span>
                <u>{live ? t('ai.change') : t('ai.connect')}</u>
              </button>
              <span>{health?.voice === 'neural' ? t('status.neuralVoice') : t('status.browserVoice')}</span>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
