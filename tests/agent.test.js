import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { selectMemory, runCoach } from '../server/agent.js';
import { readConfig } from '../server/config.js';
import { createApp } from '../server/index.js';
import { createClient } from '../server/llm.js';
import { resetTrace } from '../server/trace.js';
import { createTutor } from '../server/tutor.js';

const LEARNER = { speaks: 'en', learns: 'es', level: 'A1' };

test('selectMemory ranks saved phrases by token overlap and lapses', () => {
  const cards = [
    { text: 'Buenos días', meaning: 'Good morning', roman: '', lapses: 0 },
    { text: 'La cuenta, por favor', meaning: 'The bill, please', roman: '', lapses: 2 },
    { text: 'Por supuesto', meaning: 'Of course', roman: '', lapses: 0 },
  ];
  const picked = selectMemory({ cards, query: 'When do I use por favor for the bill?', limit: 2 });
  assert.equal(picked.length, 2);
  assert.equal(picked[0].text, 'La cuenta, por favor');
});

test('runAgent executes tool calls across steps and returns final answer', async () => {
  const requests = [];
  const fetchMock = async (_url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    if (requests.length === 1) {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'call_1',
                    type: 'function',
                    function: { name: 'search_course_notes', arguments: '{"query":"por vs para"}' },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 40, completion_tokens: 15 },
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { role: 'assistant', content: 'Use por for reasons or exchanges.' } }],
        usage: { prompt_tokens: 70, completion_tokens: 12 },
      }),
      { status: 200 },
    );
  };

  const client = createClient({ apiKey: 'test-key', baseUrl: 'https://example.invalid/v1', model: 'test-model' }, fetchMock);
  const out = await client.runAgent({
    system: 'You are a coach.',
    messages: [{ role: 'user', content: 'Explain por' }],
    tools: [{ type: 'function', function: { name: 'search_course_notes', parameters: { type: 'object', properties: {} } } }],
    executeTool: async (name, args) => ({ name, args, notes: [{ id: 'es-por', title: 'por' }] }),
  });

  assert.equal(requests.length, 2);
  assert.equal(out.steps.length, 1);
  assert.equal(out.steps[0].name, 'search_course_notes');
  assert.equal(out.text, 'Use por for reasons or exchanges.');
  assert.equal(out.tokens.input, 110);
  assert.equal(out.tokens.output, 27);
});

test('runCoach invokes search_course_notes, save_phrase, and recommend_situation tools', async () => {
  const fakeClient = {
    model: 'fake-coach',
    async runAgent({ executeTool }) {
      await executeTool('search_course_notes', { query: 'por' });
      await executeTool('save_phrase', { text: 'Gracias por todo', meaning: 'Thanks for everything', roman: '' });
      await executeTool('recommend_situation', { level: 'A1' });
      return {
        text: 'Saved that phrase and picked your next practice.',
        steps: [],
        ms: 42,
        tokens: { input: 90, output: 25 },
      };
    },
  };

  const retrieve = ({ question }) => [{ id: 'es-por-para', title: 'por · para', text: `Note for ${question}` }];
  const res = await runCoach({
    client: fakeClient,
    learner: LEARNER,
    message: 'How do I say thanks for everything?',
    memory: { cards: [{ text: 'Gracias', meaning: 'Thank you', roman: '', lapses: 1 }], done: [] },
    retrieve,
  });

  assert.equal(res.answer, 'Saved that phrase and picked your next practice.');
  assert.equal(res.sources.length, 1);
  assert.equal(res.sources[0].id, 'es-por-para');
  assert.equal(res.actions.length, 2);
  assert.equal(res.actions[0].type, 'save_phrase');
  assert.equal(res.actions[1].type, 'recommend_situation');
  assert.deepEqual(
    res.toolCalls.map((c) => c.name),
    ['search_course_notes', 'save_phrase', 'recommend_situation'],
  );
});

test('POST /api/coach records trace with tools and RAG notes, and refuses demo mode', async () => {
  resetTrace();
  const demoTutor = createTutor({ live: false });
  await assert.rejects(() => demoTutor.coach({ learner: LEARNER, message: 'Help me' }), { status: 503 });

  const liveClient = {
    model: 'coach-test',
    async runAgent({ executeTool }) {
      await executeTool('search_course_notes', { query: 'greetings' });
      await executeTool('save_phrase', { text: 'Mucho gusto', meaning: 'Nice to meet you', roman: '' });
      return { text: 'Try saying Mucho gusto.', steps: [], ms: 35, tokens: { input: 60, output: 18 } };
    },
  };

  const config = readConfig({ ACCOUNTS: 'off' });
  const app = createApp(config, {
    accounts: null,
    tutor: createTutor(config, liveClient, { retrieve: () => [{ id: 'es-greet', title: 'Greetings', text: 'Use Mucho gusto.' }] }),
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const res = await fetch(`${base}/api/coach`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ learner: LEARNER, message: 'How do I greet someone?' }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.answer, 'Try saying Mucho gusto.');
    assert.equal(body.actions[0].type, 'save_phrase');
    assert.deepEqual(body.trace.tools, ['search_course_notes', 'save_phrase']);
    assert.deepEqual(body.trace.notes, ['es-greet']);

    const traceRes = await fetch(`${base}/api/trace`);
    const traceBody = await traceRes.json();
    assert.equal(traceBody.calls[0].task, 'coach');
    assert.deepEqual(traceBody.calls[0].tools, ['search_course_notes', 'save_phrase']);
  } finally {
    server.close();
  }
});
