/**
 * Planet Earth as seen from orbit, drawn by one WebGL fragment shader.
 *
 * The picture is a small simulation rather than a painting: a camera at geostationary
 * distance, a sun in a known direction, and air that scatters its light (orbit.js and
 * orbitGLSL.js). Put the sun in front of the camera and you get the blue marble; slide it
 * behind the planet and the same arithmetic gives the night side with its cities, the ring of
 * lit air around the limb, and the sun breaking over it.
 *
 *   start(canvas) returns { live, software, set, stop }
 *
 *   set({ x, y, r })          where the disc is, in CSS pixels, and the radius of its limb
 *   set({ lon, lat })         the point of Earth under the camera, in radians; it glides there
 *   set({ sunPhase, sunAz })  where the sun is (see sunDirection in orbit.js). The sphere never moves the sun
 *                             itself: whoever places it decides what time it is (home/sun.js keeps that clock)
 *   set({ alpha, dim })       overall opacity, and the loader's dim blue state
 *   set({ glare, streak, air, city, moon })  strength of the lens glare and the angle of its streak, the glow of the
 *                             air, the city lights and the moonlight
 *   set({ airDepth })         how deep the layers of air are drawn: 1 on a globe, less on a horizon seen close
 *   set({ live })             1: it moves by itself (stars twinkle, clouds drift); 0: a still picture behind a page,
 *                             drawn again only when set() changes something or Earth is gliding to a new place
 *
 * The camera stays above the place it is given, as a satellite in geostationary orbit stays above
 * one meridian: Earth does not turn in the picture. A day shows as the sun going round instead.
 *
 * How often it draws:
 *   - nothing while it is invisible or the tab is hidden
 *   - on a graphics card, every frame up to about 75 a second, at up to twice the CSS
 *     resolution; if frames start arriving late it lowers the resolution once
 *   - under "reduce motion", only when something set() changes
 *   - without a graphics card, also only on a change, with a fixed budget of pixels
 *     (glEarth.js), and changes that follow each other closely are drawn as one: there a
 *     frame takes the processor long enough to hold the page up
 * Everything it allocates on the card is released by stop().
 */

import { bindMapSamplers, earthMaps, hasGradients, isSoftwareRenderer, pixelScale, program, uniforms } from './glEarth.js';
import { DEG, SUN_RADIUS, sunDirection, sunOnScreen, viewToEarthMatrix } from './orbit.js';
import { orbitShader } from './orbitGLSL.js';

const VERTEX = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';

/** Without a graphics card: the least time, in milliseconds, between two frames. */
const SOFTWARE_GAP = 280;

/**
 * How fast the clouds drift east over the ground, in radians a second. The home page runs a day
 * in about two minutes (home/sun.js), some 750 times its real speed; at that speed a jet
 * stream of 50 m/s covers this much of an Earth 6 371 km in radius.
 */
const CLOUD_DRIFT = 0.006;

const MAIN = `
uniform float uAlpha;

void main() {
  vec2 px = gl_FragCoord.xy;
  vec4 view = orbitView(px);
  vec3 rgb = rollOff(view.rgb + lensGlare(px));
  // The canvas is laid over the page with premultiplied alpha: light may not exceed coverage.
  float cover = clamp(max(view.a, max3(rgb)), 0.0, 1.0);
  float k = uAlpha * (1.0 - uLook.y * 0.16);
  gl_FragColor = vec4(rgb * k, cover * k);
}`;

const UNIFORMS = [
  'uOrb',
  'uTime',
  'uToEarth',
  'uCloudShift',
  'uSun',
  'uSunDisc',
  'uSunTint',
  'uGlare',
  'uLook',
  'uGlow',
  'uAir',
  'uAlpha',
  'uDay',
  'uNight',
  'uAux',
  'uClouds',
];

/** Until it is told otherwise: full daylight from the upper right, the sun behind the camera's right shoulder. */
const DAY_SUN = { phase: 148 * DEG, azimuth: 27.5 * DEG };

/** Without WebGL: a still Earth-toned disc made of CSS gradients, placed with the same set() call. */
function startFallback(canvas) {
  canvas.dataset.fallback = 'true';
  return {
    live: false,
    software: true,
    set({ x, y, r, clip = -1, alpha = 1 }) {
      canvas.style.setProperty('--x', `${x}px`);
      canvas.style.setProperty('--y', `${y}px`);
      canvas.style.setProperty('--r', `${r}px`);
      canvas.style.setProperty('--cut', clip < 0 ? '0px' : `${Math.max(0, clip)}px`);
      canvas.style.opacity = String(alpha);
    },
    stop() {},
  };
}

export function start(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return startFallback(canvas);

  const gradients = hasGradients(gl);
  let linked = program(gl, VERTEX, orbitShader({ gradients, clouds: true }) + MAIN);
  if (!linked && gradients) linked = program(gl, VERTEX, orbitShader({ gradients: false, clouds: true }) + MAIN);
  if (!linked) return startFallback(canvas);
  gl.useProgram(linked);

  // One triangle that covers the whole canvas.
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(linked, 'p');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uniform = uniforms(gl, linked, UNIFORMS);
  bindMapSamplers(gl, uniform);

  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  const software = isSoftwareRenderer(renderer);
  const still = software || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // `clip` only matters to the CSS fallback; it is kept here so set() treats a change to it as a change.
  const view = {
    x: 0,
    y: 0,
    r: 0,
    clip: -1,
    alpha: 0,
    dim: 0,
    lon: -0.98,
    lat: 0.42,
    instant: false,
    sunPhase: DAY_SUN.phase,
    sunAz: DAY_SUN.azimuth,
    glare: 1,
    streak: null, // the angle of the glare's streak; null lays it along the limb, round the planet from the sun
    air: 1,
    airDepth: 1,
    city: 1,
    moon: 1,
    live: 1,
  };
  let smoothLon = view.lon;
  let smoothLat = view.lat;
  const toEarth = new Float32Array(9);
  let dayLoaded = false;
  let texReady = 0;

  let boxW = canvas.clientWidth;
  let boxH = canvas.clientHeight;
  let scale = pixelScale({ software, width: boxW, height: boxH });
  let minGap = 13;
  let frame = 0;
  let last = 0;
  let late = 0;
  let dirty = true;
  let stopped = false;
  const started = performance.now();

  const wake = () => {
    if (!frame && !stopped) frame = requestAnimationFrame(loop);
  };

  const maps = earthMaps(gl, (slot) => {
    if (slot === 'day') {
      dayLoaded = true;
      if (still) texReady = 1;
    }
    dirty = true;
    wake();
  });

  const fit = () => {
    // Without a graphics card the number of pixels is fixed, so the scale follows the size of the box.
    if (software) scale = pixelScale({ software, width: boxW, height: boxH });
    const width = Math.max(1, Math.round(boxW * scale));
    const height = Math.max(1, Math.round(boxH * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
  };

  let lastDrawTime = started;

  const draw = (now) => {
    fit();
    const dt = Math.min(0.1, Math.max(0.001, (now - lastDrawTime) / 1000));
    lastDrawTime = now;
    const seconds = (now - started) / 1000;
    const height = boxH;
    if (still || view.instant) {
      smoothLon = view.lon;
      smoothLat = view.lat;
      if (dayLoaded) texReady = 1;
    } else {
      // Glide the short way round, at a speed that does not depend on the frame rate.
      const k = 1 - Math.exp(-dt * 5.2);
      let dLon = view.lon - smoothLon;
      dLon -= Math.PI * 2 * Math.round(dLon / (Math.PI * 2));
      smoothLon += dLon * k;
      smoothLat += (view.lat - smoothLat) * k;
      if (dayLoaded && texReady < 1) texReady = Math.min(1, texReady + dt * 6);
    }

    viewToEarthMatrix(smoothLon, smoothLat, toEarth);
    const sun = sunDirection(view.sunPhase, view.sunAz);
    const seen = sunOnScreen(sun, view.airDepth);
    // The streak lies along the limb where the sun is, unless it is given an angle of its own.
    const streak = view.streak ?? view.sunAz + Math.PI / 2;

    gl.uniform3f(uniform.uOrb, view.x * scale, (height - view.y) * scale, Math.max(1, view.r * scale));
    gl.uniform1f(uniform.uTime, seconds);
    gl.uniformMatrix3fv(uniform.uToEarth, false, toEarth);
    gl.uniform1f(uniform.uCloudShift, still || !view.live ? 0 : (seconds * CLOUD_DRIFT) / (Math.PI * 2));
    gl.uniform3f(uniform.uSun, sun[0], sun[1], sun[2]);
    gl.uniform4f(uniform.uSunDisc, seen.x, seen.y, SUN_RADIUS, seen.inFrame ? seen.visible : 0);
    gl.uniform3f(uniform.uSunTint, seen.tint[0], seen.tint[1], seen.tint[2]);
    // The glare belongs to the lens, not the planet: its size follows the picture.
    gl.uniform4f(uniform.uGlare, 0.44 * Math.min(canvas.width, canvas.height), view.glare, Math.cos(streak), Math.sin(streak));
    gl.uniform4f(uniform.uLook, texReady, view.dim, view.city, view.moon);
    gl.uniform3f(uniform.uGlow, 0.05, 0.15, 0.115);
    gl.uniform2f(uniform.uAir, view.air, view.airDepth);
    gl.uniform1f(uniform.uAlpha, view.alpha);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const loop = (now) => {
    frame = 0;
    if (stopped || document.hidden) return;
    const settling =
      !still && (Math.abs(view.lon - smoothLon) > 0.002 || Math.abs(view.lat - smoothLat) > 0.002 || (dayLoaded && texReady < 0.999));
    const visible = view.alpha > 0.002;
    // Nothing moves by itself under software rendering, with reduced motion, or in a still picture.
    const idle = still || !view.live;
    if (!dirty && (!visible || (idle && !settling))) return;
    const gap = now - last;
    // Without a graphics card the page stands still while a frame is computed. What changes in
    // quick succession (a scroll, maps arriving one after another) is drawn as one frame, a moment later.
    if (software && last && gap < SOFTWARE_GAP) {
      frame = requestAnimationFrame(loop);
      return;
    }
    if (dirty || gap >= minGap) {
      // A still picture is drawn seldom by design: a long gap there is not a slow graphics card.
      late = last && gap > 55 && !idle ? late + 1 : Math.max(0, late - 1);
      if (late > 8 && scale > 0.85) {
        scale = Math.max(0.85, scale * 0.82);
        minGap = 28;
        late = 0;
      }
      draw(now);
      last = now;
      dirty = false;
    }
    if (visible && (!idle || settling)) frame = requestAnimationFrame(loop);
  };

  const syncBox = () => {
    boxW = canvas.clientWidth;
    boxH = canvas.clientHeight;
  };
  const onResize = () => {
    syncBox();
    dirty = true;
    wake();
  };
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(([entry]) => {
    if (entry) {
      boxW = entry.contentRect.width;
      boxH = entry.contentRect.height;
    } else {
      syncBox();
    }
    dirty = true;
    wake();
  }) : null;
  ro?.observe(canvas);
  const onContextLost = (e) => {
    e.preventDefault();
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const onContextRestored = () => {
    maps.restore();
    dirty = true;
    wake();
  };
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onResize);
  canvas.addEventListener?.('webglcontextlost', onContextLost);
  canvas.addEventListener?.('webglcontextrestored', onContextRestored);

  return {
    live: true,
    software,
    set(values) {
      let changed = false;
      for (const key of Object.keys(values)) {
        if (key in view && view[key] !== values[key]) {
          view[key] = values[key];
          changed = true;
        }
      }
      if (!changed) return;
      if (values.sync && !stopped && !document.hidden && view.alpha > 0.002) {
        const now = performance.now();
        draw(now);
        last = now;
        dirty = false;
        if (!still && !frame) frame = requestAnimationFrame(loop);
        return;
      }
      dirty = true;
      wake();
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onResize);
      canvas.removeEventListener?.('webglcontextlost', onContextLost);
      canvas.removeEventListener?.('webglcontextrestored', onContextRestored);
      maps.dispose();
      gl.deleteBuffer(buffer);
      gl.deleteProgram(linked);
    },
  };
}
