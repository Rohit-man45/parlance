/**
 * Serves the built app (dist/) fast.
 *
 * The build is a handful of small files, so they are read into memory once and
 * the text ones are compressed once (Brotli and gzip) instead of on every
 * request. Files with a content hash in their name are cached by the browser
 * forever; index.html is always revalidated so a new build shows up at once.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const TEXT = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt']);

function load(dir) {
  const files = new Map();
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (!TYPES[ext]) continue;
      const raw = readFileSync(full);
      const compress = TEXT.has(ext) && raw.length > 1024;
      files.set(`/${path.relative(dir, full).split(path.sep).join('/')}`, {
        type: TYPES[ext],
        raw,
        br: compress ? brotliCompressSync(raw) : null,
        gzip: compress ? gzipSync(raw) : null,
      });
    }
  };
  walk(dir);
  return files;
}

export function serveStatic(dir) {
  const index = path.join(dir, 'index.html');
  let builtAt = 0;
  let files = new Map();

  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    // Pick up a new build without restarting the server.
    const stamp = statSync(index, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    if (stamp !== builtAt) {
      files = load(dir);
      builtAt = stamp;
    }

    // Any address without a file extension is a page of the app.
    const wanted = path.extname(req.path) ? req.path : '/index.html';
    const file = files.get(wanted);
    if (!file) return next();

    const accepts = String(req.headers['accept-encoding'] ?? '');
    const encoding = file.br && accepts.includes('br') ? 'br' : file.gzip && accepts.includes('gzip') ? 'gzip' : null;
    const body = encoding ? file[encoding] : file.raw;

    res.setHeader('Content-Type', file.type);
    res.setHeader('Content-Length', body.length);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Cache-Control', wanted.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : wanted === '/index.html' || wanted === '/sw.js' ? 'no-cache' : 'public, max-age=86400');
    if (encoding) res.setHeader('Content-Encoding', encoding);
    res.status(200).end(req.method === 'HEAD' ? undefined : body);
  };
}
