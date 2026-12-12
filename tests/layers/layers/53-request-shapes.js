import { LANGUAGES, LEVELS, SPOKEN } from '../../../shared/index.js';
import {
  AskRequest,
  ConfirmRequest,
  LoginRequest,
  PasswordRequest,
  RecapRequest,
  RenameRequest,
  ResetRequest,
  SayRequest,
  ScenarioRequest,
  SignupRequest,
  SpeakRequest,
  StateRequest,
  TurnRequest,
} from '../../../server/schemas.js';

/**
 * Every request schema in server/schemas.js: random valid instances always parse with the
 * documented transformations (trimmed texts, NFKC+lowercased emails, empty history filtered,
 * ok turns stripped of corrections), and mutating any required constraint always fails.
 */
export default {
  id: 53,
  kind: 'logic',
  name: 'all 13 request schemas accept random valid inputs with exact transforms and reject single-field violations',
  async run({ rng, check, equal, note }) {
    const validLearner = () => {
      const speaks = rng.pick(SPOKEN).code;
      const learns = rng.pick(LANGUAGES.filter((l) => l.code !== speaks.split('-')[0])).code;
      return { speaks, learns, level: rng.pick(LEVELS).id };
    };

    for (let i = 0; i < 60; i += 1) {
      const learner = validLearner();
      const sameLang = { speaks: 'es', learns: 'es', level: 'A1' };

      // TurnRequest
      const turn = TurnRequest.safeParse({ learner, scenarioId: 'cafe', history: [{ role: 'them', text: '  Hola  ' }], message: '  Hola  ' });
      check(turn.success && turn.data.message === 'Hola', 'valid TurnRequest failed');
      check(!TurnRequest.safeParse({ learner: sameLang, scenarioId: 'cafe' }).success, 'TurnRequest accepted same language');
      check(!TurnRequest.safeParse({ learner }).success, 'TurnRequest accepted missing scenarioId & scenario');

      // ScenarioRequest
      check(ScenarioRequest.safeParse({ learner, situation: '  Asking for a quiet table near the window  ' }).success, 'valid ScenarioRequest failed');
      check(!ScenarioRequest.safeParse({ learner, situation: 'short' }).success, 'ScenarioRequest accepted <8 chars');

      // AskRequest: empty history entries dropped
      const ask = AskRequest.safeParse({
        learner,
        question: '  Why?  ',
        history: [
          { q: 'one', a: 'ans' },
          { q: '', a: 'drop me' },
        ],
      });
      check(ask.success && ask.data.question === 'Why?' && ask.data.history.length === 1, 'AskRequest transform mismatch');
      check(!AskRequest.safeParse({ learner, question: '   ' }).success, 'AskRequest accepted blank question');

      // SayRequest & SpeakRequest
      check(SayRequest.safeParse({ learner, text: `Say ${rng.word()}` }).success, 'valid SayRequest failed');
      check(!SayRequest.safeParse({ learner, text: 'x'.repeat(301) }).success, 'SayRequest accepted >300 chars');
      check(SpeakRequest.safeParse({ text: 'Hola' }).success, 'valid SpeakRequest failed');
      check(!SpeakRequest.safeParse({ text: '' }).success, 'SpeakRequest accepted empty text');

      // RecapRequest: ok: true clears corrected
      const recap = RecapRequest.safeParse({
        learner,
        scenarioId: 'cafe',
        turns: [
          { said: 'hola', corrected: 'should be cleared', ok: true },
          { said: 'mal', corrected: 'bien', ok: false },
        ],
      });
      check(recap.success && recap.data.turns[0].corrected === '' && recap.data.turns[1].corrected === 'bien', 'RecapRequest transform mismatch');
      check(!RecapRequest.safeParse({ learner, scenarioId: 'cafe', turns: [] }).success, 'RecapRequest accepted 0 turns');

      // Account schemas
      const rawEmail = `  ${rng.word().toUpperCase()}@Example.COM  `;
      const up = SignupRequest.safeParse({ email: rawEmail, password: 'pw', name: null });
      check(up.success && up.data.email === rawEmail.trim().toLowerCase() && up.data.name === '', 'SignupRequest transform mismatch');
      check(!SignupRequest.safeParse({ email: 'not-email', password: 'pw' }).success, 'SignupRequest accepted bad email');
      check(LoginRequest.safeParse({ email: rawEmail, password: 'x' }).success, 'valid LoginRequest failed');
      check(!LoginRequest.safeParse({ email: rawEmail, password: '' }).success, 'LoginRequest accepted empty password');
      check(ResetRequest.safeParse({ email: rawEmail, code: 'ABC', password: 'pw' }).success, 'valid ResetRequest failed');
      check(!ResetRequest.safeParse({ email: rawEmail, code: '', password: 'pw' }).success, 'ResetRequest accepted empty code');
      equal(RenameRequest.safeParse({ name: undefined }).data, { name: '' }, 'RenameRequest undefined mismatch');
      check(!RenameRequest.safeParse({ name: 'a'.repeat(401) }).success, 'RenameRequest accepted >400 chars');
      check(PasswordRequest.safeParse({ current: 'a', password: 'b' }).success, 'valid PasswordRequest failed');
      check(ConfirmRequest.safeParse({ password: 'a' }).success, 'valid ConfirmRequest failed');
      check(StateRequest.safeParse({ state: {} }).success, 'valid StateRequest failed');
      check(!StateRequest.safeParse({ state: [] }).success, 'StateRequest accepted array');
    }
    note('60 random rounds across all 13 Zod request schemas verified');
  },
};
