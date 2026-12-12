import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emphasisParts } from '../src/lib/emphasis.js';

test('emphasisParts marks *word* spans and leaves unmatched runs of asterisks literal', () => {
  assert.deepEqual(emphasisParts('Learn *Spanish* today.'), [
    { text: 'Learn ', em: false },
    { text: 'Spanish', em: true },
    { text: ' today.', em: false },
  ]);
  // Regression caught by layer 50: "***" before "*a*" must stay literal, not become an emphasized "*".
  assert.deepEqual(emphasisParts('****a*'), [
    { text: '***', em: false },
    { text: 'a', em: true },
  ]);
  assert.deepEqual(emphasisParts('***'), [{ text: '***', em: false }]);
  assert.deepEqual(emphasisParts(''), []);
});
