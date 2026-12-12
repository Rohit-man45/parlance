import assert from 'node:assert/strict';
import { test } from 'node:test';

/**
 * When the home page plays its opening sequence. Two things are pinned down, both of which
 * once went wrong: it plays once per visit, and it does not start at all for a visitor who
 * asked for less motion (the loader used to mount for them and end itself at once, which hid
 * the frame of the page until the next round of effects).
 */

const withMotionPreference = async (reduce, run) => {
  const before = globalThis.window;
  globalThis.window = { matchMedia: (query) => ({ matches: reduce && query.includes('prefers-reduced-motion') }) };
  try {
    // A fresh copy of the module each time: it remembers whether the opening has played.
    await run(await import(`../src/home/opening.js?case=${Math.random()}`));
  } finally {
    globalThis.window = before;
  }
};

test('the opening plays on the first visit to the home page, and only once', async () => {
  await withMotionPreference(false, ({ opensWithLoader, markOpeningPlayed }) => {
    assert.equal(opensWithLoader(), true);
    markOpeningPlayed();
    assert.equal(opensWithLoader(), false);
  });
});

test('a visitor who asked for less motion gets no opening at all', async () => {
  await withMotionPreference(true, ({ opensWithLoader }) => {
    assert.equal(opensWithLoader(), false);
  });
});

test('outside a browser it answers without throwing', async () => {
  const before = globalThis.window;
  delete globalThis.window;
  try {
    const { opensWithLoader } = await import(`../src/home/opening.js?case=${Math.random()}`);
    assert.equal(opensWithLoader(), true);
  } finally {
    if (before !== undefined) globalThis.window = before;
  }
});
