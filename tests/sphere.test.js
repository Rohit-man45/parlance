import assert from 'node:assert/strict';
import { test } from 'node:test';

/**
 * The sphere's drawing loop, run against a stand-in for WebGL and for the
 * browser's animation frames. What is being pinned down: how often it draws.
 * The home page calls set() on every animation frame, so a call that changes
 * nothing must not cause a redraw (it once did, which kept a computer without
 * a graphics card at full load for as long as the page was open).
 */

function fakeBrowser({ renderer, reduceMotion, width = 800, height = 600, density = 1 }) {
  const frames = [];
  let draws = 0;
  let orb = null; // the last disc handed to the shader: [x, y, radius] in canvas pixels
  const gl = new Proxy(
    {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      COMPILE_STATUS: 3,
      LINK_STATUS: 4,
      createShader: () => ({}),
      createProgram: () => ({}),
      createBuffer: () => ({}),
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getAttribLocation: () => 0,
      getUniformLocation: (_program, name) => name,
      getExtension: (name) => (name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 37446 } : null),
      getParameter: () => renderer,
      uniform3f: (name, x, y, z) => {
        if (name === 'uOrb') orb = [x, y, z];
      },
      drawArrays: () => {
        draws += 1;
      },
    },
    { get: (target, key) => target[key] ?? (() => {}) }, // every other WebGL call does nothing
  );
  const canvas = { clientWidth: width, clientHeight: height, width: 0, height: 0, dataset: {}, getContext: () => gl };

  globalThis.window = { devicePixelRatio: density, matchMedia: () => ({ matches: reduceMotion }), addEventListener() {}, removeEventListener() {} };
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  globalThis.requestAnimationFrame = (callback) => frames.push(callback);
  globalThis.cancelAnimationFrame = () => {};

  let now = 1000;
  /** Lets `count` animation frames pass, `ms` apart, and returns how many of them drew. */
  const run = (count, ms, eachFrame) => {
    const before = draws;
    for (let i = 0; i < count; i++) {
      now += ms;
      eachFrame?.();
      frames.splice(0).forEach((callback) => callback(now));
    }
    return draws - before;
  };
  return { canvas, run, orb: () => orb };
}

const PLACE = { x: 400, y: 300, r: 200, clip: -1, alpha: 1, dim: 0 };

test('sphere, reduce motion: draws when it is placed, then only when something changes', async () => {
  const { canvas, run } = fakeBrowser({ renderer: 'ANGLE (NVIDIA GeForce)', reduceMotion: true });
  const { start } = await import('../src/components/sphereGL.js');
  const sphere = start(canvas);

  sphere.set(PLACE);
  assert.equal(run(1, 16.7), 1, 'placed: one draw');
  assert.equal(run(120, 16.7, () => sphere.set({ ...PLACE })), 0, 'the same values on every frame: no draw at all');
  sphere.set({ ...PLACE, r: 210 });
  assert.equal(run(5, 16.7), 1, 'a new size: exactly one draw');
  sphere.stop();
});

test('sphere, software rendering: also still, even when motion is allowed', async () => {
  const { canvas, run } = fakeBrowser({ renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))', reduceMotion: false });
  const { start } = await import('../src/components/sphereGL.js');
  const sphere = start(canvas);

  sphere.set(PLACE);
  run(1, 16.7);
  assert.equal(run(120, 16.7, () => sphere.set({ ...PLACE })), 0);
  sphere.stop();
});

test('sphere, graphics card: the clouds keep moving, every frame at 60 Hz and never above about 75 a second', async () => {
  const { canvas, run } = fakeBrowser({ renderer: 'ANGLE (NVIDIA GeForce)', reduceMotion: false });
  const { start } = await import('../src/components/sphereGL.js');
  const sphere = start(canvas);

  sphere.set(PLACE);
  run(1, 16.7);
  const perFrame = () => sphere.set({ ...PLACE }); // what the home page does
  assert.equal(run(60, 1000 / 60, perFrame), 60, '60 Hz screen: every frame');
  assert.equal(run(120, 1000 / 120, perFrame), 60, '120 Hz screen: every second frame');
  assert.equal(run(144, 1000 / 144, perFrame), 72, '144 Hz screen: every second frame');
  assert.equal(run(240, 1000 / 240, perFrame), 60, '240 Hz screen: every fourth frame');

  sphere.set({ ...PLACE, alpha: 0 });
  run(1, 16.7);
  assert.equal(run(60, 16.7, () => sphere.set({ ...PLACE, alpha: 0 })), 0, 'invisible: nothing is drawn');
  sphere.stop();
});

const SWIFTSHADER = 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))';

test('sphere, software rendering: a full window is drawn with a fixed budget of pixels, a graphics card uses the whole screen', async () => {
  const { start } = await import('../src/components/sphereGL.js');
  const { SOFTWARE_PIXELS } = await import('../src/components/glEarth.js');

  const soft = fakeBrowser({ renderer: SWIFTSHADER, reduceMotion: false, width: 1920, height: 1080, density: 2 });
  const slow = start(soft.canvas);
  slow.set({ ...PLACE, x: 960, y: 540, r: 400 });
  soft.run(1, 16.7);
  const pixels = soft.canvas.width * soft.canvas.height;
  assert.ok(pixels <= SOFTWARE_PIXELS * 1.01 && pixels >= SOFTWARE_PIXELS * 0.97, `software canvas has ${pixels} pixels`);
  // The disc is placed in canvas pixels: it has to shrink with the canvas, or it would be drawn off-centre.
  assert.ok(Math.abs(soft.orb()[2] / soft.canvas.width - 400 / 1920) < 1e-3, 'the disc keeps its share of the picture');
  slow.stop();

  const card = fakeBrowser({ renderer: 'ANGLE (NVIDIA GeForce)', reduceMotion: false, width: 1920, height: 1080, density: 2 });
  const fast = start(card.canvas);
  fast.set({ ...PLACE, x: 960, y: 540, r: 400 });
  card.run(1, 16.7);
  assert.deepEqual([card.canvas.width, card.canvas.height], [3840, 2160]);
  fast.stop();

  const phone = fakeBrowser({ renderer: SWIFTSHADER, reduceMotion: false, width: 200, height: 200, density: 2 });
  const small = start(phone.canvas);
  small.set({ ...PLACE, x: 100, y: 100, r: 80 });
  phone.run(1, 16.7);
  assert.deepEqual([phone.canvas.width, phone.canvas.height], [400, 400], 'a small box is within the budget at full density');
  small.stop();
});

test('sphere, software rendering: changes that follow each other closely are drawn as one, and the last one always is', async () => {
  const { canvas, run, orb } = fakeBrowser({ renderer: SWIFTSHADER, reduceMotion: false });
  const { start } = await import('../src/components/sphereGL.js');
  const sphere = start(canvas);

  sphere.set(PLACE);
  assert.equal(run(1, 16.7), 1, 'placed: drawn at once');

  // Half a second of scrolling: a new size on each of 30 frames.
  let r = PLACE.r;
  const during = run(30, 16.7, () => sphere.set({ ...PLACE, r: (r += 3) }));
  assert.ok(during >= 1 && during <= 2, `30 changes in half a second took ${during} frames`);

  // Then nothing changes: what is still owed is drawn once, and after that nothing.
  const after = run(30, 16.7);
  assert.ok(after <= 1, `${after} frames after the last change`);
  assert.equal(run(120, 16.7), 0, 'settled: no more frames');
  assert.ok(Math.abs(orb()[2] / canvas.width - r / 800) < 1e-3, 'the picture shows the last size it was given');
  sphere.stop();
});
