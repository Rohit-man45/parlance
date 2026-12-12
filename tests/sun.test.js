import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AXIAL_TILT, DEG, SUN_RADIUS, sunDirection, sunOnScreen } from '../src/components/orbit.js';
import { DAY_SECONDS, HEAD_START, LANG_VIEW, SUNRISE_AZIMUTH, sunAt, sunEmerging, turnedSince } from '../src/home/sun.js';

/**
 * The sun on the home page (src/home/sun.js). Its path is the real one for a camera that stays
 * above one place; what the page chooses is the clock. These tests hold the things a visitor
 * would notice if they went wrong: where the sun rises, that it also sets, that the night is
 * dark, and that nothing jumps when a day comes round.
 */

const close = (a, b, eps, message) => assert.ok(Math.abs(a - b) <= eps, message ?? `${a} is not within ${eps} of ${b}`);
const seen = (view, seconds, progress = 0) => {
  const { sunPhase, sunAz } = sunAt(view, seconds, progress);
  return sunOnScreen(sunDirection(sunPhase, sunAz));
};
const azimuthOf = (spot) => Math.atan2(spot.y, spot.x) / DEG;

test('every view is a real one: a day of the year exists on which the sun rises there at one o’clock', () => {
  assert.deepEqual(Object.keys(LANG_VIEW).sort(), ['de', 'en', 'es', 'fr', 'hi', 'it', 'ja', 'pt']);
  for (const [code, view] of Object.entries(LANG_VIEW)) {
    assert.ok(Math.abs(view.decl) <= AXIAL_TILT, `${code}: the sun would have to stand ${(view.decl / DEG).toFixed(1)}° from the equator`);
    assert.ok(view.hour > 0 && view.hour < 12 * DEG, `${code}: first light comes within the first hour after midnight`);
  }
});

test('first light: the sun’s disc has all but cleared the limb, at one o’clock', () => {
  for (const [code, view] of Object.entries(LANG_VIEW)) {
    const spot = seen(view, 0);
    close(azimuthOf(spot), SUNRISE_AZIMUTH, 1e-6, `${code}: the sun rises at ${azimuthOf(spot).toFixed(2)}°`);
    close(Math.hypot(spot.x, spot.y), 1 + SUN_RADIUS * 0.9, 1e-9);
    assert.ok(spot.visible > 0.97 && spot.visible < 1, `${code}: ${spot.visible} of the disc shows`);
  }
});

test('the page opens as the upper edge of the sun reaches the limb, and the loader leads up to it', () => {
  const view = LANG_VIEW.es;
  const opening = seen(view, -HEAD_START);
  const edge = Math.hypot(opening.x, opening.y) + SUN_RADIUS;
  close(edge, 1, SUN_RADIUS * 0.2, `at the opening the top of the sun is at ${edge.toFixed(4)} limb radii`);
  assert.ok(opening.visible < 0.05, `at the opening ${opening.visible} of the disc already shows`);
  const halfway = seen(view, -HEAD_START / 2).visible;
  assert.ok(halfway > 0.3 && halfway < 0.7, `halfway to first light ${halfway} of the disc shows`);
  const end = sunEmerging(view, 1);
  assert.deepEqual(end, sunAt(view, -HEAD_START), 'the loader hands over exactly where the page begins');
  // Until then it travels behind the planet, unseen, from the top of the disc round to where it will rise.
  const start = sunEmerging(view, 0);
  close(start.sunAz / DEG, 90, 6, `the loader begins with the sun behind the top of the planet, not at ${(start.sunAz / DEG).toFixed(1)}°`);
  let previous = start.sunAz;
  for (let p = 0; p <= 1.0001; p += 0.1) {
    const { sunPhase, sunAz } = sunEmerging(view, p);
    assert.ok(sunOnScreen(sunDirection(sunPhase, sunAz)).visible < 0.05, `at ${p.toFixed(1)} of the loader the sun already shows`);
    if (p > 0) assert.ok(sunAz < previous, 'it moves steadily clockwise towards one o’clock');
    previous = sunAz;
  }
});

test('the clock never runs backwards, and a day later it has come round exactly', () => {
  let previous = turnedSince(-5);
  for (let s = -4.5; s <= DAY_SECONDS + 5; s += 0.5) {
    const now = turnedSince(s);
    assert.ok(now > previous, `at ${s} s the day stood still or ran backwards`);
    assert.ok(now - previous < 6 * DEG, `at ${s} s the sun would jump ${((now - previous) / DEG).toFixed(1)}°`);
    previous = now;
  }
  close(turnedSince(0), 0, 1e-12);
  close(turnedSince(DAY_SECONDS), 2 * Math.PI, 1e-9);
  close(turnedSince(37 + 2 * DAY_SECONDS) - turnedSince(37), 4 * Math.PI, 1e-9);
  assert.ok(DAY_SECONDS > 90 && DAY_SECONDS < 150, `a day lasts ${DAY_SECONDS.toFixed(0)} s: long enough to watch, short enough to see the sun set`);
});

test('in one day the sun rises on the right, is out of the picture at noon, sets on the left, and the night is dark', () => {
  for (const [code, view] of Object.entries(LANG_VIEW)) {
    const phases = { rise: 0, noon: 0, set: 0, night: 0 };
    let before = seen(view, 0);
    let sunset = null;
    for (let s = 0.25; s <= DAY_SECONDS; s += 0.25) {
      const now = seen(view, s);
      if (!now.inFrame) phases.noon += 1;
      else if (now.visible === 0) phases.night += 1;
      else if (now.x > 0) phases.rise += 1;
      else phases.set += 1;
      if (before.inFrame && before.visible > 0 && now.visible === 0) sunset = before;
      before = now;
    }
    for (const [name, quarters] of Object.entries(phases)) {
      assert.ok(quarters >= 16, `${code}: "${name}" lasts ${quarters / 4} s, too short to be seen`);
    }
    assert.ok(sunset, `${code}: the sun never goes down`);
    // Its path in the evening mirrors the morning's, so it goes down at eleven o'clock: opposite where it rose,
    // give or take the few degrees it travels along the limb while its disc sinks behind it.
    close(azimuthOf(sunset), 180 - SUNRISE_AZIMUTH, 8, `${code}: the sun sets at ${azimuthOf(sunset).toFixed(1)}°, not opposite where it rose`);
    // The day ends where it began, so the next sunrise follows without a jump.
    assert.deepEqual(sunAt(view, DAY_SECONDS).sunAz.toFixed(9), sunAt(view, 0).sunAz.toFixed(9));
  }
});

test('scrolling the hero away turns the day on by a morning, smoothly', () => {
  const view = LANG_VIEW.hi;
  assert.deepEqual(sunAt(view, 12, 0), sunAt(view, 12), 'no scroll: nothing changes');
  assert.deepEqual(sunAt(view, 12, -3), sunAt(view, 12, 0), 'progress is held between 0 and 1');
  assert.deepEqual(sunAt(view, 12, 7), sunAt(view, 12, 1));
  let previous = sunAt(view, 0, 0).sunPhase;
  for (let p = 0.05; p <= 1.0001; p += 0.05) {
    const { sunPhase } = sunAt(view, 0, p);
    assert.ok(sunPhase > previous, 'the sun climbs away from the planet as the page is scrolled');
    assert.ok(sunPhase - previous < 16 * DEG, 'without a jump');
    previous = sunPhase;
  }
  assert.ok(previous > 100 * DEG, 'by the end of the hero it is a bright morning');
});
