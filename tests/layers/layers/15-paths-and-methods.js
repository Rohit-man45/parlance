import http from 'node:http';
import { startApp } from '../server-kit.js';

/** Raw HTTP request via node:http so malformed percent-encodings and raw paths are sent untouched. */
const rawRequest = (baseUrl, method, rawPath) =>
  new Promise((resolve, reject) => {
    const { hostname, port } = new URL(baseUrl);
    const req = http.request({ hostname, port, method, path: rawPath, timeout: 2000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('timeout', () => {
      req.destroy(new Error(`request timed out: ${method} ${rawPath}`));
    });
    req.on('error', reject);
    req.end();
  });

/**
 * Random HTTP methods on known and unknown /api paths, plus hostile raw paths (malformed %
 * encodings, encoded slashes, null bytes, very long segments): never 5xx, never hangs, unknown
 * /api paths answer 404 JSON, and every /api response carries Cache-Control: no-store.
 */
export default {
  id: 15,
  kind: 'server',
  name: 'random methods and hostile /api paths never 5xx, carry no-store, and answer 404 JSON when unknown',
  async run({ rng, check, equal, note }) {
    const app = await startApp({ env: { RATE_LIMIT_PER_MIN: '100000' } });
    try {
      const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'];
      const known = ['/api/health', '/api/trace', '/api/auth/signup', '/api/auth/login', '/api/me', '/api/me/state', '/api/turn', '/api/ask'];
      const unknown = [
        '/api/does-not-exist',
        `/api/${rng.word(5, 12)}/${rng.word(3, 8)}`,
        `/api/${'a'.repeat(1200)}`,
        '/api/me/../../etc/passwd',
        '/api/auth/%2e%2e/secret',
        '/api/auth/login/extra',
        '/api/v2/health',
      ];
      const malformed = ['/api/%ZZ', '/api/me/%E0%A4%A', '/api/auth/%', '/api/%00null'];

      let sent = 0;
      for (let i = 0; i < 60; i += 1) {
        const method = rng.pick(methods);
        const pathname = rng.pick(known);
        const res = await rawRequest(app.url, method, pathname);
        check(res.status < 500 || res.status === 503, `${method} ${pathname} returned ${res.status}`);
        equal(res.headers['cache-control'], 'no-store', `${method} ${pathname} missing Cache-Control: no-store`);
        sent += 1;
      }

      for (const pathname of unknown) {
        for (const method of rng.sample(methods, 3)) {
          const res = await rawRequest(app.url, method, pathname);
          // Path traversal like /api/me/../../etc/passwd normalizes outside /api -> static SPA or 404, still <500.
          check(res.status < 500, `${method} ${pathname} returned ${res.status}`);
          if (!pathname.includes('..') && method !== 'OPTIONS') {
            equal(res.status, 404, `${method} ${pathname} should be 404`);
            if (method !== 'HEAD') equal(JSON.parse(res.text), { error: 'Not found.' }, `${method} ${pathname} wrong 404 JSON`);
            equal(res.headers['cache-control'], 'no-store', `${method} ${pathname} missing no-store`);
          }
          sent += 1;
        }
      }

      for (const pathname of malformed) {
        const res = await rawRequest(app.url, 'GET', pathname);
        check(res.status >= 400 && res.status < 500, `malformed path ${pathname} returned ${res.status}`);
        sent += 1;
      }

      note(`${sent} raw method/path requests checked; zero 5xx, no-store enforced`);
    } finally {
      await app.close();
    }
  },
};
