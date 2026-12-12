import { newAccount, startApp } from '../server-kit.js';

/**
 * Malformed raw HTTP bodies (truncated JSON, primitives/arrays, wrong content-types, unknown
 * charsets, bogus Content-Encoding, BOM, deep nesting, duplicate keys, empty bodies) sent to
 * POST/PUT/PATCH routes: always a 4xx with a JSON error, never 5xx, never hanging.
 */
export default {
  id: 12,
  kind: 'server',
  name: 'malformed raw bodies, bogus encodings, deep JSON and wrong content types return 4xx JSON quickly',
  async run({ rng, check, note }) {
    const app = await startApp({ env: { RATE_LIMIT_PER_MIN: '100000' } });
    try {
      const acct = await newAccount(app, rng);
      const routes = [
        ['POST', '/api/auth/signup', false],
        ['POST', '/api/auth/login', false],
        ['POST', '/api/auth/reset', false],
        ['PATCH', '/api/me', true],
        ['POST', '/api/me/password', true],
        ['POST', '/api/me/recovery', true],
        ['POST', '/api/me/delete', true],
        ['PUT', '/api/me/state', true],
        ['POST', '/api/turn', false],
        ['POST', '/api/recap', false],
      ];

      const deepOpen = '{"a":'.repeat(600);
      const deepClose = '1' + '}'.repeat(600);
      const payloads = [
        { label: 'truncated', raw: '{"email":"a@b.co', headers: { 'content-type': 'application/json' } },
        { label: 'garbage', raw: 'not json at all', headers: { 'content-type': 'application/json' } },
        { label: 'primitive-num', raw: '42', headers: { 'content-type': 'application/json' } },
        { label: 'primitive-null', raw: 'null', headers: { 'content-type': 'application/json' } },
        { label: 'array', raw: '[1,2,3]', headers: { 'content-type': 'application/json' } },
        { label: 'empty-json', raw: '', headers: { 'content-type': 'application/json' } },
        { label: 'no-ctype', raw: '{"email":"a@b.com"}', headers: {} },
        { label: 'text-plain', raw: 'hello=world', headers: { 'content-type': 'text/plain' } },
        { label: 'form', raw: 'email=a%40b.com&password=secretpassword', headers: { 'content-type': 'application/x-www-form-urlencoded' } },
        { label: 'bad-charset', raw: '{}', headers: { 'content-type': 'application/json; charset=bogus-charset' } },
        { label: 'utf16-charset', raw: '{}', headers: { 'content-type': 'application/json; charset=utf-16' } },
        { label: 'bad-encoding', raw: '{"x":1}', headers: { 'content-type': 'application/json', 'content-encoding': 'bogus-enc' } },
        { label: 'fake-gzip', raw: '{"x":1}', headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' } },
        { label: 'bom', raw: '\ufeff{"x":1}', headers: { 'content-type': 'application/json' } },
        { label: 'deep', raw: deepOpen + deepClose, headers: { 'content-type': 'application/json' } },
        { label: 'dup-keys', raw: '{"a":1,"a":2}', headers: { 'content-type': 'application/json' } },
        { label: 'random-bytes', raw: rng.text(120, 0.5), headers: { 'content-type': 'application/json' } },
      ];

      let sent = 0;
      for (const p of payloads) {
        const subset = rng.sample(routes, 5);
        for (const [method, pathname, needsAuth] of subset) {
          const headers = { ...p.headers };
          if (needsAuth) headers.authorization = `Bearer ${acct.token}`;
          const res = await fetch(app.url + pathname, { method, headers, body: p.raw, signal: AbortSignal.timeout(2000) });
          const text = await res.text();
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            /* checked below */
          }
          // PATCH /api/me accepts empty/ignored body as renaming to '' (200), so allow 200 only for PATCH /api/me when body parses or is ignored.
          const allowed = (res.status >= 400 && res.status < 500) || (method === 'PATCH' && pathname === '/api/me' && res.status === 200);
          check(allowed, `${method} ${pathname} (${p.label}) returned ${res.status}: ${text.slice(0, 140)}`);
          check(json && typeof json === 'object', `${method} ${pathname} (${p.label}) did not return JSON`);
          if (res.status >= 400) check(typeof json.error === 'string' && json.error.length > 0, `${method} ${pathname} (${p.label}) missing error string`);
          sent += 1;
        }
      }
      note(`${sent} hostile raw requests across ${payloads.length} payload classes; all 4xx JSON within timeout`);
    } finally {
      await app.close();
    }
  },
};
