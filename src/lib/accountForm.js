/**
 * What the account forms (views/Account.jsx) know without asking the server: whether an address
 * and a new password can be sent at all, and what to say when the server refuses.
 */

/** The same loose shape the server asks of an address (server/schemas.js): one @, no spaces, a domain with a dot. */
export const EMAIL = /^[^\s@]{1,64}@[^\s@.]+(?:\.[^\s@.]+)*\.[^\s@.]{2,}$/u;

/** The limits of server/passwords.js, counted the same way: in characters, after the keyboard's variants are made one. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;

/** Why a new password cannot be used, as the key of its message, or '' when its length is fine (the server checks the rest). */
export function lengthProblem(password) {
  const length = [...String(password).normalize('NFKC')].length;
  if (length < PASSWORD_MIN) return 'auth.err.short';
  if (length > PASSWORD_MAX) return 'auth.err.long';
  return '';
}

/**
 * What to say about a failed account request (lib/api.js): { key, values, field, wait }. `key` is
 * the message, `values` what it needs, `field` the field it belongs to when it is about one
 * ('email', 'password', or 'current' for a password typed to confirm), and `wait` the seconds
 * the server asked for.
 */
export function problem(err) {
  const code = err?.code;
  if (code === 'slow_down') {
    const seconds = Number(err.retryAfter) > 0 ? Math.ceil(Number(err.retryAfter)) : 60;
    return { key: 'auth.err.wait', values: { seconds }, wait: seconds };
  }
  if (code === 'wrong_login') return { key: 'auth.err.wrong' };
  if (code === 'wrong_code') return { key: 'auth.err.code' };
  if (code === 'wrong_password') return { key: 'auth.err.password', field: 'current' };
  if (code === 'email_taken') return { key: 'auth.err.exists', field: 'email' };
  if (code === 'weak_short') return { key: 'auth.err.short', field: 'password' };
  if (code === 'weak_long') return { key: 'auth.err.long', field: 'password' };
  if (code === 'weak_common') return { key: 'auth.err.common', field: 'password' };
  if (code === 'accounts_off') return { key: 'auth.err.off' };
  if (code === 'accounts_full') return { key: 'auth.err.full' };
  if (err?.status === 400 && err.field === 'email') return { key: 'auth.err.email', field: 'email' };
  if (err?.status === 0) return { key: 'error.offline' };
  if (err?.status === 429 || err?.status === 503) return { key: 'error.busy' };
  return { key: 'error.generic' };
}
