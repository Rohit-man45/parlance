/**
 * A small client for any OpenAI-compatible chat API.
 *
 *   chat()          one request  -> { text, ms, tokens }
 *   generateJSON()  structured output: ask for JSON, parse it, check it against
 *                   a schema, and if it is wrong tell the model why and ask once more
 *
 * Models do not always return what was asked for. generateJSON() is the one
 * place that deals with that, so the rest of the server only ever sees data
 * that already passed validation.
 *
 * A failure is an HttpError with a message for the learner, a short code
 * (bad_key, busy, timeout, unreachable, rejected, upstream, bad_format) and a
 * detail for the server log. With the server's own key the detail is what the
 * API answered, with the key taken out. With a key a learner sent it is the
 * status alone.
 */
import { HttpError } from './errors.js';

/** Pulls the JSON object out of a model reply, with or without a ```json fence or surrounding prose. */
export function extractJSON(text) {
  const body = String(text ?? '').replace(/```(?:json)?/gi, '');
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON object found');
  return JSON.parse(body.slice(start, end + 1));
}

/** { ok: true, data } or { ok: false, error } where error is a sentence the model can act on. */
export function validate(schema, text) {
  let value;
  try {
    value = extractJSON(text);
  } catch (err) {
    return { ok: false, error: `not valid JSON (${err.message})` };
  }
  const parsed = schema.safeParse(value);
  if (parsed.success) return { ok: true, data: parsed.data };
  const error = parsed.error.issues
    .slice(0, 4)
    .map((issue) => `${issue.path.join('.') || 'the object'}: ${issue.message}`)
    .join('; ');
  return { ok: false, error };
}

/**
 * `borrowedKey` marks a key that a learner sent with the request (see
 * providers.js), as opposed to the server's own.
 */
export function createClient({ apiKey, baseUrl, model, timeoutMs = 30_000, borrowedKey = false }, fetchImpl = fetch) {
  // Optional settings this model turned out not to accept (remembered so they are only tried once).
  const unsupported = new Set();

  // What is kept for the server log when a call fails. With the server's own key that is what the API
  // answered, with the key taken out (some APIs repeat the key they were sent). With a learner's key it
  // is the status alone: an API may repeat part of a key or name the account behind it, and neither
  // belongs in this server's log.
  const withoutKey = (text) => (apiKey ? String(text).replaceAll(apiKey, '[key]') : String(text));
  const logged = (said, status) => (borrowedKey ? String(status) : withoutKey(said).slice(0, 300));
  const refusedKey = (detail) => new HttpError(502, 'The model API did not accept the API key.', detail, 'bad_key');

  async function post(body) {
    try {
      return await fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const slow = err.name === 'TimeoutError' || err.name === 'AbortError';
      throw new HttpError(
        504,
        slow ? `The model did not answer within ${Math.round(timeoutMs / 1000)} seconds.` : 'Could not reach the model API. Check LLM_BASE_URL and your connection.',
        logged(err.cause?.code ?? err.message, err.cause?.code ?? err.name),
        slow ? 'timeout' : 'unreachable',
      );
    }
  }

  async function chat({ system, messages, temperature, json = false, maxTokens, tools, toolChoice }) {
    const started = performance.now();
    const body = { model, messages: [{ role: 'system', content: system }, ...messages] };
    if (temperature != null && !unsupported.has('temperature')) body.temperature = temperature;
    if (json && !unsupported.has('response_format')) body.response_format = { type: 'json_object' };
    if (maxTokens != null && !unsupported.has('max_tokens')) body.max_tokens = maxTokens;
    if (tools?.length && !unsupported.has('tools')) {
      body.tools = tools;
      if (toolChoice) body.tool_choice = toolChoice;
    }

    let res = await post(body);
    if (res.status === 400) {
      // Some models reject an optional setting (a fixed temperature, JSON mode, a reply limit, tools). Drop the one the error names and retry once.
      const detail = await res.text();
      const rejected = ['temperature', 'response_format', 'max_tokens', 'tools'].find((name) => name in body && detail.includes(name));
      if (!rejected) {
        // Gemini answers a wrong key with 400 ("Please pass a valid API key") where other APIs send 401.
        if (/api[ _-]?key/i.test(detail)) throw refusedKey(logged(detail, 400));
        throw new HttpError(502, 'The model API rejected the request.', logged(detail, 400), 'rejected');
      }
      unsupported.add(rejected);
      delete body[rejected];
      if (rejected === 'tools') delete body.tool_choice;
      res = await post(body);
    }
    if (!res.ok) {
      const detail = logged(await res.text(), res.status);
      if (res.status === 401 || res.status === 403) throw refusedKey(detail);
      if (res.status === 429) throw new HttpError(429, 'The model API is busy or out of quota. Try again in a moment.', detail, 'busy');
      throw new HttpError(502, `The model API answered with an error (${res.status}).`, detail, 'upstream');
    }
    let data;
    try {
      data = await res.json();
    } catch (err) {
      // A page from a proxy or a gateway, for example, where the API's JSON should be.
      throw new HttpError(502, 'The model API sent an answer that could not be read.', logged(err.message, res.status), 'upstream');
    }
    const msg = data.choices?.[0]?.message;
    return {
      text: msg?.content ?? '',
      toolCalls: Array.isArray(msg?.tool_calls) ? msg.tool_calls : [],
      message: msg,
      ms: Math.round(performance.now() - started),
      tokens: { input: data.usage?.prompt_tokens ?? 0, output: data.usage?.completion_tokens ?? 0 },
    };
  }

  /**
   * Runs a bounded tool-calling agent loop (up to `maxSteps` model turns).
   * Returns { text, steps: [{ name, args, result }], ms, tokens }.
   */
  async function runAgent({ system, messages, tools = [], executeTool, temperature = 0.3, maxSteps = 3, maxTokens }) {
    let conv = [...messages];
    let ms = 0;
    const tokens = { input: 0, output: 0 };
    const steps = [];

    for (let step = 0; step < maxSteps; step++) {
      const allowTools = tools.length > 0 && step < maxSteps - 1;
      const reply = await chat({
        system,
        messages: conv,
        temperature,
        maxTokens,
        tools: allowTools ? tools : undefined,
        toolChoice: allowTools ? 'auto' : undefined,
      });
      ms += reply.ms;
      tokens.input += reply.tokens.input;
      tokens.output += reply.tokens.output;

      if (!allowTools || !reply.toolCalls?.length) {
        return { text: reply.text, steps, ms, tokens };
      }

      conv = [...conv, reply.message ?? { role: 'assistant', content: reply.text || null, tool_calls: reply.toolCalls }];
      for (const tc of reply.toolCalls) {
        const name = tc.function?.name || '';
        let args = {};
        try {
          args = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          args = {};
        }
        let result;
        try {
          result = await executeTool(name, args);
        } catch (err) {
          result = { error: err?.message || 'Tool execution failed.' };
        }
        steps.push({ name, args, result });
        conv.push({ role: 'tool', tool_call_id: tc.id || name, content: JSON.stringify(result) });
      }
    }

    return { text: '', steps, ms, tokens };
  }

  /**
   * Returns { data, raw, repairs, ms, tokens }. `repairs` is how many times the
   * model had to be asked again (0 = right first time).
   */
  async function generateJSON(schema, request, { retries = 1 } = {}) {
    let messages = request.messages;
    let ms = 0;
    const tokens = { input: 0, output: 0 };
    let problem = '';

    for (let attempt = 0; attempt <= retries; attempt++) {
      const reply = await chat({ ...request, messages, json: true });
      ms += reply.ms;
      tokens.input += reply.tokens.input;
      tokens.output += reply.tokens.output;

      const checked = validate(schema, reply.text);
      if (checked.ok) return { data: checked.data, raw: reply.text, repairs: attempt, ms, tokens };

      problem = checked.error;
      messages = [
        ...messages,
        { role: 'assistant', content: reply.text || '(empty)' },
        { role: 'user', content: `That reply was rejected: ${problem}. Answer again with ONLY a valid JSON object in the requested shape.` },
      ];
    }
    throw new HttpError(502, 'The model kept answering in the wrong format. Try again.', problem, 'bad_format');
  }

  return { model, chat, generateJSON, runAgent };
}
