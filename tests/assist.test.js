import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROVIDERS, readCredentials } from '../server/providers.js';
import { aiHeaders, cleanCredentials, clearAI, getAI, setAI } from '../src/lib/ai.js';
import { closeConnect, closeTutor, openConnect, openTutor } from '../src/lib/assist.js';

/**
 * The learner's own key in the browser (src/lib/ai.js), and the two windows that belong to the
 * tutor (src/lib/assist.js). The browser checks a key with the same rules as the server, so
 * that a value which cannot work is refused before it is saved or sent.
 */

const KEY = 'sk-test-0123456789abcdef';

test('what is typed is trimmed, and what cannot be a key is refused', () => {
  assert.deepEqual(cleanCredentials({ provider: ' gemini ', key: `  ${KEY}\n`, model: ' gemini-2.5-flash ' }), { provider: 'gemini', key: KEY, model: 'gemini-2.5-flash' });
  assert.deepEqual(cleanCredentials({ provider: 'openai', key: KEY }), { provider: 'openai', key: KEY, model: '' });
  assert.equal(cleanCredentials({ provider: '', key: KEY }), null, 'no provider');
  assert.equal(cleanCredentials({ provider: 'openai', key: 'short' }), null, 'too short to be a key');
  assert.equal(cleanCredentials({ provider: 'openai', key: 'two words 12345678' }), null, 'a space inside');
  assert.equal(cleanCredentials({ provider: 'openai', key: KEY, model: 'not a model' }), null, 'a model name with spaces');
  for (const nothing of [null, undefined, 'text', 42, []]) assert.equal(cleanCredentials(nothing), null);
  assert.equal(cleanCredentials({ provider: 'openai', key: 12345678901 }), null, 'a key must be text');
});

test('the browser accepts exactly the keys and models the server accepts', () => {
  const keys = ['short', KEY, 'has a space 12345678', 'ключ-12345678', 'x'.repeat(300), 'x'.repeat(301), 'tab\there-12345678', 'AIzaSy_dash-and.dots~ok!'];
  const models = ['', 'gpt-4o-mini', 'google/gemini-2.5-flash', 'bad model', 'ollama:latest', 'x'.repeat(80), 'x'.repeat(81), 'semi;colon'];
  for (const key of keys) {
    for (const model of models) {
      const headers = { 'x-ai-provider': 'openai', 'x-ai-key': key, 'x-ai-model': model };
      let server = true;
      try {
        readCredentials(headers);
      } catch {
        server = false;
      }
      const browser = cleanCredentials({ provider: 'openai', key, model }) !== null;
      assert.equal(browser, server, `key ${JSON.stringify(key.slice(0, 24))}, model ${JSON.stringify(model.slice(0, 24))}`);
    }
  }
});

test('a saved key travels as the three headers the server reads', () => {
  clearAI();
  assert.deepEqual(aiHeaders(), {}, 'nothing saved: no header at all, and the server answers with its own tutor');
  assert.equal(readCredentials(aiHeaders()), null);

  assert.equal(setAI({ provider: 'groq', key: KEY, model: '' }), true);
  assert.deepEqual(aiHeaders(), { 'x-ai-provider': 'groq', 'x-ai-key': KEY });
  const read = readCredentials(aiHeaders());
  assert.equal(read.provider.id, 'groq');
  assert.equal(read.apiKey, KEY);
  assert.equal(read.model, PROVIDERS.find((p) => p.id === 'groq').defaultModel, 'no model named: the provider’s default');

  assert.equal(setAI({ provider: 'gemini', key: KEY, model: 'gemini-2.5-pro' }), true);
  assert.equal(readCredentials(aiHeaders()).model, 'gemini-2.5-pro');

  // A key that is being tried is sent without being saved.
  const trying = { provider: 'openai', key: `${KEY}-other`, model: '' };
  assert.equal(aiHeaders(trying)['x-ai-key'], `${KEY}-other`);
  assert.equal(getAI().provider, 'gemini', 'trying a key does not replace the saved one');

  assert.equal(setAI({ provider: 'openai', key: 'bad key' }), false);
  assert.equal(getAI().provider, 'gemini', 'a key that cannot work is not saved over a working one');

  const before = getAI();
  assert.equal(getAI(), before, 'the same object until it changes, so React does not re-render for nothing');
  clearAI();
  assert.equal(getAI(), null);
  assert.deepEqual(aiHeaders(), {});
});

test('the tutor opens with what a page hands it, and anew each time', async () => {
  const { useAssist } = await import('../src/lib/assist.js');
  assert.equal(typeof useAssist, 'function');

  // The state is read here the way the components read it: through a subscription.
  const states = [];
  const React = await import('react');
  const { renderToString } = await import('react-dom/server');
  const Probe = () => {
    states.push({ connect: useAssist((s) => s.connect), tutor: useAssist((s) => s.tutor) });
    return null;
  };
  const read = () => {
    renderToString(React.createElement(Probe));
    return states[states.length - 1];
  };

  closeTutor();
  closeConnect();
  assert.deepEqual(read(), { connect: false, tutor: null });

  openTutor();
  const first = read().tutor;
  assert.deepEqual({ ...first, id: 0 }, { id: 0, about: null, situation: '', question: '', learns: '' });

  openTutor({ about: { text: 'Un café, por favor.', meaning: 'A coffee, please.' }, situation: 'Ordering at a café', question: 'Explain this phrase.', learns: 'es' });
  const second = read().tutor;
  assert.ok(second.id > first.id, 'a new id, so the sheet starts again instead of keeping the last conversation');
  assert.equal(second.about.text, 'Un café, por favor.');
  assert.equal(second.situation, 'Ordering at a café');
  assert.equal(second.question, 'Explain this phrase.');
  assert.equal(second.learns, 'es');

  openConnect();
  assert.equal(read().connect, true);
  assert.ok(read().tutor, 'connecting a model does not close the tutor behind it');
  closeConnect();
  closeTutor();
  assert.deepEqual(read(), { connect: false, tutor: null });
});
