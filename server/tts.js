/**
 * Optional neural voices.
 *
 * When TTS_MODEL is set, phrases are spoken by a text-to-speech model through
 * the OpenAI-compatible /audio/speech endpoint. Otherwise this returns null and
 * the browser's built-in voices are used (see src/lib/speech.js).
 *
 * Clips are cached in memory: lesson phrases repeat constantly, and a cached
 * clip plays instantly and costs nothing. Slow playback is done by the browser,
 * so one clip per phrase is enough.
 */
import { HttpError } from './errors.js';

const CACHE_LIMIT = 300;

export function createSpeaker({ apiKey, baseUrl, model, voice }, fetchImpl = fetch) {
  if (!model || !apiKey) return null;
  const cache = new Map();

  return async function speak(text) {
    const cached = cache.get(text);
    if (cached) return cached;

    let res;
    try {
      res = await fetchImpl(`${baseUrl}/audio/speech`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, voice, input: text, response_format: 'mp3' }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      throw new HttpError(504, 'The voice service did not answer.', String(err.cause?.code ?? err.message));
    }
    if (!res.ok) throw new HttpError(502, 'The voice service answered with an error.', (await res.text()).slice(0, 300));

    const audio = Buffer.from(await res.arrayBuffer());
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value); // drop the oldest clip
    cache.set(text, audio);
    return audio;
  };
}
