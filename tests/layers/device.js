/**
 * Opens simulated devices (device-worker.js) and talks to them.
 *
 *   const phone = await openDevice({ url: app.url, skew: 3 * DAY });
 *   await phone.call('signUp', { email, password });
 *   await phone.call('act', { name: 'markStep', args: ['cafe', 'listen'] });
 *   await phone.settle();                      // until everything is saved and the network is quiet
 *   const { learner } = await phone.call('state');
 *   const storage = await phone.close();        // what a reload would find in localStorage
 */
import { Worker } from 'node:worker_threads';
import { sleep } from './harness.js';

export const DAY = 86_400_000;

export async function openDevice({ url, skew = 0, storage = {}, pace = {} } = {}) {
  const worker = new Worker(new URL('./device-worker.js', import.meta.url), { workerData: { url, skew, storage, pace } });
  const waiting = new Map();
  let nextId = 1;
  let crashed = null;

  const ready = new Promise((resolve, reject) => {
    worker.on('message', (message) => {
      if (message.ready) return resolve();
      const entry = waiting.get(message.id);
      if (!entry) return undefined;
      waiting.delete(message.id);
      if (message.error) entry.reject(Object.assign(new Error(message.error.message), message.error));
      else entry.resolve(message.value);
      return undefined;
    });
    worker.on('error', (err) => {
      crashed = err;
      reject(err);
      for (const entry of waiting.values()) entry.reject(err);
      waiting.clear();
    });
  });
  await ready;

  const call = (op, args) =>
    new Promise((resolve, reject) => {
      if (crashed) return reject(crashed);
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      worker.postMessage({ id, op, args });
      return undefined;
    });

  return {
    call,
    /**
     * Waits until the device has nothing left to do: it says everything is saved (or nobody is
     * signed in) and has made no request for `quiet` milliseconds. Returns the number of requests
     * it has made in all. `saved: false` waits for the quiet only (a device that is offline never saves).
     */
    async settle({ quiet = 150, timeout = 10_000, saved = true } = {}) {
      const deadline = Date.now() + timeout;
      let last = -1;
      let since = Date.now();
      for (;;) {
        const [{ total }, who] = await Promise.all([call('counts'), call('account')]);
        if (total !== last) {
          last = total;
          since = Date.now();
        }
        const done = !saved || who.status === 'out' || who.sync === 'saved';
        if (done && Date.now() - since >= quiet) return total;
        if (Date.now() > deadline) throw new Error(`the device did not settle in ${timeout} ms: ${JSON.stringify(who)} after ${total} requests`);
        await sleep(10);
      }
    },
    /** Closes the device, as closing the browser would, and returns what is left in its localStorage. */
    async close() {
      const storage = await call('storage').catch(() => ({}));
      await worker.terminate();
      return storage;
    },
  };
}
