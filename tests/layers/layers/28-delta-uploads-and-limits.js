import { LIMITS } from '../../../shared/state.js';
import { openDevice } from '../device.js';
import { startApp } from '../server-kit.js';
import { converge, idleRequests, serverState, tokenOf } from '../sync-kit.js';

/**
 * Delta uploads and char-budget limits: once an account has a sizable deck, adding one phrase
 * sends only the small delta rather than re-uploading the whole deck; and when two devices
 * together exceed LIMITS.cardChars, both devices and the server converge to the exact same
 * bounded state and stop sending.
 */
export default {
  id: 28,
  kind: 'sync',
  name: 'incremental edits send small deltas, and two devices over cardChars converge cleanly and stop',
  async run({ rng, check, equal, note }) {
    const app = await startApp();
    const devices = [];
    try {
      const email = `delta.${rng.word()}@example.com`;
      const password = `pw-${rng.string(12)}`;
      const a = await openDevice({ url: app.url });
      const b = await openDevice({ url: app.url });
      devices.push(a, b);
      await a.call('signUp', { email, password, name: '' });

      // Seed 120 sizable cards on device A.
      const bigText = rng.string(300, 'abcdefghijklmnopqrstuvwxyz ');
      const batchA = Array.from({ length: 120 }, (_, i) => ({
        name: 'saveCard',
        args: [{ id: `es:big:a:${i}`, lang: 'es', locale: 'es-ES', text: `${bigText} ${i}`, roman: '', meaning: `meaning ${i}`, from: 'Seed' }],
      }));
      await a.call('acts', batchA);
      await a.settle();

      const fullBytes = Buffer.byteLength(JSON.stringify({ state: (await a.call('state')).learner }));
      const sizesBefore = (await a.call('counts')).sizes.length;

      // Add ONE small phrase: the PUT body must be much smaller than the full deck.
      await a.call('act', { name: 'saveCard', args: [{ id: 'es:one:tiny', lang: 'es', locale: 'es-ES', text: 'Hola', roman: '', meaning: 'Hello', from: 'Cafe' }] });
      await a.settle();
      const sizesAfter = (await a.call('counts')).sizes;
      check(sizesAfter.length > sizesBefore, 'small edit did not send a PUT');
      const deltaBytes = sizesAfter[sizesAfter.length - 1];
      check(deltaBytes < fullBytes / 10, `delta upload (${deltaBytes} B) was not much smaller than full state (${fullBytes} B)`);

      // Now push two devices together past LIMITS.cardChars (700,000 chars): ~320 cards of ~2,600 chars each (~450k per side).
      await b.call('signIn', { email, password });
      await b.settle();
      const pad = 'x'.repeat(1200);
      const makeHeavy = (tag, n) =>
        Array.from({ length: n }, (_, i) => ({
          name: 'saveCard',
          args: [{ id: `es:heavy:${tag}:${i}`, lang: 'es', locale: 'es-ES', text: `${tag}-${i}-${pad}`, roman: '', meaning: `${pad}-${i}`, from: tag }],
        }));
      await Promise.all([a.call('acts', makeHeavy('A', 170)), b.call('acts', makeHeavy('B', 170))]);

      const [sa, sb] = await converge(devices, { rounds: 10 });
      const account = await serverState(app, await tokenOf(a));
      equal(sa.learner, account.state, 'device A differs from server after cardChars eviction');
      equal(sb.learner, account.state, 'device B differs from server after cardChars eviction');
      const cardChars = Object.entries(account.state.cards).reduce((sum, entry) => sum + JSON.stringify(entry).length, 0);
      check(cardChars <= LIMITS.cardChars, `final cardChars ${cardChars} exceeded limit ${LIMITS.cardChars}`);
      equal(await idleRequests(devices), [0, 0], 'devices kept sending after hitting cardChars limit');
      note(`delta ${deltaBytes} B vs full ${fullBytes} B; over-limit merge settled at ${Object.keys(account.state.cards).length} cards (${cardChars} chars)`);
    } finally {
      await Promise.all(devices.map((d) => d.close().catch(() => {})));
      await app.close();
    }
  },
};
