import { tidyEmail, tidyName } from '../../../server/accounts.js';
import { startApp } from '../server-kit.js';

/**
 * Random account operations on several accounts, checked after every step against a model of
 * what the server must hold: live sessions, ended sessions, passwords, recovery codes, names,
 * and deletion freeing the address. Every few steps every known token is checked against GET /api/me.
 */
export default {
  id: 1,
  kind: 'server',
  name: 'random account operations stay in step with a model of accounts, passwords, codes and sessions',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    try {
      const addresses = Array.from({ length: 4 }, (_, i) => `user${i}.${rng.word(3, 6)}@example.com`);
      const model = new Map(); // tidyEmail -> { id, email, name, password, code, tokens: Set<string> }
      const deadTokens = new Set();

      const freshPassword = () => `pw-${rng.string(12)}`;
      const verifyAllTokens = async () => {
        for (const acct of model.values()) {
          for (const token of acct.tokens) {
            const res = await app.call('GET', '/api/me', { token });
            equal(res.status, 200, `live token for ${acct.email} was rejected`);
            equal(res.json.user.id, acct.id, 'GET /api/me returned the wrong account id');
            equal(res.json.user.name, acct.name, 'GET /api/me returned the wrong name');
          }
        }
        for (const token of rng.sample([...deadTokens], Math.min(8, deadTokens.size))) {
          const res = await app.call('GET', '/api/me', { token });
          equal(res.status, 401, 'ended token was accepted');
          equal(res.json?.code, 'signed_out', 'ended token did not say signed_out');
        }
      };

      const steps = rng.int(80, 120);
      let ops = 0;
      for (let i = 0; i < steps; i += 1) {
        const email = rng.pick(addresses);
        const key = tidyEmail(email);
        const acct = model.get(key);
        const op = rng.pick(['signup', 'login', 'loginBad', 'rename', 'changePassword', 'newCode', 'reset', 'logout', 'delete']);
        ops += 1;

        if (op === 'signup') {
          const password = freshPassword();
          const rawName = rng.bool(0.7) ? rng.text(24, 0.25) : '';
          const res = await app.call('POST', '/api/auth/signup', { body: { email, password, name: rawName } });
          if (acct) {
            equal(res.status, 409, 'duplicate signup was not refused 409');
            equal(res.json?.code, 'email_taken', 'duplicate signup had wrong code');
          } else {
            equal(res.status, 201, `new signup for ${email} failed: ${res.text}`);
            model.set(key, {
              id: res.json.user.id,
              email: key,
              name: tidyName(rawName),
              password,
              code: res.json.recoveryCode,
              tokens: new Set([res.json.token]),
            });
            equal(res.json.user.name, tidyName(rawName), 'signup did not tidy name');
          }
        } else if (op === 'login') {
          const password = acct ? acct.password : freshPassword();
          const res = await app.call('POST', '/api/auth/login', { body: { email, password } });
          if (!acct) {
            equal(res.status, 401, 'login for unknown address was not 401');
            equal(res.json?.code, 'wrong_login', 'unknown address had wrong code');
          } else {
            equal(res.status, 200, 'valid login failed');
            acct.tokens.add(res.json.token);
            if (acct.tokens.size > 10) {
              // The store keeps at most 10 sessions; keep model bounded by querying which are still alive.
              for (const tok of [...acct.tokens]) {
                const probe = await app.call('GET', '/api/me', { token: tok });
                if (probe.status !== 200) {
                  acct.tokens.delete(tok);
                  deadTokens.add(tok);
                }
              }
            }
          }
        } else if (op === 'loginBad') {
          const res = await app.call('POST', '/api/auth/login', { body: { email, password: freshPassword() } });
          equal(res.status, 401, 'wrong password login was not 401');
          equal(res.json?.code, 'wrong_login', 'wrong password login had wrong code');
        } else if (op === 'rename' && acct && acct.tokens.size) {
          const token = rng.pick([...acct.tokens]);
          const rawName = rng.text(80, 0.3);
          const res = await app.call('PATCH', '/api/me', { token, body: { name: rawName } });
          equal(res.status, 200, 'rename failed');
          acct.name = tidyName(rawName);
          equal(res.json.user.name, acct.name, 'renamed user did not match tidyName');
        } else if (op === 'changePassword' && acct && acct.tokens.size) {
          const token = rng.pick([...acct.tokens]);
          if (rng.bool(0.35)) {
            const res = await app.call('POST', '/api/me/password', { token, body: { current: freshPassword(), password: freshPassword() } });
            equal(res.status, 403, 'wrong current password was not 403');
            equal(res.json?.code, 'wrong_password', 'wrong current password had wrong code');
          } else {
            const nextPw = freshPassword();
            const res = await app.call('POST', '/api/me/password', { token, body: { current: acct.password, password: nextPw } });
            equal(res.status, 204, 'changePassword failed');
            const oldPw = acct.password;
            acct.password = nextPw;
            for (const other of [...acct.tokens]) {
              if (other !== token) {
                acct.tokens.delete(other);
                deadTokens.add(other);
              }
            }
            const oldTry = await app.call('POST', '/api/auth/login', { body: { email, password: oldPw } });
            equal(oldTry.status, 401, 'old password still worked after changePassword');
          }
        } else if (op === 'newCode' && acct && acct.tokens.size) {
          const token = rng.pick([...acct.tokens]);
          if (rng.bool(0.3)) {
            const res = await app.call('POST', '/api/me/recovery', { token, body: { password: freshPassword() } });
            equal(res.status, 403, 'wrong password for recovery code was not 403');
          } else {
            const oldCode = acct.code;
            const res = await app.call('POST', '/api/me/recovery', { token, body: { password: acct.password } });
            equal(res.status, 200, 'new recovery code failed');
            check(res.json.recoveryCode && res.json.recoveryCode !== oldCode, 'new recovery code did not change');
            acct.code = res.json.recoveryCode;
            const oldTry = await app.call('POST', '/api/auth/reset', { body: { email, code: oldCode, password: freshPassword() } });
            equal(oldTry.status, 401, 'old recovery code still worked after replacement');
          }
        } else if (op === 'reset') {
          if (!acct || rng.bool(0.35)) {
            const res = await app.call('POST', '/api/auth/reset', { body: { email, code: 'AAAAA-BBBBB-CCCCC-DDDDD', password: freshPassword() } });
            equal(res.status, 401, 'wrong recovery code was not 401');
            equal(res.json?.code, 'wrong_code', 'wrong recovery code had wrong code');
          } else {
            const nextPw = freshPassword();
            const res = await app.call('POST', '/api/auth/reset', { body: { email, code: acct.code, password: nextPw } });
            equal(res.status, 200, 'valid reset failed');
            for (const old of acct.tokens) deadTokens.add(old);
            acct.tokens = new Set([res.json.token]);
            acct.password = nextPw;
            acct.code = res.json.recoveryCode;
          }
        } else if (op === 'logout' && acct && acct.tokens.size) {
          const token = rng.pick([...acct.tokens]);
          const res = await app.call('POST', '/api/auth/logout', { token });
          equal(res.status, 204, 'logout did not return 204');
          acct.tokens.delete(token);
          deadTokens.add(token);
        } else if (op === 'delete' && acct && acct.tokens.size) {
          const token = rng.pick([...acct.tokens]);
          if (rng.bool(0.4)) {
            const res = await app.call('POST', '/api/me/delete', { token, body: { password: freshPassword() } });
            equal(res.status, 403, 'delete with wrong password was not 403');
          } else {
            const res = await app.call('POST', '/api/me/delete', { token, body: { password: acct.password } });
            equal(res.status, 204, 'delete failed');
            for (const old of acct.tokens) deadTokens.add(old);
            model.delete(key);
          }
        }

        if (i % 10 === 9) await verifyAllTokens();
      }
      await verifyAllTokens();
      note(`${ops} operations across ${addresses.length} addresses, ${model.size} accounts alive, ${deadTokens.size} ended tokens verified`);
    } finally {
      await app.close();
    }
  },
};
