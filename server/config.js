/**
 * All configuration comes from environment variables (see .env.example).
 *
 * With no API key the server runs in demo mode: the whole app still works,
 * and the tutor follows each situation's script instead of calling a model.
 * A learner can still bring a key of their own in the app (see providers.js).
 */
import { providerById } from './providers.js';

// Shortcuts: set one of these keys and the matching provider's endpoint and model are filled in (from providers.js).
const PRESETS = {
  OPENAI_API_KEY: 'openai',
  GEMINI_API_KEY: 'gemini',
};

const trimSlash = (url) => url.replace(/\/+$/, '');

/**
 * FRAME_ANCESTORS as it goes into the Content-Security-Policy header. "none" and "self" get the quotes
 * the header wants; anything that is not one of them or a plain origin is left out, so the value
 * cannot carry anything else into the header.
 */
const frameAncestors = (value) =>
  String(value ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => (/^'?(none|self)'?$/.test(token) ? `'${token.replace(/'/g, '')}'` : token))
    .filter((token) => /^('none'|'self'|https?:\/\/[\w.*:-]+)$/.test(token))
    .join(' ');

export function readConfig(env = process.env) {
  // LLM_API_KEY + LLM_BASE_URL work with any OpenAI-compatible server (Groq, OpenRouter, Ollama, LM Studio...).
  const shortcut = env.LLM_API_KEY ? null : Object.keys(PRESETS).find((name) => env[name]);
  const preset = providerById(PRESETS[shortcut] ?? PRESETS.OPENAI_API_KEY);
  const apiKey = env.LLM_API_KEY || (shortcut ? env[shortcut] : '');
  const baseUrl = trimSlash(env.LLM_BASE_URL || preset.baseUrl);

  return {
    port: Number(env.PORT) || 3000,
    live: Boolean(apiKey),
    rateLimitPerMinute: Number(env.RATE_LIMIT_PER_MIN) || 60,
    // Accounts are files in DATA_DIR/accounts. ACCOUNTS=off runs the server with no sign-in at all.
    accounts: env.ACCOUNTS !== 'off',
    dataDir: env.DATA_DIR || 'data',
    // Behind a reverse proxy the visitor's address is in a header the proxy adds. TRUST_PROXY says how many
    // proxies stand in front (1 for one). Without it every visitor looks like the proxy, and the limits
    // that count per address count everyone together.
    trustProxy: /^\d+$/.test(env.TRUST_PROXY ?? '') ? Number(env.TRUST_PROXY) : env.TRUST_PROXY === 'true',
    // Who may show the app inside a frame: none, self, or a list of origins (https://example.com). Unset: anyone.
    frameAncestors: frameAncestors(env.FRAME_ANCESTORS),
    // HTTPS=on tells browsers to come back over HTTPS only. Set it once the site is really served that way.
    https: env.HTTPS === 'on',
    llm: {
      apiKey,
      baseUrl,
      model: env.LLM_MODEL || preset.defaultModel,
      timeoutMs: Number(env.LLM_TIMEOUT_MS) || 30_000,
    },
    // Optional neural voices. Without TTS_MODEL the browser's own voices are used.
    tts: {
      apiKey: env.TTS_API_KEY || apiKey,
      baseUrl: trimSlash(env.TTS_BASE_URL || baseUrl),
      model: env.TTS_MODEL || '',
      voice: env.TTS_VOICE || 'alloy',
    },
  };
}
