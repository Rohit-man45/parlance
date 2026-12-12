import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NARROW, restRadius, unit } from '../src/home/canvas.js';

// These numbers are repeated in src/styles/base.css (--u and --R). If one side changes, the
// WebGL sphere no longer sits inside the circles drawn around it.

test('a wide window is a canvas of 1920 units; the sphere rests at 412 of them', () => {
  assert.equal(unit(1920), 1);
  assert.equal(unit(1440), 0.75);
  assert.equal(restRadius(1920), 412);
  assert.equal(restRadius(1440), 309);
});

test('a narrow window is a canvas of 390 units that stops growing at one pixel per unit', () => {
  assert.equal(unit(390), 1);
  assert.equal(restRadius(390), 195); // the sphere spans the full width of a 390-pixel phone
  assert.equal(unit(320), 320 / 390);
  assert.equal(unit(NARROW), 1);
  assert.equal(restRadius(NARROW), 195);
});

test('one pixel wider than the narrow layout, the wide canvas takes over', () => {
  assert.equal(unit(NARROW + 1), (NARROW + 1) / 1920);
  assert.ok(restRadius(NARROW + 1) < restRadius(NARROW));
});
