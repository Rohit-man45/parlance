import { HttpError } from '../../../server/errors.js';
import { hashPassword, outdated, verifyPassword } from '../../../server/passwords.js';

const FAST = { N: 1024, r: 8, p: 1, keylen: 32 };

/**
 * Password hashing, verification, outdated detection, damaged-record safety, and concurrency
 * queue cap (2 running + 40 waiting, overflow rejects 503 busy, queue recovers completely).
 */
export default {
  id: 51,
  kind: 'logic',
  name: 'password hashing verifies random/NFKC passwords, rejects near misses & damaged records, and caps queue cleanly',
  async run({ rng, check, equal, note }) {
    for (let i = 0; i < 20; i += 1) {
      const pw = rng.bool(0.5) ? `café-${rng.string(10)}` : `${rng.text(20, 0.35)}x`;
      const h1 = await hashPassword(pw, FAST);
      const h2 = await hashPassword(pw, FAST);
      check(h1.salt !== h2.salt && h1.hash !== h2.hash, 'two hashes of same password reused salt');
      equal(await verifyPassword(pw, h1), true, 'exact password failed verify');
      equal(await verifyPassword(`${pw}z`, h1), false, 'modified password passed verify');
      equal(await verifyPassword(pw.normalize('NFD'), h1), true, 'NFD equivalent failed verify');
      equal(outdated(h1, FAST), false, 'current settings marked outdated');
      equal(outdated(h1, { ...FAST, N: 2048 }), true, 'weaker N not marked outdated');
    }

    // Damaged stored objects return false and never throw.
    for (let i = 0; i < 60; i += 1) {
      const bad = rng.bool(0.5) ? rng.json(2) : { algo: 'scrypt', N: rng.pick([0, -1, 1000, 1024.5, '1024', 2 ** 25]), r: 8, p: 1, salt: 'AAAA', hash: 'AAAA' };
      equal(await verifyPassword('anything', bad), false, `damaged record did not return false: ${JSON.stringify(bad).slice(0, 80)}`);
    }

    // Queue overflow burst (> 42 simultaneous hashes): overflow fails 503 busy, queue recovers.
    const slow = { N: 2 ** 13, r: 8, p: 1, keylen: 32 };
    const burst = await Promise.allSettled([
      hashPassword('a', slow),
      hashPassword('b', slow),
      ...Array.from({ length: 50 }, (_, idx) => hashPassword(`p${idx}`, FAST)),
    ]);
    const rejected = burst.filter((r) => r.status === 'rejected').map((r) => r.reason);
    const fulfilled = burst.filter((r) => r.status === 'fulfilled');
    check(fulfilled.length >= 40, `too few hashes succeeded: ${fulfilled.length}`);
    check(rejected.length >= 1, 'queue did not reject overflow above 42');
    for (const err of rejected) {
      check(err instanceof HttpError && err.status === 503 && err.code === 'busy', `unexpected queue error: ${err}`);
    }
    // Queue works cleanly afterwards.
    const after = await hashPassword('recovery-check', FAST);
    equal(await verifyPassword('recovery-check', after), true, 'queue broken after overflow');
    note(`20 random hashes + 60 damaged records + 52-way queue burst (${fulfilled.length} ok, ${rejected.length} busy)`);
  },
};
