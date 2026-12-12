import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { cleanState, joinStates } from '../../../shared/state.js';
import { newAccount, startApp } from '../server-kit.js';

/**
 * Concurrent requests hitting one account at the same instant: duplicate sign-ups produce
 * exactly one account, parallel sign-ins from distinct IPs succeed cleanly, parallel renames
 * pick one valid name, parallel state PUTs converge to the join of all of them, and a racing
 * delete leaves no 5xx and no leftover files.
 */
export default {
  id: 8,
  kind: 'server',
  name: 'concurrent signups, sign-ins, renames, state joins and deletes leave consistent files and zero 5xx',
  async run({ rng, check, equal, note }) {
    const app = await startApp({ env: { TRUST_PROXY: '1' } });
    try {
      // 1) Parallel sign-ups for the same address: exactly one 201, rest 409.
      const email = `race.${rng.word()}@example.com`;
      const password = `pw-${rng.string(12)}`;
      const n = rng.int(5, 9);
      const ups = await Promise.all(Array.from({ length: n }, () => app.call('POST', '/api/auth/signup', { body: { email, password } })));
      equal(ups.filter((r) => r.status === 201).length, 1, 'concurrent signups did not create exactly one account');
      equal(ups.filter((r) => r.status === 409 && r.json?.code === 'email_taken').length, n - 1, 'remaining concurrent signups were not 409 email_taken');
      const created = ups.find((r) => r.status === 201).json;

      // 2) Parallel sign-ins: from distinct IPs all succeed; from the SAME IP one runs and burst gets 429 retryAfter 1.
      const sameIpLogins = await Promise.all(
        Array.from({ length: 4 }, () => app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': '203.0.113.1' }, body: { email, password } })),
      );
      check(sameIpLogins.every((r) => r.status === 200 || (r.status === 429 && r.json?.retryAfter === 1)), 'same-IP login burst gave unexpected status');
      check(sameIpLogins.some((r) => r.status === 200), 'no login succeeded in same-IP burst');

      const diffIpLogins = await Promise.all(
        Array.from({ length: 5 }, (_, i) => app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': `203.0.113.${10 + i}` }, body: { email, password } })),
      );
      check(diffIpLogins.every((r) => r.status === 200), 'distinct-IP parallel logins failed');
      const tokens = [created.token, ...diffIpLogins.map((r) => r.json.token)];

      // 3) Parallel renames -> final name is one of the requested ones.
      const names = Array.from({ length: 6 }, (_, i) => `Name ${i} ${rng.word()}`);
      const renames = await Promise.all(names.map((name, i) => app.call('PATCH', '/api/me', { token: tokens[i % tokens.length], body: { name } })));
      check(renames.every((r) => r.status === 200), 'a parallel rename failed');
      const me = await app.call('GET', '/api/me', { token: tokens[0] });
      check(names.includes(me.json.user.name), 'final name was not one of the concurrent renames');

      // 4) Parallel PUT /api/me/state -> stored state equals joinStates over all of them.
      const now = Date.now();
      const states = Array.from({ length: 8 }, (_, i) => ({
        epoch: 0,
        profile: { speaks: 'en', learns: 'es', level: 'A1' },
        profileAt: now - 10_000 + i * 100,
        progress: { [`es:scene${i}`]: { listen: true } },
        cards: { [`es:card:${i}`]: { id: `es:card:${i}`, lang: 'es', locale: 'es-ES', text: `Hola ${i}`, meaning: `Hello ${i}`, at: now - 5000 + i * 50, due: now } },
        gone: {},
      }));
      const puts = await Promise.all(states.map((state, i) => app.call('PUT', '/api/me/state', { token: tokens[i % tokens.length], body: { state } })));
      check(puts.every((r) => r.status === 200), 'a parallel state PUT failed');
      const finalGet = await app.call('GET', '/api/me/state', { token: tokens[0] });
      equal(finalGet.status, 200, 'final GET /api/me/state failed');
      let expected = cleanState(states[0], finalGet.json.now);
      for (const s of states.slice(1)) expected = cleanState(joinStates(expected, cleanState(s, finalGet.json.now)), finalGet.json.now);
      equal(finalGet.json.state, expected, 'parallel PUTs did not converge to the join of all sent states');

      // 5) Delete racing with sign-ins, renames and state PUTs -> never 5xx, and account + files are gone.
      const victim = await newAccount(app, rng);
      const race = await Promise.all([
        app.call('POST', '/api/me/delete', { token: victim.token, headers: { 'x-forwarded-for': '198.51.100.1' }, body: { password: victim.password } }),
        app.call('PATCH', '/api/me', { token: victim.token, body: { name: 'Ghost' } }),
        app.call('PUT', '/api/me/state', { token: victim.token, body: { state: states[0] } }),
        app.call('POST', '/api/auth/login', { headers: { 'x-forwarded-for': '198.51.100.2' }, body: { email: victim.email, password: victim.password } }),
      ]);
      check(race.every((r) => r.status < 500), `delete race produced 5xx: ${race.map((r) => r.status)}`);
      equal(race[0].status, 204, 'delete in race did not return 204');
      equal((await app.call('GET', '/api/me', { token: victim.token })).status, 401, 'deleted account still authenticated');

      // Every file left in <dir>/accounts parses as valid JSON and no .tmp remains.
      await app.accounts.flush();
      const folder = path.join(app.dir, 'accounts');
      const files = readdirSync(folder);
      check(!files.some((f) => f.endsWith('.tmp')), 'leftover .tmp file after concurrent stress');
      check(!files.some((f) => f.startsWith(victim.user.id)), 'deleted account left a file behind');
      for (const file of files) {
        const parsed = JSON.parse(readFileSync(path.join(folder, file), 'utf8'));
        check(parsed && typeof parsed === 'object', `${file} did not parse as an object`);
      }
      note(`${n} racing signups, 8 parallel state PUTs joined cleanly, delete race left ${files.length} valid JSON files`);
    } finally {
      await app.close();
    }
  },
};
