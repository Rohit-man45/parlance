import { newAccount, startApp } from '../server-kit.js';

/**
 * The general tutor rate limiter (RATE_LIMIT_PER_MIN): lets through exactly N non-GET non-account
 * requests per IP, refuses the rest with 429 + Retry-After: 60 JSON, ignores GETs and account
 * routes, respects X-Forwarded-For only when TRUST_PROXY is enabled.
 */
export default {
  id: 20,
  kind: 'server',
  name: 'general tutor rate limiter caps POSTs per IP, spares GET and account routes, and honors TRUST_PROXY',
  async run({ rng, check, equal, note }) {
    const budget = rng.int(4, 7);
    const body = { learner: { speaks: 'en', learns: 'es', level: 'A1' }, scenarioId: 'cafe', history: [], message: '' };

    // 1) Without TRUST_PROXY: X-Forwarded-For is ignored; all requests share one budget.
    const noProxy = await startApp({ env: { RATE_LIMIT_PER_MIN: String(budget) } });
    try {
      // GETs never consume budget.
      for (let i = 0; i < budget + 3; i += 1) {
        equal((await noProxy.call('GET', '/api/health')).status, 200, 'GET /api/health was rate-limited');
      }
      // Account routes are exempt from the general limiter.
      const acct = await newAccount(noProxy, rng);
      for (let i = 0; i < budget + 2; i += 1) {
        equal((await noProxy.call('PATCH', '/api/me', { token: acct.token, body: { name: `N${i}` } })).status, 200, 'account route was hit by general limiter');
      }
      // Exactly `budget` tutor POSTs succeed even with changing X-Forwarded-For; next returns 429.
      for (let i = 0; i < budget; i += 1) {
        const res = await noProxy.call('POST', '/api/turn', { token: acct.token, headers: { 'x-forwarded-for': `203.0.113.${i + 1}` }, body });
        equal(res.status, 200, `POST ${i + 1} within budget failed`);
      }
      const over = await noProxy.call('POST', '/api/turn', { token: acct.token, headers: { 'x-forwarded-for': '203.0.113.99' }, body });
      equal(over.status, 429, 'POST over budget was not refused 429');
      equal(over.headers.get('retry-after'), '60', '429 missing Retry-After: 60');
      check(typeof over.json?.error === 'string', '429 missing JSON error');
      // Account routes still work even after general budget is exhausted.
      equal((await noProxy.call('PATCH', '/api/me', { token: acct.token, body: { name: 'After' } })).status, 200, 'account route blocked after tutor budget exhausted');
    } finally {
      await noProxy.close();
    }

    // 2) With TRUST_PROXY=1: distinct X-Forwarded-For addresses get independent budgets.
    const withProxy = await startApp({ env: { RATE_LIMIT_PER_MIN: String(budget), TRUST_PROXY: '1' } });
    try {
      const acct2 = await newAccount(withProxy, rng);
      for (let i = 0; i < budget; i += 1) {
        equal((await withProxy.call('POST', '/api/turn', { token: acct2.token, headers: { 'x-forwarded-for': '198.51.100.1' }, body })).status, 200, 'IP A under budget failed');
      }
      equal((await withProxy.call('POST', '/api/turn', { token: acct2.token, headers: { 'x-forwarded-for': '198.51.100.1' }, body })).status, 429, 'IP A over budget was not 429');
      // IP B still gets its full budget.
      for (let i = 0; i < budget; i += 1) {
        equal((await withProxy.call('POST', '/api/turn', { token: acct2.token, headers: { 'x-forwarded-for': '198.51.100.2' }, body })).status, 200, 'IP B budget polluted by IP A');
      }
      equal((await withProxy.call('POST', '/api/turn', { token: acct2.token, headers: { 'x-forwarded-for': '198.51.100.2' }, body })).status, 429, 'IP B over budget was not 429');
    } finally {
      await withProxy.close();
    }
    note(`RATE_LIMIT_PER_MIN=${budget} verified with and without TRUST_PROXY`);
  },
};
