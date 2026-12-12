import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { createClient, extractJSON, validate } from '../server/llm.js';

const Sample = z.object({ answer: z.string().min(1), count: z.number().int() });

const jsonResponse = (status, payload) =>
  new Response(typeof payload === 'string' ? payload : JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });

test('extractJSON handles plain JSON, markdown fences, and leading prose', () => {
  assert.deepEqual(extractJSON('{"answer":"ok","count":2}'), { answer: 'ok', count: 2 });
  assert.deepEqual(extractJSON('Here it is:\n```json\n{"answer":"ok","count":2}\n```'), { answer: 'ok', count: 2 });
  assert.throws(() => extractJSON('no braces here'));
});

test('validate returns actionable error messages when schema fails', () => {
  const bad = validate(Sample, '{"answer":"","count":"two"}');
  assert.equal(bad.ok, false);
  assert.match(bad.error, /answer/);
});

test('generateJSON repairs malformed model output once and counts the repair', async () => {
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    const content = calls === 1 ? 'not json at all' : '{"answer":"repaired","count":1}';
    return jsonResponse(200, {
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
  };
  const client = createClient({ apiKey: 'test', baseUrl: 'https://example.invalid/v1', model: 'test-model' }, fakeFetch);
  const out = await client.generateJSON(Sample, { system: 'sys', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(calls, 2);
  assert.equal(out.repairs, 1);
  assert.deepEqual(out.data, { answer: 'repaired', count: 1 });
  assert.deepEqual(out.tokens, { input: 20, output: 10 });
});

test('chat drops unsupported optional parameters on 400 and remembers it', async () => {
  const bodies = [];
  const fakeFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    if ('temperature' in body) return jsonResponse(400, '{"error":"temperature is not supported"}');
    return jsonResponse(200, { choices: [{ message: { content: 'ok' } }] });
  };
  const client = createClient({ apiKey: 'test', baseUrl: 'https://example.invalid/v1', model: 'm' }, fakeFetch);
  const first = await client.chat({ system: 's', messages: [{ role: 'user', content: 'a' }], temperature: 0.4 });
  assert.equal(first.text, 'ok');
  assert.equal(bodies.length, 2);
  assert.equal('temperature' in bodies[1], false);

  await client.chat({ system: 's', messages: [{ role: 'user', content: 'b' }], temperature: 0.4 });
  assert.equal(bodies.length, 3);
  assert.equal('temperature' in bodies[2], false);
});

test('chat can limit the reply, and drops the limit for a model that refuses it', async () => {
  const bodies = [];
  let refuse = false;
  const fakeFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    if (refuse && 'max_tokens' in body) return jsonResponse(400, { error: { message: "Unsupported parameter: 'max_tokens' is not supported with this model." } });
    return jsonResponse(200, { choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 9, completion_tokens: 1 } });
  };
  const request = { system: 's', messages: [{ role: 'user', content: 'ping' }] };

  const client = createClient({ apiKey: 'test', baseUrl: 'https://example.invalid/v1', model: 'm' }, fakeFetch);
  const reply = await client.chat({ ...request, maxTokens: 16 });
  assert.equal(bodies[0].max_tokens, 16);
  assert.deepEqual(reply.tokens, { input: 9, output: 1 });
  await client.chat(request);
  assert.equal('max_tokens' in bodies[1], false, 'no limit unless one is asked for');

  refuse = true;
  const picky = createClient({ apiKey: 'test', baseUrl: 'https://example.invalid/v1', model: 'm' }, fakeFetch);
  assert.equal((await picky.chat({ ...request, maxTokens: 16 })).text, 'ok');
  assert.equal((await picky.chat({ ...request, maxTokens: 16 })).text, 'ok');
  assert.deepEqual(
    bodies.slice(2).map((body) => 'max_tokens' in body),
    [true, false, false],
  );
});

test('a refused key is reported the same way whichever status the API uses for it', async () => {
  const replies = [
    [401, { error: { message: 'Invalid API Key', code: 'invalid_api_key' } }],
    [403, { error: { message: 'Permission denied' } }],
    [400, [{ error: { code: 400, message: 'Please pass a valid API key', status: 'INVALID_ARGUMENT' } }]], // Gemini
    [400, { error: { message: 'API key not valid. Please pass a valid API key.', details: [{ reason: 'API_KEY_INVALID' }] } }],
  ];
  for (const [status, payload] of replies) {
    const client = createClient({ apiKey: 'wrong-key', baseUrl: 'https://example.invalid/v1', model: 'm' }, async () => jsonResponse(status, payload));
    await assert.rejects(client.chat({ system: 's', messages: [{ role: 'user', content: 'a' }], temperature: 0.4, json: true }), (err) => {
      assert.equal(err.status, 502);
      assert.equal(err.message, 'The model API did not accept the API key.');
      assert.equal(err.code, 'bad_key');
      return true;
    });
  }

  // Any other 400 is still a rejected request, not a bad key.
  const other = createClient({ apiKey: 'k', baseUrl: 'https://example.invalid/v1', model: 'm' }, async () => jsonResponse(400, { error: { message: 'model is required' } }));
  await assert.rejects(other.chat({ system: 's', messages: [] }), (err) => err.status === 502 && err.code === 'rejected' && err.message === 'The model API rejected the request.');
});

test('every failure has a status, a message, a code, and a detail that does not contain the key', async () => {
  const key = 'sk-secret-0123456789';
  const client = (fakeFetch, timeoutMs = 30_000) => createClient({ apiKey: key, baseUrl: 'https://example.invalid/v1', model: 'm', timeoutMs }, fakeFetch);
  const request = { system: 's', messages: [{ role: 'user', content: 'a' }] };
  const failed = async (promise) => {
    try {
      await promise;
    } catch (err) {
      return err;
    }
    throw new Error('expected a failure');
  };

  const busy = await failed(client(async () => jsonResponse(429, `quota used up for ${key}`)).chat(request));
  assert.deepEqual([busy.status, busy.code, busy.detail], [429, 'busy', 'quota used up for [key]']);

  // The key is taken out before the detail is cut to length, so half a key cannot be left at the end.
  const long = await failed(client(async () => jsonResponse(500, `${'x'.repeat(290)}${key}${key}`)).chat(request));
  assert.deepEqual([long.status, long.code], [502, 'upstream']);
  assert.equal(long.detail, `${'x'.repeat(290)}[key][key]`.slice(0, 300));
  assert.ok(!long.detail.includes('sk-'));

  const rejected = await failed(client(async () => jsonResponse(400, `bad request from Bearer ${key}`)).chat(request));
  assert.deepEqual([rejected.status, rejected.code, rejected.detail], [502, 'rejected', 'bad request from Bearer [key]']);

  const slow = await failed(
    client(async () => {
      throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    }, 5_000).chat(request),
  );
  assert.deepEqual([slow.status, slow.code, slow.message], [504, 'timeout', 'The model did not answer within 5 seconds.']);

  const down = await failed(
    client(async () => {
      throw new TypeError(`"Bearer ${key}" is an invalid header value`);
    }).chat(request),
  );
  assert.deepEqual([down.status, down.code, down.detail], [504, 'unreachable', '"Bearer [key]" is an invalid header value']);

  const refused = await failed(
    client(async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    }).chat(request),
  );
  assert.equal(refused.detail, 'ECONNREFUSED');

  const garbled = await failed(client(async () => jsonResponse(200, { choices: [{ message: { content: 'not json' } }] })).generateJSON(Sample, request));
  assert.deepEqual([garbled.status, garbled.code], [502, 'bad_format']);

  const page = await failed(client(async () => new Response(`<html>bad gateway ${key}</html>`, { status: 200 })).chat(request));
  assert.deepEqual([page.status, page.code, page.message], [502, 'upstream', 'The model API sent an answer that could not be read.']);
  assert.ok(!page.detail.includes(key));
});

test('with a key a learner sent, only the status is kept for the log', async () => {
  const key = 'sk-learner-0123456789';
  const masked = 'sk-learn********6789'; // OpenAI repeats a key like this, which cannot be found by looking for the key itself
  const request = { system: 's', messages: [{ role: 'user', content: 'a' }] };
  const said = `Incorrect API key provided: ${masked} (${key}) for organisation org-learner-and-friends`;
  const replies = [
    [async () => jsonResponse(401, said), 'bad_key', '401'],
    [async () => jsonResponse(400, `Please pass a valid API key: ${said}`), 'bad_key', '400'],
    [async () => jsonResponse(400, said.replace('API key', 'request')), 'rejected', '400'],
    [async () => jsonResponse(429, said), 'busy', '429'],
    [async () => jsonResponse(500, said), 'upstream', '500'],
    [async () => new Response(`<html>${said}</html>`, { status: 200 }), 'upstream', '200'],
    [
      async () => {
        throw new TypeError(`"Bearer ${key}" is an invalid header value`);
      },
      'unreachable',
      'TypeError',
    ],
    [
      async () => {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
      },
      'unreachable',
      'ENOTFOUND',
    ],
    [
      async () => {
        throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
      },
      'timeout',
      'TimeoutError',
    ],
  ];
  for (const [fakeFetch, code, detail] of replies) {
    const client = createClient({ apiKey: key, baseUrl: 'https://example.invalid/v1', model: 'm', borrowedKey: true }, fakeFetch);
    await assert.rejects(client.chat(request), (err) => {
      assert.equal(err.code, code);
      assert.equal(err.detail, detail);
      assert.ok(!err.message.includes('sk-'));
      return true;
    });
  }
});
