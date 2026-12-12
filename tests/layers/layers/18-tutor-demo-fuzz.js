import { LANGUAGES, LEVELS, SCENARIOS, SPOKEN } from '../../../shared/index.js';
import { newAccount, startApp } from '../server-kit.js';

/**
 * The tutor routes in demo mode: unauthenticated calls are refused with 401 signed_out when
 * accounts are enabled; signed-in random learners complete scripted role-plays through /api/turn,
 * /api/recap counts turns accurately, model-only routes answer 503, /api/speak answers 404, and
 * mutated invalid requests answer 400 (never 500).
 */
export default {
  id: 18,
  kind: 'server',
  name: 'demo tutor enforces sign-in, completes random role-plays, counts recaps, and refuses invalid inputs',
  async run({ rng, check, equal, note }) {
    const app = await startApp({ env: { RATE_LIMIT_PER_MIN: '100000' } });
    try {
      const randomLearner = () => {
        const speaks = rng.pick(SPOKEN).code;
        const learns = rng.pick(LANGUAGES.filter((l) => l.code !== speaks.split('-')[0])).code;
        return { speaks, learns, level: rng.pick(LEVELS).id };
      };

      // Signed-out requests to app/tutor routes must be refused with 401 signed_out.
      const guestTurn = await app.call('POST', '/api/turn', { body: { learner: randomLearner(), scenarioId: 'cafe', history: [], message: '' } });
      equal([guestTurn.status, guestTurn.json?.code], [401, 'signed_out'], 'unauthenticated /api/turn was not gated');
      equal((await app.call('GET', '/api/trace')).status, 401, 'unauthenticated /api/trace was not gated');

      const { token } = await newAccount(app, rng);

      // Run 8 random full conversations to completion.
      let totalTurns = 0;
      for (let c = 0; c < 8; c += 1) {
        const learner = randomLearner();
        const scenario = rng.pick(SCENARIOS);
        const history = [];
        let done = false;
        for (let step = 0; step < 24 && !done; step += 1) {
          const message = step === 0 ? '' : rng.bool(0.5) ? rng.text(30, 0.2) || 'hola' : 'si gracias';
          const res = await app.call('POST', '/api/turn', { token, body: { learner, scenarioId: scenario.id, history, message } });
          equal(res.status, 200, `demo /api/turn failed for ${scenario.id}`);
          check(res.json.reply === null || (typeof res.json.reply?.text === 'string' && res.json.reply.text.length > 0), 'bad reply shape');
          check(typeof res.json.done === 'boolean', 'done not boolean');
          if (message) history.push({ role: 'you', text: message });
          if (res.json.reply) history.push({ role: 'them', text: res.json.reply.text });
          done = res.json.done;
          totalTurns += 1;
        }
        check(done, `demo role-play for ${scenario.id} did not finish within 24 turns`);

        // Demo recap counts ok/total accurately.
        const turnCount = rng.int(1, 6);
        const turns = Array.from({ length: turnCount }, (_, idx) => {
          const ok = rng.bool();
          return { said: `line ${idx}`, corrected: ok ? '' : `better ${idx}`, ok };
        });
        const expectedOk = turns.filter((t) => t.ok).length;
        const recap = await app.call('POST', '/api/recap', { token, body: { learner, scenarioId: scenario.id, turns } });
        equal(recap.status, 200, 'demo /api/recap failed');
        equal(recap.json.score, { ok: expectedOk, total: turnCount }, 'demo recap score mismatch');
      }

      // Model-only routes return 503; /api/speak returns 404.
      const learner = randomLearner();
      equal((await app.call('POST', '/api/scenario', { token, body: { learner, situation: 'Returning a coat to a shop' } })).status, 503, '/api/scenario not 503 in demo');
      equal((await app.call('POST', '/api/ask', { token, body: { learner, question: 'How do I say hello?' } })).status, 503, '/api/ask not 503 in demo');
      equal((await app.call('POST', '/api/say', { token, body: { learner, text: 'Thank you' } })).status, 503, '/api/say not 503 in demo');
      equal((await app.call('POST', '/api/speak', { token, body: { text: 'Hola' } })).status, 404, '/api/speak not 404 without TTS');

      // Mutated invalid payloads return 400.
      const badPayloads = [
        ['/api/turn', { learner: { speaks: 'es', learns: 'es', level: 'A1' }, scenarioId: 'cafe', history: [], message: '' }],
        ['/api/turn', { learner, history: [], message: '' }],
        ['/api/turn', { learner: { speaks: 'xx', learns: 'es', level: 'A1' }, scenarioId: 'cafe' }],
        ['/api/scenario', { learner, situation: 'short' }],
        ['/api/ask', { learner, question: '' }],
        ['/api/say', { learner, text: '   ' }],
        ['/api/recap', { learner, scenarioId: 'cafe', turns: [] }],
        ['/api/speak', { text: '' }],
      ];
      for (const [pathname, body] of badPayloads) {
        const res = await app.call('POST', pathname, { token, body });
        equal(res.status, 400, `${pathname} accepted invalid body`);
        check(typeof res.json?.error === 'string', `${pathname} 400 missing error string`);
      }

      note(`unauth gate + 8 random demo conversations (${totalTurns} turns), recaps + 503/404/400 guards verified`);
    } finally {
      await app.close();
    }
  },
};
