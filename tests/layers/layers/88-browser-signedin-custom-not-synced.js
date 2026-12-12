import { uiSignUp, withBrowserApp } from '../browser-kit.js';
import { sleep, until } from '../harness.js';

/**
 * Device-only data — the learner's own AI API key (`parlance:ai`) and custom generated scenario
 * (`parlance:v2.custom`) — must never be sent in PUT /api/me/state, never stored on disk, and
 * never appear on a second signed-in device.
 */
export default {
  id: 88,
  kind: 'browser',
  name: 'device-only AI key and custom scenario never leave the browser or sync to another device',
  async run({ rng, check, equal, note }) {
    const email = `u88.${rng.word()}@example.com`;
    const pw = `pw-${rng.string(12)}`;
    const fakeKey = `sk-test-local-only-${rng.string(16)}`;
    const customTitle = `SecretLocalScene-${rng.word()}`;

    await withBrowserApp({}, async ({ app, openContext }) => {
      const a = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });
      const b = await openContext({ w: 1280, h: 860, speaks: 'en', learns: 'es', level: 'A1' });

      // Capture every PUT /api/me/state body sent by context A.
      const putBodies = [];
      a.page.on('request', (req) => {
        if (req.method() === 'PUT' && req.url().includes('/api/me/state')) {
          putBodies.push(req.postData() || '');
        }
      });

      await uiSignUp(a, { email, password: pw });

      // Store a fake AI key and a custom scenario in A's localStorage, then trigger a synced edit.
      await a.page.evaluate(
        ({ key, title }) => {
          localStorage.setItem('parlance:ai', JSON.stringify({ provider: 'openai', key, model: 'gpt-4o-mini' }));
          const cur = JSON.parse(localStorage.getItem('parlance:v2') || '{}');
          cur.custom = { id: 'custom-1', title, lines: [{ speaker: 'a', text: 'Hola', meaning: 'Hello' }] };
          localStorage.setItem('parlance:v2', JSON.stringify(cur));
        },
        { key: fakeKey, title: customTitle },
      );

      await a.go('review', 400);
      await a.click('#add-starters');
      await until(async () => (await a.page.$$('.saved-row')).length >= 4, { timeout: 6000, what: 'A starters' });
      await sleep(1800);
      await a.go('account', 450);
      await until(async () => a.exists('#acct-sync.is-saved') && Number(await a.text('#acct-phrases')) >= 4, { timeout: 10_000, what: 'A synced' });

      check(putBodies.length >= 1, 'expected at least one PUT /api/me/state');
      for (const body of putBodies) {
        check(!body.includes(fakeKey), 'AI key leaked into PUT /api/me/state');
        check(!body.includes(customTitle), 'custom scenario leaked into PUT /api/me/state');
        check(!body.includes('"custom"'), 'custom field leaked into PUT /api/me/state');
      }

      // Check server copy directly.
      const loginRes = await app.call('POST', '/api/auth/login', { body: { email, password: pw } });
      const stateRes = await app.call('GET', '/api/me/state', { token: loginRes.json.token });
      const rawServer = JSON.stringify(stateRes.json);
      check(!rawServer.includes(fakeKey), 'AI key stored on server');
      check(!rawServer.includes(customTitle), 'custom scenario stored on server');

      // Sign into device B and confirm phrases arrived while AI key and custom scenario did not.
      await b.go('login');
      await b.fill('#auth-email', email);
      await b.fill('#auth-password', pw);
      await b.click('#auth-submit');
      await until(async () => !(await b.exists('#auth-form')), { timeout: 10_000, what: 'B login' });
      await b.go('account', 450);
      await until(async () => Number(await b.text('#acct-phrases')) >= 4, { timeout: 10_000, what: 'B synced phrases' });

      const bLocal = await b.page.evaluate(() => ({
        ai: localStorage.getItem('parlance:ai'),
        custom: JSON.parse(localStorage.getItem('parlance:v2') || '{}').custom ?? null,
      }));
      equal(bLocal.ai, null, 'AI key appeared on device B');
      equal(bLocal.custom, null, 'custom scenario appeared on device B');

      a.assertClean(check);
      b.assertClean(check);
      note(`verified ${putBodies.length} sync uploads, server state, and device B excluded AI key & custom scene`);
    });
  },
};
