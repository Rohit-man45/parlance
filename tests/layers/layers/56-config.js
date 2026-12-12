import { readConfig } from '../../../server/config.js';

const SAFE_TOKEN = /^('none'|'self'|https?:\/\/[\w.*:-]+)$/;

/**
 * Environment parsing in server/config.js across hundreds of random and hostile env objects:
 * never throws, port is a positive number, live matches key presence, trustProxy parses numbers
 * and 'true' only, accounts is false only for 'off', https true only for 'on', and
 * frameAncestors never allows arbitrary directives, quotes or newlines through.
 */
export default {
  id: 56,
  kind: 'logic',
  name: 'readConfig handles arbitrary environment values safely and sanitizes FRAME_ANCESTORS',
  async run({ rng, check, equal, note }) {
    for (let i = 0; i < 250; i += 1) {
      const env = {
        PORT: rng.pick([undefined, '', '3000', '8080', 'not-a-port', '0']),
        RATE_LIMIT_PER_MIN: rng.pick([undefined, '', '60', '120', 'bad']),
        ACCOUNTS: rng.pick([undefined, '', 'on', 'off', 'OFF', 'false', '0']),
        DATA_DIR: rng.pick([undefined, '', '/var/lib/parlance', 'data']),
        TRUST_PROXY: rng.pick([undefined, '', '0', '1', '2', 'true', 'false', 'loopback', '-1']),
        HTTPS: rng.pick([undefined, '', 'on', 'ON', 'true', '1', 'off']),
        FRAME_ANCESTORS: rng.pick([
          undefined,
          '',
          'none',
          "'self'",
          'self https://example.com:8443',
          "none; script-src 'unsafe-inline'",
          'javascript:alert(1) data:text/html ftp://evil.org',
          `https://good.org ${rng.text(20, 0.4)}`,
        ]),
        OPENAI_API_KEY: rng.bool(0.25) ? `sk-${rng.word()}` : '',
        GEMINI_API_KEY: rng.bool(0.25) ? `AIza-${rng.word()}` : '',
        LLM_API_KEY: rng.bool(0.25) ? `key-${rng.word()}` : '',
        LLM_BASE_URL: rng.bool(0.3) ? 'https://api.example.com/v1///' : undefined,
      };
      const cfg = readConfig(env);
      check(typeof cfg.port === 'number' && cfg.port > 0, 'invalid port');
      equal(cfg.live, Boolean(env.LLM_API_KEY || env.OPENAI_API_KEY || env.GEMINI_API_KEY), 'live flag mismatch');
      equal(cfg.accounts, env.ACCOUNTS !== 'off', 'accounts flag mismatch');
      equal(cfg.https, env.HTTPS === 'on', 'https flag mismatch');
      if (/^\d+$/.test(env.TRUST_PROXY ?? '')) equal(cfg.trustProxy, Number(env.TRUST_PROXY), 'numeric TRUST_PROXY mismatch');
      else equal(cfg.trustProxy, env.TRUST_PROXY === 'true', 'boolean TRUST_PROXY mismatch');
      check(!cfg.llm.baseUrl.endsWith('/'), 'baseUrl kept trailing slash');
      check(!cfg.frameAncestors.includes(';') && !cfg.frameAncestors.includes('\n'), `frameAncestors kept delimiter: ${cfg.frameAncestors}`);
      if (cfg.frameAncestors) {
        for (const tok of cfg.frameAncestors.split(' ')) {
          check(SAFE_TOKEN.test(tok), `unsafe frameAncestors token: ${tok}`);
        }
      }
    }
    note('250 random and hostile environment configurations checked');
  },
};
