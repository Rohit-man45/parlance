import { HttpError } from '../../../server/errors.js';
import { fingerprint, providerList, PROVIDERS, readCredentials } from '../../../server/providers.js';

/**
 * Browser-supplied AI key headers (server/providers.js): no key header -> null; valid provider +
 * key (+ optional model) -> parsed credentials; malformed headers always throw HttpError(400);
 * fingerprint never leaks the raw key and distinguishes any field change; providerList never
 * exposes internal base URLs.
 */
export default {
  id: 55,
  kind: 'logic',
  name: 'readCredentials validates X-AI headers strictly, fingerprints hide keys, and providerList hides baseUrls',
  async run({ rng, check, equal, note }) {
    const list = providerList();
    equal(list.length, PROVIDERS.length, 'providerList length mismatch');
    for (const item of list) {
      check(!('baseUrl' in item), 'providerList leaked baseUrl');
      check(Boolean(item.id && item.name && item.defaultModel && item.keyUrl), 'providerList item missing field');
    }

    // Missing headers -> null.
    equal(readCredentials({}), null, 'empty headers did not return null');

    const fps = new Set();
    for (let i = 0; i < 120; i += 1) {
      const provider = rng.pick(PROVIDERS);
      const key = `sk-${rng.string(rng.int(12, 40))}`;
      const model = rng.bool(0.5) ? '' : `${rng.word(3, 8)}-${rng.int(1, 9)}.${rng.int(0, 9)}`;
      const creds = readCredentials({ 'x-ai-provider': provider.id, 'x-ai-key': key, ...(model ? { 'x-ai-model': model } : {}) });
      equal(creds.provider.id, provider.id, 'provider mismatch');
      equal(creds.apiKey, key, 'key mismatch');
      equal(creds.model, model || provider.defaultModel, 'model fallback mismatch');

      const fp = fingerprint(creds);
      check(/^[0-9a-f]{64}$/.test(fp), 'fingerprint not 64 hex chars');
      check(!fp.includes(key), 'fingerprint leaked raw key');
      equal(fingerprint(creds), fp, 'fingerprint not deterministic');
      check(!fps.has(fp), 'fingerprint collision across distinct keys');
      fps.add(fp);
    }

    // Hostile header combinations always throw HttpError(400).
    const bad = [
      { 'x-ai-provider': 'openai' }, // missing key
      { 'x-ai-key': 'sk-1234567890abcdef' }, // missing provider
      { 'x-ai-provider': 'bogus', 'x-ai-key': 'sk-1234567890abcdef' },
      { 'x-ai-provider': 'openai', 'x-ai-key': 'short' },
      { 'x-ai-provider': 'openai', 'x-ai-key': 'sk-has spaces inside' },
      { 'x-ai-provider': 'openai', 'x-ai-key': 'sk-bad\nnewline123' },
      { 'x-ai-provider': 'openai', 'x-ai-key': 'sk-1234567890abcdef', 'x-ai-model': 'bad model!' },
      { 'x-ai-provider': 'openai', 'x-ai-key': 'x'.repeat(301) },
    ];
    for (const headers of bad) {
      let err = null;
      try {
        readCredentials(headers);
      } catch (e) {
        err = e;
      }
      check(err instanceof HttpError && err.status === 400, `bad headers did not throw HttpError(400): ${JSON.stringify(headers)}`);
    }
    note(`120 random credential sets + ${bad.length} hostile header checks passed`);
  },
};
