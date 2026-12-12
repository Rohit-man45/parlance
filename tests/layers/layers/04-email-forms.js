import { startApp } from '../server-kit.js';

/**
 * One email address written in different cases, surrounding whitespace, or NFKC-equivalent forms
 * (including characters like J + combining caron that only compose in lower case) must map to
 * one account. Non-ASCII addresses must be accepted, and malformed addresses refused with 400
 * and field 'email' on signup, login and reset.
 */
export default {
  id: 4,
  kind: 'server',
  name: 'email spellings fold to one account, Unicode addresses work, and malformed ones fail on field email',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    try {
      const pw = `pw-${rng.string(12)}`;

      // Random case / padding / NFKC variants of the same address.
      let variantsChecked = 0;
      for (let i = 0; i < 20; i += 1) {
        const local = `${rng.word(3, 6)}${rng.pick(['', '.a', '_b', '+tag'])}`;
        const domain = `${rng.word(3, 7)}.${rng.pick(['com', 'org', 'de', 'jp'])}`;
        const base = `${local}@${domain}`;
        const makeVariant = () => {
          const mixed = [...base]
            .map((ch) => {
              if (/[a-z]/.test(ch) && rng.bool(0.4)) return ch.toUpperCase();
              if (/[a-z]/.test(ch) && rng.bool(0.15)) return String.fromCodePoint(ch.charCodeAt(0) + 0xfee0); // full-width
              return ch;
            })
            .join('');
          const pad = ' '.repeat(rng.int(0, 3));
          return `${pad}${mixed}${pad}`;
        };
        const first = makeVariant();
        const up = await app.call('POST', '/api/auth/signup', { body: { email: first, password: pw } });
        equal(up.status, 201, `signup failed for ${JSON.stringify(first)}: ${up.text}`);
        equal(up.json.user.email, base, 'stored email was not folded to canonical lowercase');

        for (let v = 0; v < 3; v += 1) {
          const alt = makeVariant();
          const dup = await app.call('POST', '/api/auth/signup', { body: { email: alt, password: pw } });
          equal(dup.status, 409, `variant ${JSON.stringify(alt)} did not collide with ${base}`);
          const login = await app.call('POST', '/api/auth/login', { body: { email: alt, password: pw } });
          equal(login.status, 200, `variant ${JSON.stringify(alt)} could not sign in`);
          equal(login.json.user.id, up.json.user.id, 'variant signed into a different id');
          variantsChecked += 1;
        }
      }

      // Unicode + combining-mark addresses (including J + combining caron).
      const intl = ['J\u030cana@example.com', 'müller@bücher.de', 'अमित@उदाहरण.भारत', 'たろう@例え.jp', 'T\u0308om@example.org'];
      for (const email of intl) {
        const up = await app.call('POST', '/api/auth/signup', { body: { email, password: pw } });
        equal(up.status, 201, `Unicode signup failed for ${email}: ${up.text}`);
        for (const form of [email, up.json.user.email, email.toLowerCase(), email.normalize('NFC')]) {
          const login = await app.call('POST', '/api/auth/login', { body: { email: form, password: pw } });
          equal(login.status, 200, `Unicode login failed for ${form} (created as ${email})`);
          equal(login.json.user.id, up.json.user.id, 'Unicode login id mismatch');
        }
      }

      // Malformed addresses refused 400 with field 'email' on signup, login, and reset.
      const bad = [
        '',
        '   ',
        'no-at-sign.com',
        'two@@example.com',
        'a@b@c.com',
        'space inside@example.com',
        'user@nodot',
        'user@trailingdot.',
        'user@.leadingdot.com',
        'user@a..b.com',
        'user@a.b', // single-char TLD
        '@example.com',
        `${'a'.repeat(65)}@example.com`,
        `${'a'.repeat(50)}@${'b'.repeat(210)}.com`,
      ];
      for (const email of bad) {
        for (const [pathname, body] of [
          ['/api/auth/signup', { email, password: pw }],
          ['/api/auth/login', { email, password: pw }],
          ['/api/auth/reset', { email, code: 'AAAAA-BBBBB-CCCCC-DDDDD', password: pw }],
        ]) {
          const res = await app.call('POST', pathname, { body });
          equal(res.status, 400, `${pathname} accepted malformed email ${JSON.stringify(email)}`);
          equal(res.json?.field, 'email', `${pathname} did not blame field email for ${JSON.stringify(email)}`);
        }
      }
      check(variantsChecked === 60, 'checked all 60 variants');
      note(`20 random accounts x 3 variants, ${intl.length} Unicode addresses, ${bad.length} malformed addresses x 3 routes`);
    } finally {
      await app.close();
    }
  },
};
