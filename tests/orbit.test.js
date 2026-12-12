import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AIR,
  AXIAL_TILT,
  CAMERA_DISTANCE,
  CAMERA_K,
  DEG,
  EARTH_ANGLE,
  LIMB_Z,
  SUN_RADIUS,
  geo,
  grazingLight,
  hourFromSun,
  limbAngleForSunElevation,
  overheadFromSun,
  phaseAtLimbDistance,
  project,
  sunAngles,
  sunAtHour,
  sunDirection,
  sunElevationAtLimb,
  sunFromOverhead,
  sunOnScreen,
  toEarth,
  toView,
  unproject,
  viewToEarthMatrix,
} from '../src/components/orbit.js';
import { orbitShader } from '../src/components/orbitGLSL.js';

/**
 * The camera, the sun and the air that both globes share. The shaders repeat this arithmetic
 * in GLSL and the Explore page uses it to place labels and to pick countries, so a mistake
 * here shows up as labels that drift off their cities or a sun that rises in the wrong place.
 */

const close = (a, b, eps = 1e-9, message) => assert.ok(Math.abs(a - b) <= eps, message ?? `${a} is not within ${eps} of ${b}`);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

test('the limb of the planet is at screen radius 1, all the way round', () => {
  for (let deg = 0; deg < 360; deg += 17) {
    // The limb is the circle where a line from the camera just touches the sphere.
    const onLimb = [(CAMERA_K / CAMERA_DISTANCE) * Math.cos(deg * DEG), (CAMERA_K / CAMERA_DISTANCE) * Math.sin(deg * DEG), LIMB_Z];
    close(dot(onLimb, onLimb), 1, 1e-12, 'the limb circle lies on the sphere');
    const p = project(onLimb);
    close(Math.hypot(p.x, p.y), 1, 1e-12);
  }
  close(project([0, 0, 1]).x, 0);
  assert.equal(project([0, 0, 1]).front, true);
  assert.equal(project([0.9, 0, 0.1]).front, false, 'a point below the limb plane is over the horizon');
});

test('a screen position and the point of the globe seen there convert both ways', () => {
  for (const [x, y] of [[0, 0], [0.3, -0.2], [-0.7, 0.55], [0.999, 0], [0, -0.9999], [0.6, 0.79]]) {
    const v = unproject(x, y);
    close(dot(v, v), 1, 1e-10, 'the point lies on the sphere');
    assert.ok(v[2] >= LIMB_Z - 1e-9, 'and on the side facing the camera');
    const back = project(v);
    close(back.x, x, 1e-10);
    close(back.y, y, 1e-10);
  }
  assert.equal(unproject(1.2, 0), null, 'off the disc there is nothing to see');
  assert.equal(unproject(0.8, 0.7), null);
});

test('a place on Earth survives the trip to the screen and back', () => {
  const lon = 18 * DEG;
  const lat = 21 * DEG;
  for (const [placeLat, placeLon] of [[40.4, -3.7], [28.6, 77.2], [-33.9, 18.4], [59.3, 18.1], [0, 18]]) {
    const e = geo(placeLat, placeLon);
    const v = toView(e, lon, lat);
    const back = toEarth(v, lon, lat);
    for (let i = 0; i < 3; i++) close(back[i], e[i], 1e-12);
    const p = project(v);
    assert.equal(p.front, true);
    const picked = toEarth(unproject(p.x, p.y), lon, lat);
    close(Math.asin(picked[1]) / DEG, placeLat, 1e-8);
    close(Math.atan2(picked[0], picked[2]) / DEG, placeLon, 1e-8);
  }
  // The place the camera is above is at the centre of the disc.
  const centre = project(toView(geo(21, 18), lon, lat));
  close(centre.x, 0, 1e-12);
  close(centre.y, 0, 1e-12);
});

test('the matrix given to the shaders is the same rotation as toEarth', () => {
  const lon = -1.1;
  const lat = 0.4;
  const m = viewToEarthMatrix(lon, lat);
  for (const v of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.36, -0.48, 0.8]]) {
    const e = toEarth(v, lon, lat);
    for (let row = 0; row < 3; row++) {
      close(m[row] * v[0] + m[3 + row] * v[1] + m[6 + row] * v[2], e[row], 1e-6);
    }
  }
  // An array that is passed in is filled and returned, so a frame allocates nothing.
  const mine = new Float32Array(9);
  assert.equal(viewToEarthMatrix(lon, lat, mine), mine);
  assert.deepEqual([...mine], [...m]);
});

test('the two angles of the sun and its direction convert both ways', () => {
  for (const [phase, azimuth] of [[0.2, 0.3], [EARTH_ANGLE, 55 * DEG], [1.4, -2.5], [3, 3.1]]) {
    const back = sunAngles(sunDirection(phase, azimuth));
    close(back.phase, phase, 1e-12);
    close(back.azimuth, azimuth, 1e-12);
  }
});

test('the sun stands over one place on Earth, and that place can be read back from where the camera sees it', () => {
  const lon = 76 * DEG;
  const lat = 21 * DEG;
  for (const [sunLat, sunLon] of [[0, 0], [23.44, -120], [-18, 76], [10, 179]]) {
    const v = sunFromOverhead(sunLat * DEG, sunLon * DEG, lon, lat);
    close(dot(v, v), 1, 1e-12, 'a direction has length 1');
    const back = overheadFromSun(v, lon, lat);
    close(back.lat / DEG, sunLat, 1e-9);
    close(back.lon / DEG, sunLon, 1e-9);
  }
  // Overhead where the camera is, the sun is exactly behind the camera: a full Earth.
  const behindCamera = sunFromOverhead(lat, lon, lon, lat);
  close(behindCamera[2], 1, 1e-12);
});

test('through a day the sun goes once round Earth’s axis, at the latitude its season gives it', () => {
  const lat = 30 * DEG;
  const decl = -20 * DEG;
  // Midnight under the camera: behind the planet, off the middle of the disc by lat + decl.
  const midnight = sunAtHour(0, lat, decl);
  close(midnight[0], 0, 1e-12);
  close(Math.acos(-midnight[2]), Math.abs(lat + decl), 1e-12);
  // Noon: behind the camera, lighting the whole disc.
  assert.ok(sunAtHour(Math.PI, lat, decl)[2] > 0.6, 'at noon the sun is on the camera’s side');
  // It leaves to the right in the morning and comes back from the left in the evening.
  assert.ok(sunAtHour(6 * 15 * DEG, lat, decl)[0] > 0.9, 'at six in the morning it is far to the right');
  assert.ok(sunAtHour(18 * 15 * DEG, lat, decl)[0] < -0.9, 'at six in the evening it is far to the left');
  // All day it keeps the same angle to Earth's axis, which the camera sees tilted by its latitude.
  const axis = [0, Math.cos(lat), Math.sin(lat)];
  for (let hour = 0; hour < 2 * Math.PI; hour += 0.37) {
    close(dot(sunAtHour(hour, lat, decl), axis), Math.sin(decl), 1e-12);
    const back = hourFromSun(sunAtHour(hour, lat, decl), lat);
    close(back.hour, hour, 1e-9);
    close(back.decl, decl, 1e-9);
  }
  // The evening mirrors the morning: the same height, on the other side.
  const morning = sunAtHour(1.1, lat, decl);
  const evening = sunAtHour(-1.1, lat, decl);
  close(evening[0], -morning[0], 1e-12);
  close(evening[1], morning[1], 1e-12);
  close(evening[2], morning[2], 1e-12);
  assert.ok(AXIAL_TILT > 23.4 * DEG && AXIAL_TILT < 23.5 * DEG, 'the sun never stands further from the equator than Earth is tilted');
});

test('seen from geostationary orbit, Earth is 17.4° across and the sun 3% of that', () => {
  close(CAMERA_DISTANCE, 6.618, 1e-3);
  close((2 * EARTH_ANGLE) / DEG, 17.4, 0.05);
  close(SUN_RADIUS, 0.031, 5e-4);
});

test('the sun touches the limb exactly where it is sunrise on the ground', () => {
  for (const azimuth of [0, 55 * DEG, 200 * DEG]) {
    const sun = sunDirection(EARTH_ANGLE, azimuth);
    const seen = sunOnScreen(sun);
    close(Math.hypot(seen.x, seen.y), 1, 1e-9, 'its centre is on the limb');
    close(Math.atan2(seen.y, seen.x), Math.atan2(Math.sin(azimuth), Math.cos(azimuth)), 1e-9, 'at the azimuth asked for');
    close(seen.visible, 0.5, 1e-9, 'half of its disc shows');
    // The point of the limb it stands behind sees it exactly on the horizon.
    const limbPoint = [(CAMERA_K / CAMERA_DISTANCE) * Math.cos(azimuth), (CAMERA_K / CAMERA_DISTANCE) * Math.sin(azimuth), LIMB_Z];
    close(dot(limbPoint, sun), 0, 1e-12);
  }
  close(phaseAtLimbDistance(1), EARTH_ANGLE, 1e-12);
});

test('the sun is hidden behind the planet, rises over the limb, and leaves the picture when it comes round to the front', () => {
  assert.equal(sunOnScreen(sunDirection(0, 1)).visible, 0, 'exactly behind Earth: not a sliver');
  assert.equal(sunOnScreen(sunDirection(phaseAtLimbDistance(1 - SUN_RADIUS), 1)).visible, 0, 'its upper edge just reaches the limb');
  assert.equal(sunOnScreen(sunDirection(phaseAtLimbDistance(1 + SUN_RADIUS), 1)).visible, 1, 'its lower edge just clears the limb');
  let previous = -1;
  for (let rho = 1 - SUN_RADIUS; rho <= 1 + SUN_RADIUS; rho += SUN_RADIUS / 8) {
    const { visible } = sunOnScreen(sunDirection(phaseAtLimbDistance(rho), 0.3));
    assert.ok(visible >= previous, 'more of it shows as it rises');
    previous = visible;
  }
  assert.equal(sunOnScreen(sunDirection(100 * DEG, 0.3)).inFrame, false, 'beside the camera: not in the picture');
  assert.equal(sunOnScreen(sunDirection(Math.PI, 0)).inFrame, false, 'behind the camera');
});

test('light that grazes the ground is red; light that clears the air is white', () => {
  const [r, g, b] = grazingLight(1);
  assert.ok(r > g && g > b, 'red survives best, blue least');
  assert.ok(r > 4 * b, 'by a wide margin');
  for (const channel of grazingLight(1 + AIR.top)) assert.ok(channel > 0.97);
  assert.deepEqual(grazingLight(0.99), [0, 0, 0], 'the ground blocks it');
  // A sun low on the limb is redder than one that has cleared the air.
  const low = sunOnScreen(sunDirection(phaseAtLimbDistance(1), 0)).tint;
  const high = sunOnScreen(sunDirection(phaseAtLimbDistance(1.15), 0)).tint;
  assert.ok(low[2] / low[0] < high[2] / high[0]);
});

test('air drawn thinner reddens grazing light more, and leaves light that clears it alone', () => {
  // The same amount of air in a shallower layer: a line along the ground crosses more of it.
  const globe = grazingLight(1, 1);
  const horizon = grazingLight(1, 0.2);
  for (let i = 0; i < 3; i++) assert.ok(horizon[i] < globe[i]);
  assert.ok(horizon[2] / horizon[0] < globe[2] / globe[0], 'and it is redder');
  // Above the thinner shell nothing is lost, where the deeper one would still tint the light.
  const height = 1 + AIR.top * 0.2;
  for (const channel of grazingLight(height, 0.2)) assert.ok(channel > 0.97);
  assert.ok(grazingLight(height, 1)[2] < 0.8);
  // The sun's own tint follows the depth it is given: half of its disc stands above the limb,
  // and that half clears a thin layer where a deep one still reddens it.
  const sun = sunDirection(phaseAtLimbDistance(1), 0);
  assert.deepEqual(sunOnScreen(sun).tint, sunOnScreen(sun, 1).tint, 'a whole globe is the default');
  assert.ok(sunOnScreen(sun, 0.2).tint[2] > sunOnScreen(sun, 1).tint[2]);
});

test('twilight along the limb: the sun is lower the further round the limb you look', () => {
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (const phase of [EARTH_ANGLE, phaseAtLimbDistance(0.9), 20 * DEG]) {
    for (const azimuth of [0, 70 * DEG]) {
      const sun = sunDirection(phase, azimuth);
      let previous = Infinity;
      for (const around of [0, 20 * DEG, 45 * DEG, 90 * DEG, 150 * DEG]) {
        // The limb point itself, straight from the geometry of the camera.
        const at = azimuth + around;
        const limbPoint = [(CAMERA_K / CAMERA_DISTANCE) * Math.cos(at), (CAMERA_K / CAMERA_DISTANCE) * Math.sin(at), LIMB_Z];
        const elevation = sunElevationAtLimb(phase, around);
        close(elevation, dot3(limbPoint, sun), 1e-12);
        assert.ok(elevation < previous);
        previous = elevation;
        // And back again, wherever the limb can give that elevation.
        close(limbAngleForSunElevation(phase, elevation), around, 1e-7);
      }
    }
  }
  close(sunElevationAtLimb(EARTH_ANGLE, 0), 0, 1e-12, 'a sun on the limb is rising at the point it stands behind');
  assert.ok(sunElevationAtLimb(phaseAtLimbDistance(0.9), 0) < 0, 'a sun inside the limb has not risen anywhere along it');
  // Asking for more than the limb can give is clamped, not NaN.
  assert.equal(limbAngleForSunElevation(phaseAtLimbDistance(0.9), 0.5), 0);
  assert.equal(limbAngleForSunElevation(phaseAtLimbDistance(0.9), -0.9), Math.PI);
});

test('the shaders are built from the same numbers', () => {
  for (const gradients of [true, false]) {
    for (const clouds of [true, false]) {
      const source = orbitShader({ gradients, clouds });
      assert.ok(source.includes(`CAM_D = ${CAMERA_DISTANCE.toPrecision(9)}`));
      assert.ok(source.includes(`CAM_K = ${CAMERA_K.toPrecision(9)}`));
      assert.ok(source.includes(`HR_1 = ${AIR.rayleighHeight.toPrecision(9)}`));
      assert.ok(source.includes(`HM_1 = ${AIR.mieHeight.toPrecision(9)}`));
      assert.ok(!/undefined|NaN|\$\{/.test(source), 'nothing was left unfilled');
      assert.equal(source.includes('#define CLOUDS'), clouds);
      assert.equal(source.includes('texture2DGradEXT'), gradients);
    }
  }
});
