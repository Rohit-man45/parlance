import { startApp } from '../server-kit.js';

/** Parses a Content-Security-Policy header into Map<directive, tokens[]>. */
function parseCsp(header) {
  const map = new Map();
  for (const part of String(header ?? '').split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    map.set(tokens[0].toLowerCase(), tokens.slice(1));
  }
  return map;
}

const VALID_ANCESTOR = /^('none'|'self'|https?:\/\/[\w.*:-]+)$/;

/**
 * Security headers on every response (pages, API, 400, 401, 404, 413): nosniff, Referrer-Policy,
 * Permissions-Policy, strict CSP (script-src 'self', no unsafe-inline/unsafe-eval, no X-Powered-By),
 * HSTS only when HTTPS=on, and FRAME_ANCESTORS sanitized against directive injection.
 */
export default {
  id: 16,
  kind: 'server',
  name: 'every response sends strict security headers, HSTS follows HTTPS=on, and FRAME_ANCESTORS resists injection',
  async run({ rng, check, equal, note }) {
    const checkHeaders = (headers, { https, hasFrameAncestors }) => {
      equal(headers.get('x-powered-by'), null, 'X-Powered-By leaked');
      equal(headers.get('x-content-type-options'), 'nosniff', 'missing nosniff');
      equal(headers.get('referrer-policy'), 'same-origin', 'wrong Referrer-Policy');
      check(String(headers.get('permissions-policy') ?? '').includes('microphone=(self)'), 'missing Permissions-Policy');
      const hsts = headers.get('strict-transport-security');
      if (https) check(String(hsts).includes('max-age=31536000'), 'HSTS missing when HTTPS=on');
      else equal(hsts, null, 'HSTS sent when HTTPS is not on');

      const csp = parseCsp(headers.get('content-security-policy'));
      equal(csp.get('default-src'), ["'self'"], 'default-src mismatch');
      equal(csp.get('script-src'), ["'self'"], 'script-src must be strictly self');
      check(!csp.get('script-src').includes("'unsafe-inline'") && !csp.get('script-src').includes("'unsafe-eval'"), 'unsafe script-src');
      equal(csp.get('object-src'), ["'none'"], 'object-src must be none');
      equal(csp.get('base-uri'), ["'self'"], 'base-uri must be self');
      equal(csp.get('form-action'), ["'self'"], 'form-action must be self');
      check(csp.get('font-src')?.includes('data:'), 'font-src must allow data: for inlined fonts');
      if (hasFrameAncestors) {
        const fa = csp.get('frame-ancestors');
        check(Array.isArray(fa) && fa.length > 0, 'frame-ancestors missing');
        for (const tok of fa) check(VALID_ANCESTOR.test(tok), `invalid frame-ancestors token: ${tok}`);
      } else {
        equal(csp.has('frame-ancestors'), false, 'unexpected frame-ancestors directive');
      }
      // Exactly the documented directives, never injected extras.
      const allowed = new Set(['default-src', 'script-src', 'style-src', 'img-src', 'media-src', 'font-src', 'connect-src', 'object-src', 'base-uri', 'form-action', 'frame-ancestors']);
      for (const dir of csp.keys()) check(allowed.has(dir), `unexpected CSP directive injected: ${dir}`);
    };

    // 1) Default config across diverse response statuses (200 page, 200 API, 400, 401, 404, 413).
    const plain = await startApp();
    try {
      const probes = [
        await plain.call('GET', '/'),
        await plain.call('GET', '/api/health'),
        await plain.call('POST', '/api/auth/login', { body: { email: 'bad', password: 'x' } }),
        await plain.call('GET', '/api/me'),
        await plain.call('GET', '/api/no-such-route'),
        await plain.call('POST', '/api/auth/login', { raw: 'x'.repeat(40_000), headers: { 'content-type': 'application/json' } }),
      ];
      for (const p of probes) checkHeaders(p.headers, { https: false, hasFrameAncestors: false });
    } finally {
      await plain.close();
    }

    // 2) HTTPS=on + clean & hostile FRAME_ANCESTORS values.
    const hostile = [
      { raw: 'none', expect: ["'none'"] },
      { raw: 'self https://app.example.com', expect: ["'self'", 'https://app.example.com'] },
      { raw: "none; script-src 'unsafe-inline'", expect: null },
      { raw: "https://good.example.com javascript:alert(1) data:text/html\r\nX-Injected: 1", expect: ['https://good.example.com'] },
      { raw: `; default-src * 'unsafe-eval' ${rng.word()}`, expect: null },
    ];
    for (const h of hostile) {
      const app = await startApp({ env: { HTTPS: 'on', FRAME_ANCESTORS: h.raw } });
      try {
        const res = await app.call('GET', '/api/health');
        const csp = parseCsp(res.headers.get('content-security-policy'));
        checkHeaders(res.headers, { https: true, hasFrameAncestors: csp.has('frame-ancestors') });
        if (h.expect) equal(csp.get('frame-ancestors'), h.expect, `FRAME_ANCESTORS ${JSON.stringify(h.raw)} parsed wrongly`);
      } finally {
        await app.close();
      }
    }
    note(`verified headers across 6 status classes and ${hostile.length} HTTPS/FRAME_ANCESTORS configs`);
  },
};
