import Rich from '../components/Rich.jsx';
import { useT } from '../i18n/index.js';
import { useAccount } from '../lib/account.js';
import { Link } from '../router.jsx';

/**
 * What is stored, where, and how to remove it: the facts of server/accounts.js, lib/store.js and
 * lib/ai.js in the learner's language. When what the code keeps changes, this page changes with it.
 */
export default function Privacy() {
  const t = useT();
  const signedIn = useAccount((account) => account.status === 'in');
  return (
    <div className="page page-privacy">
      <main className="page-shell is-lesson">
        <header className="page-head">
          <div className="label brace">{t('auth.privacy.link')}</div>
          <h1 className="page-title">
            <Rich text={t('priv.title')} />
          </h1>
          <p className="page-sub">{t('priv.sub')}</p>
        </header>

        <div className="priv-grid">
          <section className="acct-card">
            <h2 className="acct-card-title">{t('priv.guest.title')}</h2>
            <p className="acct-card-body">{t('priv.guest.body')}</p>
          </section>

          <section className="acct-card">
            <h2 className="acct-card-title">{t('priv.acct.title')}</h2>
            <ul className="priv-list">
              <li>{t('priv.acct.1')}</li>
              <li>{t('priv.acct.2')}</li>
              <li>{t('priv.acct.3')}</li>
              <li>{t('priv.acct.4')}</li>
            </ul>
          </section>

          <section className="acct-card">
            <h2 className="acct-card-title">{t('priv.never.title')}</h2>
            <ul className="priv-list">
              <li>{t('priv.never.1')}</li>
              <li>{t('priv.never.2')}</li>
              <li>{t('priv.never.3')}</li>
            </ul>
          </section>

          <section className="acct-card">
            <h2 className="acct-card-title">{t('priv.ai.title')}</h2>
            <p className="acct-card-body">{t('priv.ai.body')}</p>
            <p className="acct-card-body">{t('priv.none')}</p>
          </section>

          <section className="acct-card priv-wide">
            <h2 className="acct-card-title">{t('priv.delete.title')}</h2>
            <p className="acct-card-body">{t('priv.delete.body', { reset: t('review.reset') })}</p>
            <div className="acct-actions">
              <Link to={signedIn ? 'account' : 'login'} id="priv-account" className="ghost-btn">
                {signedIn ? t('nav.account') : t('nav.signin')}
              </Link>
              <Link to={signedIn ? 'review' : ''} className="ghost-btn">
                {signedIn ? t('nav.review') : t('nav.home')}
              </Link>
            </div>
          </section>
        </div>

        <p className="auth-privacy acct-privacy">{t('priv.host')}</p>
      </main>
    </div>
  );
}
