import { readFileSync } from 'node:fs';
import path from 'node:path';
import { idOf, SESSION_DAYS } from '../../../server/accounts.js';
import { createClock, newAccount, startApp } from '../server-kit.js';

const DAY = 86_400_000;

/**
 * Sessions last 30 days from the last day they were used, renewed at most once a day, and an
 * account keeps at most 10 sessions: an eleventh sign-in ends the session that was used longest
 * ago (not the oldest sign-in). Expired sessions are dropped when the account file is next written.
 */
export default {
  id: 2,
  kind: 'server',
  name: 'sessions roll forward with use, expire after 30 idle days, and evict least-recently-used past 10',
  async run({ rng, check, equal, note }) {
    const clock = createClock();
    const app = await startApp({ clock });
    try {
      const acct = await newAccount(app, rng);
      const file = path.join(app.dir, 'accounts', `${idOf(acct.email)}.json`);
      const readRecord = () => JSON.parse(readFileSync(file, 'utf8'));

      // Rolling renewal: use within 30 days keeps the session alive indefinitely; renewal writes at most once a day.
      let totalDays = 0;
      const hops = rng.int(4, 7);
      for (let i = 0; i < hops; i += 1) {
        const gap = rng.int(5, SESSION_DAYS - 2);
        clock.advance(gap * DAY);
        totalDays += gap;
        const res = await app.call('GET', '/api/me', { token: acct.token });
        equal(res.status, 200, `session expired prematurely after ${gap}-day gap (total ${totalDays}d)`);
        const firstSeen = readRecord().sessions[0].seenAt;
        // Same day: using the session again a few hours later must not rewrite seenAt.
        clock.advance(rng.int(1, 10) * 3_600_000);
        equal((await app.call('GET', '/api/me', { token: acct.token })).status, 200, 'same-day request failed');
        equal(readRecord().sessions[0].seenAt, firstSeen, 'seenAt was updated twice within one day');
      }
      check(totalDays > SESSION_DAYS * 2, `rolling session survived ${totalDays} days`);

      // Leaving a session idle for more than SESSION_DAYS expires it.
      const idleAcct = await newAccount(app, rng);
      clock.advance(SESSION_DAYS * DAY + 1000);
      const expired = await app.call('GET', '/api/me', { token: idleAcct.token });
      equal(expired.status, 401, 'session survived past 30 idle days');
      equal(expired.json?.code, 'signed_out', 'expired session had wrong code');

      // Signing in again drops the expired session from disk.
      const fresh = await app.call('POST', '/api/auth/login', { body: { email: idleAcct.email, password: idleAcct.password } });
      equal(fresh.status, 200, 'login after expiry failed');
      const idleFile = path.join(app.dir, 'accounts', `${idOf(idleAcct.email)}.json`);
      equal(JSON.parse(readFileSync(idleFile, 'utf8')).sessions.length, 1, 'expired session was not pruned on next write');

      // 10-session cap: an 11th sign-in evicts the session USED longest ago, not the oldest sign-in.
      const capAcct = await newAccount(app, rng);
      const sessions = [{ token: capAcct.token, seenAt: clock.now() }];
      for (let i = 1; i < 10; i += 1) {
        clock.advance(2 * DAY);
        const login = await app.call('POST', '/api/auth/login', { body: { email: capAcct.email, password: capAcct.password } });
        equal(login.status, 200, `sign-in ${i} failed`);
        sessions.push({ token: login.json.token, seenAt: clock.now() });
      }
      // Touch a random subset in random order (at least 1 day apart so seenAt updates).
      const touchedOrder = rng.shuffle(sessions.slice(0, 6));
      for (const s of touchedOrder) {
        clock.advance(DAY + 60_000);
        equal((await app.call('GET', '/api/me', { token: s.token })).status, 200, 'touching session failed');
        s.seenAt = clock.now();
      }
      // Now evict 4 sessions one by one and verify each evicted session is the least-recently-used one.
      for (let round = 0; round < 4; round += 1) {
        const expectedVictim = [...sessions].sort((a, b) => a.seenAt - b.seenAt)[0];
        clock.advance(DAY + 1000);
        const login = await app.call('POST', '/api/auth/login', { body: { email: capAcct.email, password: capAcct.password } });
        equal(login.status, 200, '11th sign-in failed');
        const victimRes = await app.call('GET', '/api/me', { token: expectedVictim.token });
        equal(victimRes.status, 401, 'least-recently-used session was NOT evicted');
        const kept = sessions.filter((s) => s !== expectedVictim);
        for (const s of kept) {
          equal((await app.call('GET', '/api/me', { token: s.token })).status, 200, 'a more recently used session was wrongly evicted');
        }
        sessions.splice(sessions.indexOf(expectedVictim), 1);
        sessions.push({ token: login.json.token, seenAt: clock.now() });
      }
      note(`rolling session lived ${totalDays}d across ${hops} hops; 4 LRU evictions verified against exact seenAt order`);
    } finally {
      await app.close();
    }
  },
};
