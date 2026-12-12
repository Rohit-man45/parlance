/**
 * The model APIs a learner can use with a key of their own.
 *
 * A server without a key runs in demo mode. So that the app is still useful
 * there, the browser may send a key with each request:
 *
 *   x-ai-provider   one of the ids below
 *   x-ai-key        the learner's key for that provider
 *   x-ai-model      optional; the provider's default model is used without it
 *
 * The browser names a provider and never sends an address. If it could send
 * one, anyone could make this server fetch any URL they like.
 *
 * The key is used for that request's model call and for nothing else: it is
 * not logged, not written to disk, not put in the trace and not sent back. It
 * stays in memory inside the client built for it, for as long as that client
 * is kept ready (see index.js).
 */
import { createHash } from 'node:crypto';
import { HttpError } from './errors.js';

export const PROVIDERS = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    keyUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    keyUrl: 'https://console.groq.com/keys',
  },
];

export const providerById = (id) => PROVIDERS.find((provider) => provider.id === id);

/** What the browser needs to offer the choice. The addresses stay on the server. */
export const providerList = () => PROVIDERS.map(({ id, name, defaultModel, keyUrl }) => ({ id, name, defaultModel, keyUrl }));

// 8 to 300 visible ASCII characters: no spaces, and nothing that cannot go into an Authorization header.
const KEY = /^[\x21-\x7e]{8,300}$/;
const MODEL = /^[\w.:/-]{1,80}$/;

/**
 * Reads the credentials a request carries: null when it has none, otherwise
 * { provider, model, apiKey }. Values that do not fit are refused. The messages
 * never repeat what was sent, because any of it could be the key.
 */
export function readCredentials(headers) {
  const sent = (name) => String(headers[name] ?? '').trim();
  const id = sent('x-ai-provider');
  const apiKey = sent('x-ai-key');
  const model = sent('x-ai-model');

  if (!id && !apiKey) return null; // a model on its own means nothing: the server's own tutor answers
  if (!id || !apiKey) throw new HttpError(400, 'Invalid request: x-ai-provider and x-ai-key must be sent together.');

  const provider = providerById(id);
  if (!provider) throw new HttpError(400, `Invalid request: x-ai-provider must be one of ${PROVIDERS.map((p) => p.id).join(', ')}.`);
  if (!KEY.test(apiKey)) throw new HttpError(400, 'Invalid request: x-ai-key must be 8 to 300 letters, digits or symbols, with no spaces.');
  if (model && !MODEL.test(model)) throw new HttpError(400, 'Invalid request: x-ai-model may only contain letters, digits and . : / - _ (80 at most).');

  return { provider, model: model || provider.defaultModel, apiKey };
}

/** A name for one set of credentials, so a tutor built for them can be found again without keeping the key as a label. */
export const fingerprint = ({ provider, model, apiKey }) => createHash('sha256').update(`${provider.id}|${model}|${apiKey}`).digest('hex');
