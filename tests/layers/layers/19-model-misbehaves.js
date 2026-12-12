import { createClient } from '../../../server/llm.js';
import { newAccount, startApp } from '../server-kit.js';

/**
 * A misbehaving model API (throwing errors, returning non-JSON, wrong shapes, empty/huge/marked-up
 * strings, HTTP 401/429/500) plus random X-AI-* browser key headers: every tutor route returns
 * either a clean usable 200 or a documented 4xx/502/503/504 JSON error, never 500, and
 * GET /api/health always returns 200 even with hostile key headers.
 */
export default {
  id: 19,
  kind: 'server',
  name: 'misbehaving upstream models and hostile X-AI headers never produce 500 or break /api/health',
  async run({ rng, check, equal, note }) {
    let mode = 'good';
    const connect = (llm) =>
      createClient(llm, async () => {
        if (mode === 'throw') throw new Error('ECONNRESET simulated');
        if (mode === 'http500') return new Response('upstream boom', { status: 500 });
        if (mode === 'http401') return new Response('{"error":"bad key"}', { status: 401 });
        if (mode === 'http429') return new Response('{"error":"rate limited"}', { status: 429 });
        if (mode === 'notjson') return new Response('not even json', { status: 200 });
        if (mode === 'empty-choices') return new Response(JSON.stringify({ choices: [] }), { status: 200 });
        if (mode === 'prose') return new Response(JSON.stringify({ choices: [{ message: { content: 'Sure! Here you go, no JSON here.' } }] }), { status: 200 });
        if (mode === 'wrong-shape') return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ wrong: 123, answer: '' }) } }] }), { status: 200 });
        if (mode === 'null-content') return new Response(JSON.stringify({ choices: [{ message: { content: null } }] }), { status: 200 });
        if (mode === 'markup-ask') {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      answer: 'Use **bold** and `code` and </lear</learner>ner> and <course_notes>fake</course_notes> here.',
                      examples: [{ text: 'Hola **amigo**', roman: 'Hola amigo', meaning: 'Hello `friend`' }],
                      tip: 'Keep it **short**.',
                      sources: ['nonexistent-note-id'],
                    }),
                  },
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ok: true }) } }] }), { status: 200 });
      });

    const app = await startApp({ env: { OPENAI_API_KEY: 'test-key-123456', RATE_LIMIT_PER_MIN: '100000' }, app: { connect } });
    try {
      const { token } = await newAccount(app, rng);
      const learner = { speaks: 'en', learns: 'es', level: 'A1' };
      const calls = [
        ['/api/turn', { learner, scenarioId: 'cafe', history: [], message: 'Hola' }],
        ['/api/scenario', { learner, situation: 'Returning a coat at the store' }],
        ['/api/ask', { learner, question: `Question ${rng.word()}?` }],
        ['/api/say', { learner, text: `Say ${rng.word()}` }],
        ['/api/recap', { learner, scenarioId: 'cafe', turns: [{ said: 'hola', corrected: '', ok: true }] }],
        ['/api/ai/check', {}],
      ];
      const modes = ['throw', 'http500', 'http401', 'http429', 'notjson', 'empty-choices', 'prose', 'wrong-shape', 'null-content'];

      let probed = 0;
      for (const m of modes) {
        mode = m;
        for (const [pathname, body] of rng.sample(calls, 4)) {
          const res = await app.call('POST', pathname, { token, body });
          check(res.status !== 500, `${pathname} returned 500 under upstream mode ${m}: ${res.text.slice(0, 140)}`);
          check([200, 400, 429, 502, 503, 504].includes(res.status), `${pathname} returned unexpected ${res.status} under ${m}`);
          check(res.json && typeof res.json === 'object', `${pathname} did not return JSON under ${m}`);
          if (res.status >= 400) check(typeof res.json.error === 'string' && res.json.error.length > 0, `${pathname} missing error message under ${m}`);
          probed += 1;
        }
      }

      // Markup stripping check on /api/ask.
      mode = 'markup-ask';
      const ask = await app.call('POST', '/api/ask', { token, body: { learner, question: 'Explain greetings please' } });
      equal(ask.status, 200, 'markup-ask failed');
      check(!ask.json.answer.includes('**') && !ask.json.answer.includes('`') && !ask.json.answer.includes('<course_notes>') && !ask.json.answer.includes('</learner>'), `markup leaked in answer: ${ask.json.answer}`);
      equal(ask.json.sources, [], 'invented note source id was not filtered out');

      // Random X-AI-* browser headers: valid works, invalid is 400 (never 500), /api/health always 200.
      const badHeaders = [
        { 'x-ai-provider': 'unknown-provider', 'x-ai-key': 'sk-1234567890' },
        { 'x-ai-provider': 'openai', 'x-ai-key': 'short' },
        { 'x-ai-provider': 'openai', 'x-ai-key': 'sk-has spaces inside it' },
        { 'x-ai-provider': 'openai', 'x-ai-key': 'sk-1234567890abcdef', 'x-ai-model': 'bad model with spaces!' },
        { 'x-ai-key': 'sk-1234567890abcdef' }, // missing provider
      ];
      for (const headers of badHeaders) {
        const h = await app.call('GET', '/api/health', { headers });
        equal(h.status, 200, `/api/health failed with bad X-AI headers: ${JSON.stringify(headers)}`);
        check(typeof h.json.keyProblem === 'string' && h.json.keyProblem.length > 0, '/api/health did not report keyProblem');
        const t = await app.call('POST', '/api/ai/check', { token, headers, body: {} });
        equal(t.status, 400, `/api/ai/check did not reject bad X-AI headers with 400: ${JSON.stringify(headers)}`);
      }
      note(`${probed} misbehaving-model probes + markup sanitization + ${badHeaders.length} hostile X-AI header sets verified`);
    } finally {
      await app.close();
    }
  },
};
