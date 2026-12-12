import { startApp } from '../server-kit.js';

const KNOWN_COMMON = ['password', 'password123', '12345678', 'qwertyui', 'parlance123', 'letmein123', 'ADMIN123'];

/**
 * Password acceptance rules enforced across signup, changePassword and reset: 8 to 200 NFKC code
 * points, not common, not one repeated character, not equal to the email or its local part.
 * Accepted passwords sign in, NFKC-equivalent spellings sign in, and off-by-one passwords fail.
 */
export default {
  id: 5,
  kind: 'server',
  name: 'password rules hold across signup, change and reset, and NFKC-equivalent passwords sign in',
  async run({ rng, equal, note }) {
    const app = await startApp();
    try {
      const expectedWeakness = (password, email) => {
        const canon = String(password).normalize('NFKC');
        const len = [...canon].length;
        if (len < 8) return 'weak_short';
        if (len > 200) return 'weak_long';
        const lower = canon.toLowerCase();
        const addr = email.toLowerCase();
        if (KNOWN_COMMON.map((c) => c.toLowerCase()).includes(lower) || new Set(lower).size === 1) return 'weak_common';
        if (lower === addr || lower === addr.split('@')[0]) return 'weak_common';
        return '';
      };

      let accepted = 0;
      let rejected = 0;
      const samples = [];
      for (let i = 0; i < 40; i += 1) {
        const email = `pwuser${i}.${rng.word(4, 6)}@example.com`;
        const kind = rng.pick(['short', 'long', 'common', 'repeat', 'email', 'local', 'goodAscii', 'goodUnicode', 'goodEmoji']);
        let password;
        if (kind === 'short') password = rng.string(rng.int(1, 7));
        else if (kind === 'long') password = `a${rng.string(rng.int(200, 220))}`;
        else if (kind === 'common') password = rng.pick(KNOWN_COMMON);
        else if (kind === 'repeat') password = rng.pick(['a', '9', 'あ', '😀']).repeat(rng.int(8, 20));
        else if (kind === 'email') password = email;
        else if (kind === 'local') password = email.split('@')[0];
        else if (kind === 'goodUnicode') password = `${rng.pick(['café', 'नमस्ते', '日本語', 'straße'])}-${rng.string(6)}`;
        else if (kind === 'goodEmoji') password = `${'🌍🎉'.repeat(4)}${rng.string(2)}`; // 10 code points, >10 UTF-16 units
        else password = `ok-${rng.string(rng.int(6, 20))}`;
        samples.push({ email, password, expected: expectedWeakness(password, email) });
      }

      for (const s of samples) {
        const res = await app.call('POST', '/api/auth/signup', { body: { email: s.email, password: s.password } });
        if (s.expected) {
          equal(res.status, 400, `weak password (${s.expected}) was accepted`);
          equal(res.json?.code, s.expected, 'wrong weakness code on signup');
          rejected += 1;
        } else {
          equal(res.status, 201, `valid password was rejected: ${res.text}`);
          accepted += 1;
          // Exact password works; off-by-one fails.
          equal((await app.call('POST', '/api/auth/login', { body: { email: s.email, password: s.password } })).status, 200, 'exact login failed');
          equal((await app.call('POST', '/api/auth/login', { body: { email: s.email, password: `${s.password}x` } })).status, 401, 'extra char login succeeded');
        }
      }

      // NFKC equivalence: composed vs decomposed accents and full-width ASCII.
      const nfkcEmail = `nfkc.${rng.word()}@example.com`;
      const composed = 'caf\u00e9-secure-1';
      const decomposed = 'cafe\u0301-secure-1';
      const fullWidth = 'caf\u00e9-\uff53ecure-1';
      const up = await app.call('POST', '/api/auth/signup', { body: { email: nfkcEmail, password: composed } });
      equal(up.status, 201, 'NFKC signup failed');
      equal((await app.call('POST', '/api/auth/login', { body: { email: nfkcEmail, password: decomposed } })).status, 200, 'decomposed spelling failed');
      equal((await app.call('POST', '/api/auth/login', { body: { email: nfkcEmail, password: fullWidth } })).status, 200, 'full-width spelling failed');

      // Same weakness rules on /api/me/password and /api/auth/reset.
      for (const [bad, code] of [
        ['1234567', 'weak_short'],
        ['x'.repeat(201), 'weak_long'],
        ['password123', 'weak_common'],
        [nfkcEmail, 'weak_common'],
      ]) {
        const ch = await app.call('POST', '/api/me/password', { token: up.json.token, body: { current: composed, password: bad } });
        equal([ch.status, ch.json?.code], [400, code], `/api/me/password did not reject ${code}`);
        const rs = await app.call('POST', '/api/auth/reset', { body: { email: nfkcEmail, code: up.json.recoveryCode, password: bad } });
        equal([rs.status, rs.json?.code], [400, code], `/api/auth/reset did not reject ${code}`);
      }

      note(`${accepted} valid passwords accepted, ${rejected} weak passwords rejected, NFKC + change/reset checked`);
    } finally {
      await app.close();
    }
  },
};
