import { existsSync, readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { ROOT } from '../harness.js';
import { startApp } from '../server-kit.js';

const rawGet = (baseUrl, method, rawPath, headers = {}) =>
  new Promise((resolve, reject) => {
    const { hostname, port } = new URL(baseUrl);
    const req = http.request({ hostname, port, method, path: rawPath, headers, timeout: 3000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });

/**
 * Static file server (server/static.js) on the real built dist/: traversal attacks never escape
 * dist/, extensionless paths return index.html (no-cache), unknown files with extensions 404,
 * and every built asset matches disk byte-for-byte with Brotli/gzip compression, Vary, HEAD,
 * and immutable caching on /assets/*.
 */
export default {
  id: 17,
  kind: 'server',
  name: 'static file serving blocks path traversal, serves exact compressed assets, and enforces cache headers',
  async run({ rng, check, equal, note }) {
    const dist = path.join(ROOT, 'dist');
    if (!existsSync(path.join(dist, 'index.html'))) throw new Error('run npm run build first');
    const pkgText = readFileSync(path.join(ROOT, 'package.json'), 'utf8');
    const serverText = readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8');

    const app = await startApp();
    try {
      // 1) Traversal attempts must never return files outside dist/.
      const attacks = [
        '/../package.json',
        '/../../package.json',
        '/%2e%2e/package.json',
        '/%252e%252e/package.json',
        '/..%2fserver/index.js',
        '/assets/../../server/index.js',
        '/..\\package.json',
        '/index.html%00.png',
        '/assets/%2e%2e/%2e%2e/package.json',
      ];
      for (const target of attacks) {
        const res = await rawGet(app.url, 'GET', target);
        const body = res.buf.toString('utf8');
        check(res.status < 500, `traversal ${target} returned ${res.status}`);
        check(!body.includes(pkgText.slice(0, 60)), `traversal ${target} leaked package.json`);
        check(!body.includes(serverText.slice(0, 60)), `traversal ${target} leaked server/index.js`);
      }

      // 2) Extensionless paths -> SPA index.html (no-cache); unknown file with extension -> 404.
      const indexDisk = readFileSync(path.join(dist, 'index.html'));
      for (const pagePath of ['/', '/login', '/account', `/${rng.word()}/${rng.word()}`]) {
        const res = await rawGet(app.url, 'GET', pagePath, { 'accept-encoding': 'identity' });
        equal(res.status, 200, `SPA path ${pagePath} did not return 200`);
        equal(res.headers['cache-control'], 'no-cache', `SPA path ${pagePath} missing no-cache`);
        check(res.buf.equals(indexDisk), `SPA path ${pagePath} body differs from dist/index.html`);
      }
      const missing = await rawGet(app.url, 'GET', `/assets/${rng.word()}-missing.js`);
      equal(missing.status, 404, 'unknown .js asset did not return 404');

      // 3) Every built file in dist/ matches disk byte-for-byte, compresses cleanly, and honors HEAD.
      const built = [];
      const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else built.push(full);
        }
      };
      walk(dist);
      check(built.length >= 3, 'dist/ has unexpectedly few files');

      const TEXT_EXT = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt']);
      for (const full of built) {
        const ext = path.extname(full).toLowerCase();
        const urlPath = `/${path.relative(dist, full).split(path.sep).join('/')}`;
        const disk = readFileSync(full);

        const raw = await rawGet(app.url, 'GET', urlPath, { 'accept-encoding': 'identity' });
        equal(raw.status, 200, `${urlPath} did not return 200`);
        check(raw.buf.equals(disk), `${urlPath} bytes differ from disk`);
        equal(raw.headers.vary, 'Accept-Encoding', `${urlPath} missing Vary: Accept-Encoding`);
        if (urlPath.startsWith('/assets/')) {
          equal(raw.headers['cache-control'], 'public, max-age=31536000, immutable', `${urlPath} missing immutable cache header`);
        }

        const head = await rawGet(app.url, 'HEAD', urlPath, { 'accept-encoding': 'identity' });
        equal(head.status, 200, `HEAD ${urlPath} failed`);
        equal(head.buf.length, 0, `HEAD ${urlPath} sent a body`);

        if (TEXT_EXT.has(ext) && disk.length > 1024) {
          const br = await rawGet(app.url, 'GET', urlPath, { 'accept-encoding': 'br' });
          equal(br.headers['content-encoding'], 'br', `${urlPath} did not serve br`);
          check(brotliDecompressSync(br.buf).equals(disk), `${urlPath} br did not decompress to disk`);

          const gz = await rawGet(app.url, 'GET', urlPath, { 'accept-encoding': 'gzip' });
          equal(gz.headers['content-encoding'], 'gzip', `${urlPath} did not serve gzip`);
          check(gunzipSync(gz.buf).equals(disk), `${urlPath} gzip did not decompress to disk`);
        }
      }
      note(`${attacks.length} traversal probes blocked; ${built.length} built assets verified (identity, HEAD, br, gzip)`);
    } finally {
      await app.close();
    }
  },
};
