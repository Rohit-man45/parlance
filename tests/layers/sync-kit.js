/**
 * Helpers for the layers that run simulated devices against a server.
 */
import { sleep } from './harness.js';

/** The session token a device holds, read from its localStorage as a browser's developer tools would show it. */
export async function tokenOf(device) {
  const storage = await device.call('storage');
  return JSON.parse(storage['parlance:session'] ?? 'null')?.token ?? '';
}

/** The account's state as the server has it: { state, rev, now }. */
export async function serverState(app, token) {
  const res = await app.call('GET', '/api/me/state', { token });
  if (res.status !== 200) throw new Error(`GET /api/me/state answered ${res.status}: ${res.text}`);
  return res.json;
}

/**
 * Lets every device finish what it is doing, then lets each one look at the account again, until
 * a whole round brings no news. Returns the states the devices hold, which the layer compares.
 * This is what happens in a browser by itself: a change is sent a moment after it is made, and
 * coming back to the page fetches what the other devices did.
 */
export async function converge(devices, { rounds = 8 } = {}) {
  let states = [];
  for (let round = 0; round < rounds; round += 1) {
    for (const device of devices) await device.settle();
    for (const device of devices) {
      await device.call('refresh');
      await device.settle();
    }
    const next = await Promise.all(devices.map((device) => device.call('state')));
    const same = states.length && JSON.stringify(next) === JSON.stringify(states);
    states = next;
    if (same) break;
  }
  return states;
}

/** How many requests the devices make while nothing happens for `ms`: a device that has settled makes none. */
export async function idleRequests(devices, ms = 400) {
  const before = await Promise.all(devices.map((device) => device.call('counts')));
  await sleep(ms);
  const after = await Promise.all(devices.map((device) => device.call('counts')));
  return after.map((count, index) => count.total - before[index].total);
}
