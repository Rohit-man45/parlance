import { Component, useCallback, useEffect, useState } from 'react';
import AIConnect from './components/AIConnect.jsx';
import AskTutor from './components/AskTutor.jsx';
import Cursor from './components/Cursor.jsx';
import Frame from './components/Frame.jsx';
import LiquidGlassDefs from './components/LiquidGlassDefs.jsx';
import Home from './home/Home.jsx';
import { opensWithLoader } from './home/opening.js';
import { translate, useT } from './i18n/index.js';
import { resume, useAccount } from './lib/account.js';
import { useAI } from './lib/ai.js';
import { getHealth } from './lib/api.js';
import { closeConnect, closeTutor } from './lib/assist.js';
import { setNeuralVoice } from './lib/speech.js';
import { getState, useStore } from './lib/store.js';
import { navigate, useRoute } from './route.js';
import Account from './views/Account.jsx';
import Foundation from './views/Foundation.jsx';
import Learn from './views/Learn.jsx';
import Practice from './views/Practice.jsx';
import Privacy from './views/Privacy.jsx';
import Review from './views/Review.jsx';
import World from './views/World.jsx';

/** The pages of the account: signing in, creating one, a new password, and the account itself (views/Account.jsx). */
const ACCOUNT_PAGES = ['login', 'signup', 'reset', 'account'];
/** Pages accessible before signing in when accounts are enabled: the Home landing page, auth flows, and Privacy. */
const PUBLIC_PAGES = ['', 'login', 'signup', 'reset', 'privacy'];

/** If a page crashes, say so in the learner's language and offer the way home. */
class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    const t = (key) => translate(getState().profile.speaks, key);
    return (
      <div className="page page-error">
        <main className="page-shell">
          <h1 className="page-title">{t('error.page')}</h1>
          <p className="page-sub">{String(this.state.error?.message || this.state.error)}</p>
          <button
            type="button"
            className="primary-btn"
            onClick={() => {
              this.setState({ error: null });
              navigate('');
            }}
          >
            {t('error.home')}
          </button>
        </main>
      </div>
    );
  }
}

export default function App() {
  const t = useT();
  const route = useRoute();
  const [page, id] = route;
  const speaks = useStore((s) => s.profile.speaks);
  const status = useAccount((account) => account.status);
  const [health, setHealth] = useState(null);
  // The frame starts hidden when the home page is about to play its opening, so it is never painted and then taken away.
  const [chrome, setChrome] = useState(() => ({ hidden: page === '' && opensWithLoader(), scrollPct: 0, lightTop: false, lightBottom: false, onBackToTop: null }));

  const updateChrome = useCallback((patch) => {
    setChrome((prev) => {
      const next = { ...prev, ...patch };
      if (
        next.hidden === prev.hidden &&
        next.scrollPct === prev.scrollPct &&
        next.lightTop === prev.lightTop &&
        next.lightBottom === prev.lightBottom &&
        next.onBackToTop === prev.onBackToTop
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  // Which tutor answers depends on the learner's own key (lib/ai.js), so the server is asked again when it changes.
  const ai = useAI();
  useEffect(() => {
    let stale = false;
    getHealth()
      .then((info) => {
        if (stale) return;
        setHealth(info);
        setNeuralVoice(info.voice === 'neural');
      })
      .catch(() => {
        if (!stale) setHealth({ mode: 'demo', model: 'offline', voice: 'browser', promptVersion: '', source: 'none', providers: [] });
      });
    return () => {
      stale = true;
    };
  }, [ai]);

  // Someone who was signed in the last time is signed in again, and their progress is brought in step with the account.
  useEffect(() => {
    resume();
  }, []);

  const locked = health?.accounts !== false && status !== 'in';

  // Close AI modals if the session signs out or expires.
  useEffect(() => {
    if (locked) {
      closeTutor();
      closeConnect();
    }
  }, [locked]);

  // The page itself is in the learner's language too: screen readers, spell-checkers and
  // the fonts chosen in styles/base.css all read it from <html lang>.
  useEffect(() => {
    document.documentElement.lang = speaks;
    document.title = t('meta.title');
  }, [speaks, t]);

  const isHome = page === '';
  const isWorld = page === 'world' || page === 'explore';
  const isAccount = ACCOUNT_PAGES.includes(page);
  const known = ['', 'learn', 'foundation', 'review', 'world', 'explore', 'privacy'].includes(page) || isAccount;
  const gated = locked && !PUBLIC_PAGES.includes(page);
  const intended = gated ? (known && page !== 'account' ? route.join('/') : 'learn') : '';

  return (
    <div className={`app ${chrome.lightTop ? 'light' : ''}`}>
      <LiquidGlassDefs />
      <div className="page-grain" aria-hidden="true" />
      <Cursor />

      <Frame
        health={health}
        scrollPct={chrome.scrollPct}
        hidden={isHome && chrome.hidden}
        lightTop={isHome && chrome.lightTop}
        lightBottom={isHome && chrome.lightBottom}
        onBackToTop={chrome.onBackToTop}
      />

      <ErrorBoundary>
        {gated || isAccount ? (
          <Account page={gated ? 'login' : page} health={health} intended={intended} gated={gated && page !== 'account'} />
        ) : (
          <>
            {isHome && <Home health={health} onChrome={updateChrome} />}
            {((page === 'learn' && !id) || !known) && <Learn health={health} />}
            {page === 'learn' && id && <Practice key={id} id={id} health={health} />}
            {page === 'foundation' && <Foundation key={id || 'sounds'} id={id || 'sounds'} />}
            {page === 'review' && <Review />}
            {isWorld && <World />}
            {page === 'privacy' && <Privacy />}
          </>
        )}
      </ErrorBoundary>

      {!locked && <AskTutor health={health} />}
      {!locked && <AIConnect health={health} />}
    </div>
  );
}
