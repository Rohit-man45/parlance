import { createClock, newAccount, startApp } from '../server-kit.js';

/**
 * Guessing brakes on login, reset, and password confirmation routes: per-(account, IP) doubling
 * backoff, shared crowd backoff (4x free), and per-IP attempts / signups windows. Verifies exact
 * Retry-After seconds, isolation across IPs and accounts, and recovery when the clock moves on.
 */
export default {
  id: 7,
  kind: 'server',
  name: 'guessing brakes double waits, isolate other accounts and IPs, enforce crowd limits, and recover with time',
  async run({ rng, check, equal, note }) {
    const clock = createClock();
    const free = rng.int(2, 4);
    const baseMs = rng.pick([10_000, 15_000, 20_000]);
    const maxMs = baseMs * 4;
    const limits = {
      attempts: { max: 100, windowMs: 60_000 },
      signups: { max: 3, windowMs: 60_000 },
      sync: { max: 500, windowMs: 60_000 },
      backoff: { free, baseMs, maxMs, forgetMs: 600_000 },
    };
    const app = await startApp({ clock, limits, env: { TRUST_PROXY: '1' } });
    try {
      const ipA = '203.0.113.10';
      const ipB = '203.0.113.20';
      const ana = await newAccount(app, rng);
      const ben = await newAccount(app, rng);

      // 1) Per-(account, IP) doubling backoff on /api/auth/login.
      for (let i = 0; i < free; i += 1) {
        const res = await app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': ipA }, body: { email: ana.email, password: 'wrong-password-1' } });
        equal(res.status, 401, `free failure ${i + 1} was throttled early`);
      }
      // Now locked for baseMs, then baseMs*2, then baseMs*4 (capped at maxMs).
      for (let step = 0; step < 3; step += 1) {
        const expectedSec = Math.min(maxMs, baseMs * 2 ** step) / 1000;
        // Even the RIGHT password is held back while locked.
        const blocked = await app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': ipA }, body: { email: ana.email, password: ana.password } });
        equal([blocked.status, blocked.json?.code], [429, 'slow_down'], `step ${step} did not block`);
        equal(blocked.json.retryAfter, expectedSec, `step ${step} retryAfter mismatch`);
        equal(Number(blocked.headers.get('retry-after')), expectedSec, `step ${step} Retry-After header mismatch`);

        // Another IP for Ana and same IP for Ben are NOT blocked.
        equal((await app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': ipB }, body: { email: ana.email, password: ana.password } })).status, 200, 'other IP was wrongly blocked');
        equal((await app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': ipA }, body: { email: ben.email, password: ben.password } })).status, 200, 'other account was wrongly blocked');

        // Advance past the wait and fail once more to trigger the next doubled wait (on last step, succeed instead).
        clock.advance(expectedSec * 1000 + 10);
        if (step < 2) {
          const miss = await app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': ipA }, body: { email: ana.email, password: 'still-wrong-pw' } });
          equal(miss.status, 401, 'attempt right after wait expired should fail 401, not 429');
        } else {
          const ok = await app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': ipA }, body: { email: ana.email, password: ana.password } });
          equal(ok.status, 200, 'right password failed after wait expired');
        }
      }

      // 2) Shared crowd backoff (4 * free misses across many distinct IPs locks even a brand-new IP).
      const crowdFree = free * 4;
      for (let i = 0; i < crowdFree; i += 1) {
        const ip = `198.51.100.${i + 1}`;
        const res = await app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': ip }, body: { email: ben.email, password: 'bad-crowd-pw' } });
        equal(res.status, 401, `crowd miss ${i + 1} was blocked too early`);
      }
      const crowdBlocked = await app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': '198.51.100.250' }, body: { email: ben.email, password: ben.password } });
      equal([crowdBlocked.status, crowdBlocked.json?.code], [429, 'slow_down'], 'crowd backoff did not trigger for a fresh IP');
      clock.advance(baseMs + 10);
      equal((await app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': '198.51.100.250' }, body: { email: ben.email, password: ben.password } })).status, 200, 'crowd backoff did not expire');

      // 3) Same backoff guards /api/auth/reset and /api/me/password, /recovery, /delete.
      const ipC = '203.0.113.30';
      for (let i = 0; i < free; i += 1) {
        const res = await app.call('POST', '/api/auth/reset', { headers: { 'x-forwarded-for': ipC }, body: { email: ana.email, code: 'AAAAA-BBBBB-CCCCC-DDDDD', password: 'new-valid-password' } });
        equal(res.status, 401, 'reset free failure was blocked early');
      }
      const resetLocked = await app.call('POST', '/api/auth/reset', { headers: { 'x-forwarded-for': ipC }, body: { email: ana.email, code: ana.recoveryCode, password: 'new-valid-password' } });
      equal([resetLocked.status, resetLocked.json?.code], [429, 'slow_down'], 'reset backoff did not trigger');

      const ipD = '203.0.113.40';
      for (let i = 0; i < free; i += 1) {
        const route = rng.pick(['/api/me/password', '/api/me/recovery', '/api/me/delete']);
        const body = route === '/api/me/password' ? { current: 'wrong-pw-here', password: 'new-valid-password' } : { password: 'wrong-pw-here' };
        const res = await app.call('POST', route, { token: ana.token, headers: { 'x-forwarded-for': ipD }, body });
        equal(res.status, 403, `${route} wrong password did not return 403`);
      }
      const confirmLocked = await app.call('POST', '/api/me/recovery', { token: ana.token, headers: { 'x-forwarded-for': ipD }, body: { password: ana.password } });
      equal([confirmLocked.status, confirmLocked.json?.code], [429, 'slow_down'], 'password confirmation backoff did not trigger');

      // 4) Per-IP signups limiter and window recovery.
      const ipE = '203.0.113.50';
      for (let i = 0; i < 3; i += 1) {
        const res = await app.call('POST', '/api/auth/signup', { headers: { 'x-forwarded-for': ipE }, body: { email: `lim${i}.${rng.word()}@example.com`, password: `pw-${rng.string(10)}` } });
        equal(res.status, 201, `signup ${i + 1} under limit failed`);
      }
      const fourth = await app.call('POST', '/api/auth/signup', { headers: { 'x-forwarded-for': ipE }, body: { email: `lim4.${rng.word()}@example.com`, password: `pw-${rng.string(10)}` } });
      equal([fourth.status, fourth.json?.code], [429, 'slow_down'], '4th signup within window was not refused 429');
      check(fourth.json.retryAfter >= 1 && fourth.json.retryAfter <= 60, 'signup retryAfter out of window range');
      clock.advance(60_010);
      const afterWin = await app.call('POST', '/api/auth/signup', { headers: { 'x-forwarded-for': ipE }, body: { email: `lim5.${rng.word()}@example.com`, password: `pw-${rng.string(10)}` } });
      equal(afterWin.status, 201, 'signup failed after window expired');

      note(`free=${free}, base=${baseMs / 1000}s, max=${maxMs / 1000}s, crowd=${crowdFree}: login/reset/confirm/signup brakes verified`);
    } finally {
      await app.close();
    }
  },
};
