import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../server/config.js';
import { createApp } from '../server/index.js';
import { resetTrace } from '../server/trace.js';
import { createSpeaker } from '../server/tts.js';
import { alternate, createTutor, tidyTurn } from '../server/tutor.js';

async function withServer(app, fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('tidyTurn derives correctness deterministically from text equality', () => {
  const same = tidyTurn(
    { feedback: { corrected: 'Un café con leche, por favor.', note: 'Ignored note' }, reply: '¿Algo más?', romanization: '', translation: 'Anything else?', hint: null, done: false },
    'un cafe con leche por favor',
  );
  assert.equal(same.feedback.ok, true);
  assert.equal(same.feedback.note, '');

  const diff = tidyTurn(
    { feedback: { corrected: 'Quiero un café', note: 'Use quiero for I want.' }, reply: 'Muy bien.', romanization: '', translation: 'Very well.', hint: null, done: false },
    'Quero un cafe',
  );
  assert.equal(diff.feedback.ok, false);
  assert.equal(diff.feedback.corrected, 'Quiero un café');
});

test('alternate merges consecutive lines by the same speaker', () => {
  const merged = alternate([
    { who: 'them', text: 'Hello.', roman: '', meaning: 'Hello.' },
    { who: 'them', text: 'Welcome!', roman: '', meaning: 'Welcome!' },
    { who: 'you', text: 'Thanks.', roman: '', meaning: 'Thanks.' },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].text, 'Hello. Welcome!');
});

test('HTTP routes work end-to-end in demo mode and reject invalid input', async () => {
  resetTrace();
  const app = createApp(readConfig({}));
  await withServer(app, async (base) => {
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.mode, 'demo');
    assert.equal(health.voice, 'browser');
    assert.equal(health.source, 'none');
    assert.deepEqual(
      health.providers.map((provider) => Object.keys(provider).join()),
      Array(4).fill('id,name,defaultModel,keyUrl'),
    );

    // Open scene
    const openRes = await fetch(`${base}/api/turn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ learner: { speaks: 'en', learns: 'es', level: 'A1' }, scenarioId: 'cafe', history: [], message: '' }),
    });
    assert.equal(openRes.status, 200);
    const open = await openRes.json();
    assert.equal(open.feedback, null);
    assert.match(open.reply.text, /Hola/);

    // Invalid learner (same native & target) -> 400
    const bad = await fetch(`${base}/api/turn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ learner: { speaks: 'es', learns: 'es', level: 'A1' }, scenarioId: 'cafe', history: [], message: 'hola' }),
    });
    assert.equal(bad.status, 400);

    // Custom scenario in demo mode -> 503 with clear explanation
    const custom = await fetch(`${base}/api/scenario`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ learner: { speaks: 'en', learns: 'es', level: 'A1' }, situation: 'Returning a faulty charger at a shop' }),
    });
    assert.equal(custom.status, 503);

    // Speak without TTS_MODEL -> 404
    const spk = await fetch(`${base}/api/speak`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Hola' }),
    });
    assert.equal(spk.status, 404);

    // Trace records the turn call
    const trace = await (await fetch(`${base}/api/trace`)).json();
    assert.equal(trace.totals.calls, 1);
    assert.equal(trace.calls[0].task, 'turn');
    assert.equal(trace.calls[0].source, 'demo');
  });
});

test('live tutor + TTS caching work with mocked model and audio endpoints', async () => {
  resetTrace();
  let ttsCalls = 0;
  const fakeClient = {
    model: 'mock-live',
    async generateJSON() {
      return {
        data: {
          feedback: { corrected: 'Tengo 25 años.', note: 'Spanish uses tener for age.' },
          reply: '¡Qué bien! ¿De dónde eres?',
          romanization: '',
          translation: 'Nice! Where are you from?',
          hint: { text: 'Soy de Londres.', romanization: '', translation: 'I am from London.' },
          done: false,
        },
        raw: '{}',
        repairs: 0,
        ms: 42,
        tokens: { input: 120, output: 45 },
      };
    },
  };
  const speak = createSpeaker(
    { apiKey: 'k', baseUrl: 'https://example.invalid/v1', model: 'tts-1', voice: 'alloy' },
    async () => {
      ttsCalls += 1;
      return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
    },
  );
  const config = readConfig({ OPENAI_API_KEY: 'k', TTS_MODEL: 'tts-1' });
  const app = createApp(config, { tutor: createTutor(config, fakeClient), speak });

  await withServer(app, async (base) => {
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.deepEqual([health.mode, health.model, health.voice, health.source], ['live', 'mock-live', 'neural', 'server']);

    const turn = await (
      await fetch(`${base}/api/turn`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ learner: { speaks: 'en', learns: 'es', level: 'A1' }, scenarioId: 'friends', history: [], message: 'Soy 25 años' }),
      })
    ).json();
    assert.equal(turn.feedback.ok, false);
    assert.equal(turn.feedback.corrected, 'Tengo 25 años.');
    assert.deepEqual([turn.trace.task, turn.trace.source, turn.trace.ms], ['turn', 'server', 42]);

    // Repeat audio call should hit the in-memory cache
    const a1 = await fetch(`${base}/api/speak`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Hola' }) });
    const a2 = await fetch(`${base}/api/speak`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Hola' }) });
    assert.equal(a1.status, 200);
    assert.equal(a2.status, 200);
    assert.equal(ttsCalls, 1);
    assert.equal(a1.headers.get('cache-control'), 'private, max-age=86400', 'a clip is the same for everyone, so the browser may keep it');
  });
});
