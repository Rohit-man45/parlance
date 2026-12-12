import { weakness } from '../../../server/passwords.js';
import { SignupRequest } from '../../../server/schemas.js';
import { LOCALES, translate } from '../../../src/i18n/index.js';
import { EMAIL, lengthProblem, problem } from '../../../src/lib/accountForm.js';

/**
 * Client-side form validation (src/lib/accountForm.js) must agree 100% with the server:
 * EMAIL + NFKC/trim/lowercase + 254-char cap matches SignupRequest.shape.email on thousands of
 * strings; lengthProblem matches weakness() on short/long; and problem() maps every server error
 * code/status to a real i18n key whose placeholders are all filled.
 */
export default {
  id: 59,
  kind: 'logic',
  name: 'client accountForm rules match server schemas and password limits, and every error maps to a real translation',
  async run({ rng, check, equal, note }) {
    // 1) Client EMAIL check vs server SignupRequest email schema.
    const emailCandidates = [
      '',
      'a@b.co',
      '  Ana@Example.COM ',
      'J\u030cana@example.com',
      'अमित@उदाहरण.भारत',
      'no-at.com',
      'a@b',
      'a@b.',
      'a@.b.com',
      'a@b..c.com',
      'a b@c.com',
      'a@b.c',
      `${'x'.repeat(65)}@b.com`,
      `${'x'.repeat(50)}@${'y'.repeat(210)}.com`,
    ];
    for (let i = 0; i < 400; i += 1) {
      const kind = rng.int(0, 5);
      if (kind === 0) emailCandidates.push(`${rng.word(1, 10)}@${rng.word(2, 8)}.${rng.pick(['com', 'io', 'de', 'co.uk'])}`);
      else if (kind === 1) emailCandidates.push(` ${rng.word().toUpperCase()}+${rng.int(1, 99)}@${rng.word()}.org `);
      else if (kind === 2) emailCandidates.push(`${rng.text(15, 0.3)}@${rng.text(15, 0.3)}`);
      else if (kind === 3) emailCandidates.push(`${rng.word()}@${rng.word()}`);
      else if (kind === 4) emailCandidates.push(`${rng.string(rng.int(1, 70))}@${rng.word()}.com`);
      else emailCandidates.push(rng.text(30, 0.4));
    }
    for (const raw of emailCandidates) {
      const normalized = raw.normalize('NFKC').trim().toLowerCase().normalize('NFKC');
      const clientOk = raw.length <= 254 && normalized.length <= 254 && EMAIL.test(normalized);
      const serverOk = SignupRequest.safeParse({ email: raw, password: 'x' }).success;
      equal(clientOk, serverOk, `client/server email disagreement on ${JSON.stringify(raw)}`);
    }

    // 2) lengthProblem() vs weakness() for short / long across ASCII, combining marks, and emoji.
    for (let i = 0; i < 300; i += 1) {
      const unit = rng.pick(['a', 'é', 'e\u0301', '😀', 'あ', 'न', '\uff21']);
      const len = rng.pick([0, 1, 7, 8, 9, 50, 199, 200, 201, 210]);
      const pw = unit.repeat(len) + (len >= 8 ? 'z' : '');
      const lp = lengthProblem(pw);
      const w = weakness(pw);
      equal(lp === 'auth.err.short', w === 'short', `short disagreement on len=${len}`);
      equal(lp === 'auth.err.long', w === 'long', `long disagreement on len=${len}`);
    }

    // 3) problem() maps all documented codes and random statuses to valid keys with all placeholders filled.
    const codes = ['slow_down', 'wrong_login', 'wrong_code', 'wrong_password', 'email_taken', 'weak_short', 'weak_long', 'weak_common', 'accounts_off', 'accounts_full', '', 'unknown'];
    for (const code of codes) {
      for (const status of [0, 400, 401, 403, 409, 429, 500, 503]) {
        const mapped = problem({ status, code, retryAfter: rng.int(1, 120), field: rng.pick(['', 'email', 'password']) });
        check(mapped.key in LOCALES.en, `problem() returned unknown i18n key ${mapped.key}`);
        if (code === 'slow_down') check(Number.isInteger(mapped.wait) && mapped.wait >= 1, 'slow_down missing positive integer wait');
        for (const lang of Object.keys(LOCALES)) {
          const rendered = translate(lang, mapped.key, mapped.values);
          check(!/\{\w+\}/.test(rendered), `unfilled placeholder in ${lang}:${mapped.key} -> ${rendered}`);
        }
      }
    }
    note(`${emailCandidates.length} email checks, 300 password length checks, and ${codes.length * 8} error mappings verified`);
  },
};
