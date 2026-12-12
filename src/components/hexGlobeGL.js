/**
 * The Explore globe: Earth from orbit by night, with every country drawn as a field of hexagons
 * standing just above the ground.
 *
 * This is an atlas, not a sky: there is no sun in it. The sun stands exactly behind the planet,
 * where it never shows, whichever way the globe is turned. What is left is the night side as
 * the home page draws it (the same camera and air, orbitGLSL.js): the cities, moonlit ground,
 * and one thin blue line of lit air round the whole limb.
 *
 * Three passes into one canvas:
 *   1. the planet, its air and the stars
 *   2. 6,167 hexagons, one colour per country (src/assets/hexWorld.js, from Natural Earth).
 *      Choosing a language raises the countries that speak it and lets the rest sink back
 *      to a faint grid, so the real planet shows through
 *   3. arcs between the cities of the chosen language
 *
 *   startHexGlobe(canvas) returns { live, still, set, pick, stop }
 *     still                             true when frames are expensive (no graphics card) or motion is unwanted
 *     set({ x, y, r, lon, lat })        where the globe is (CSS pixels) and what is under the camera (radians)
 *     set({ lang, accent, hubs, activeHub, hoverCountry })
 *     pick(clientX, clientY)            the country under a point of the screen, or null
 */

import { HEX_COUNTRIES, HEX_LANG_BITS, decodeHexCells } from '../assets/hexWorld.js';
import { bindMapSamplers, earthMaps, hasGradients, isSoftwareRenderer, pixelScale, program, uniforms } from './glEarth.js';
import { CAMERA_DISTANCE, CAMERA_K, DEG, LIMB_Z, SUN_RADIUS, toEarth, unproject, viewToEarthMatrix } from './orbit.js';
import { orbitShader } from './orbitGLSL.js';

const glsl = (n) => Number(n).toPrecision(9);

/** The sun, in view space: exactly behind the planet. */
const SUN = [0, 0, -1];

const QUAD_VS = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';

/* ---------- pass 1: the planet ---------- */

const PLANET_MAIN = `
uniform vec3 uRim;   // the colour of the light round the edge of the globe

void main() {
  vec4 view = orbitView(gl_FragCoord.xy);
  // This canvas is opaque, so space itself has to be painted: almost black, a little blue.
  vec3 space = vec3(0.004, 0.006, 0.018);
  vec3 rgb = space * (1.0 - view.a) + view.rgb;

  // With no sun in the picture nothing lights the air, so the globe is edged the way an atlas
  // draws it: one thin bright line on the limb, a soft halo outside it and a little light inside.
  float d = length((gl_FragCoord.xy - uOrb.xy) / uOrb.z);
  float pixel = 1.0 / uOrb.z;
  float line = exp(-pow((d - 1.0) / (1.5 * pixel), 2.0));
  float halo = d > 1.0 ? exp(-(d - 1.0) * 30.0) * 0.40 + exp(-(d - 1.0) * 7.0) * 0.09 : 0.0;
  float inner = d <= 1.0 ? exp(-(1.0 - d) * 20.0) * 0.24 : 0.0;
  rgb += uRim * (line * 0.85 + halo + inner);

  gl_FragColor = vec4(rollOff(rgb), 1.0);
}`;

/* ---------- pass 2: the hexagons ---------- */

// The same camera as orbit.js: a point at view-space p lands at p.xy * CAM_K / (CAM_D - p.z) limb radii from the centre.
const CAMERA_GLSL = `
const float CAM_D = ${glsl(CAMERA_DISTANCE)};
const float CAM_K = ${glsl(CAMERA_K)};
const float LIMB_Z = ${glsl(LIMB_Z)};

uniform vec2 uViewport;  // CSS width and height of the canvas
uniform vec3 uOrbCss;    // centre of the disc (CSS pixels, y down) and the radius of the limb
uniform float uLon;
uniform float uLat;

vec3 toView(vec3 e) {
  float cg = cos(uLon);
  float sg = sin(uLon);
  vec3 p = vec3(e.x * cg - e.z * sg, e.y, e.x * sg + e.z * cg);
  float cl = cos(uLat);
  float sl = sin(uLat);
  return vec3(p.x, p.y * cl - p.z * sl, p.y * sl + p.z * cl);
}

// Limb radii from the centre of the disc, y up.
vec2 onScreen(vec3 v) {
  return v.xy * (CAM_K / (CAM_D - v.z));
}

vec4 clipSpace(vec2 q, float depth) {
  vec2 css = vec2(uOrbCss.x + q.x * uOrbCss.z, uOrbCss.y - q.y * uOrbCss.z);
  return vec4(css.x / uViewport.x * 2.0 - 1.0, 1.0 - css.y / uViewport.y * 2.0, depth, 1.0);
}
`;

const HEX_VS = `
precision highp float;

attribute vec3 aCenter;
attribute vec3 aOffset;
attribute vec3 aColor;
attribute vec2 aMeta;    // x = country, y = which of the eight languages it speaks (one bit each)
${CAMERA_GLSL}
uniform float uLangBit;       // the bit of the chosen language; 0 while every country is shown
uniform float uFocus;         // 0 = every country in its own colour, 1 = one language picked out
uniform float uHoverCountry;  // -1 when the pointer is over none
uniform vec3 uAccent;
uniform vec3 uSun;            // direction of the sun, view space

varying vec3 vColor;
varying float vAlpha;
varying float vEdge;

void main() {
  vec3 centre = toView(aCenter);

  // Over the horizon: nothing to draw.
  if (centre.z < LIMB_Z - 0.02) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAlpha = 0.0;
    vColor = vec3(0.0);
    vEdge = 0.0;
    return;
  }

  float speaks = uLangBit < 0.5 ? 1.0 : floor(mod(floor((aMeta.y + 0.1) / uLangBit), 2.0));
  float hover = 1.0 - step(0.5, abs(aMeta.x - uHoverCountry));

  // Countries that speak the language stand up; the rest shrink to a grid of dots.
  float lift = 1.003 + uFocus * speaks * 0.011 + hover * 0.014;
  float size = mix(1.0, mix(0.56, 1.05, speaks), uFocus) + hover * 0.14;
  vec3 v = toView(aCenter * lift + aOffset * size);
  vec2 q = onScreen(v);
  gl_Position = clipSpace(q, -v.z * 0.5);

  // Lit as the moonlit ground is, by a full moon opposite the sun and so behind the camera:
  // brightest in the middle of the disc, and the tiles glow a little by themselves.
  float moonUp = max(-dot(centre, uSun), 0.0);
  float shade = 0.74 + 0.30 * pow(moonUp, 0.6);
  float horizon = smoothstep(LIMB_Z - 0.01, LIMB_Z + 0.14, centre.z);

  vec3 everyone = aColor * shade;
  vec3 chosen = mix(aColor, uAccent, 0.44) * (shade * 1.18 + 0.08);
  vec3 others = mix(vec3(0.34, 0.44, 0.64), aColor, 0.20) * 0.62;
  vec3 col = mix(everyone, mix(others, chosen, speaks), uFocus);

  if (hover > 0.5) col = mix(col, vec3(1.0), 0.34) * 1.18;

  float alpha = mix(0.96, mix(0.26, 0.98, speaks), uFocus);
  vColor = col;
  vAlpha = horizon * max(alpha, hover * 0.96);
  vEdge = length(aOffset) > 0.0001 ? 1.0 : 0.0;
}
`;

const HEX_FS = `
precision highp float;

varying vec3 vColor;
varying float vAlpha;
varying float vEdge;

void main() {
  if (vAlpha < 0.02) discard;
  // A little brighter in the middle of each tile than at its rim.
  gl_FragColor = vec4(vColor * (1.07 - vEdge * 0.13), vAlpha);
}
`;

/* ---------- pass 3: arcs between cities ---------- */

// An arc is a ribbon a few pixels wide that always faces the camera: each point of the line
// is sent twice, and the two copies are pushed apart across the direction the line runs on screen.
const ARC_VS = `
precision highp float;

attribute vec3 aPos;
attribute vec3 aNext;    // the next point along the arc, for its direction on screen
attribute vec2 aMeta;    // x = how far along the arc (0 to 1), y = which side of the line (-1 or 1)
${CAMERA_GLSL}
uniform float uWidth;    // half the width of the ribbon, in CSS pixels

varying float vProg;
varying float vSide;
varying float vVis;

void main() {
  vec3 v = toView(aPos);
  vec2 here = onScreen(v) * uOrbCss.z;
  vec2 ahead = onScreen(toView(aNext)) * uOrbCss.z;
  vec2 along = ahead - here;
  float len = length(along);
  along = len > 0.0001 ? along / len : vec2(1.0, 0.0);
  vec2 q = (here + vec2(-along.y, along.x) * (aMeta.y * uWidth)) / uOrbCss.z;
  gl_Position = clipSpace(q, -v.z * 0.5 - 0.01);
  vProg = aMeta.x;
  vSide = aMeta.y;
  // An arc dips out of sight as it goes round the back of the planet.
  vVis = smoothstep(LIMB_Z - 0.10, LIMB_Z + 0.16, v.z);
}
`;

const ARC_FS = `
precision highp float;

uniform vec3 uAccent;
uniform float uTime;

varying float vProg;
varying float vSide;
varying float vVis;

void main() {
  if (vVis < 0.02) discard;
  // Brightest along the middle of the ribbon, fading to nothing at its edges.
  float line = exp(-vSide * vSide * 5.5);
  float core = exp(-vSide * vSide * 38.0);
  // Light travels along the arc from the chosen city to the others.
  float pulse = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(vProg * 14.0 - uTime * 2.4), 3.0);
  float ends = sin(vProg * 3.14159265);
  vec3 col = mix(uAccent, vec3(1.0), pulse * 0.42 + core * 0.34);
  gl_FragColor = vec4(col, vVis * ends * line * (0.34 + 0.50 * pulse));
}
`;

/** Every shader source, for the compile check in development. */
export const SHADERS = { QUAD_VS, PLANET_MAIN, HEX_VS, HEX_FS, ARC_VS, ARC_FS };

const ORBIT_UNIFORMS = ['uOrb', 'uTime', 'uToEarth', 'uCloudShift', 'uSun', 'uSunDisc', 'uSunTint', 'uGlare', 'uLook', 'uGlow', 'uAir', 'uDay', 'uNight', 'uAux', 'uClouds'];
const CAMERA_UNIFORMS = ['uViewport', 'uOrbCss', 'uLon', 'uLat'];

/* ---------- geometry ---------- */

/** The hexagons as one vertex buffer, plus their centres for finding the country under the pointer. Built once. */
let cachedGeometry = null;
function getHexGeometry() {
  if (cachedGeometry) return cachedGeometry;
  const packed = decodeHexCells();
  const count = packed.length / 3;
  // 6 triangles x 3 vertices x 11 numbers: centre (3), offset from the centre (3), colour (3), country, languages
  const FLOATS = 11;
  const verts = new Float32Array(count * 18 * FLOATS);
  const pickPos = new Float32Array(count * 3);
  const pickCountry = new Int16Array(count);

  const hexR = 0.00945; // leaves about a fifth of the spacing as a gap between tiles
  const angles = [0, 1, 2, 3, 4, 5].map((k) => (k * Math.PI) / 3 + Math.PI / 6);
  const cosA = angles.map((a) => Math.cos(a) * hexR);
  const sinA = angles.map((a) => Math.sin(a) * hexR);

  let vi = 0;
  for (let i = 0; i < count; i++) {
    const lat = packed[i * 3] * 0.1 * DEG;
    const lon = packed[i * 3 + 1] * 0.1 * DEG;
    const ci = packed[i * 3 + 2];
    const country = HEX_COUNTRIES[ci];
    if (!country) continue;

    const cl = Math.cos(lat);
    const nx = cl * Math.sin(lon);
    const ny = Math.sin(lat);
    const nz = cl * Math.cos(lon);

    pickPos[i * 3] = nx;
    pickPos[i * 3 + 1] = ny;
    pickPos[i * 3 + 2] = nz;
    pickCountry[i] = ci;

    // Two directions along the ground: east, then north = up x east.
    let tx = nz;
    const ty = 0;
    let tz = -nx;
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;
    const bx = ny * tz - nz * ty;
    const by = nz * tx - nx * tz;
    const bz = nx * ty - ny * tx;

    const r = country.rgb[0] / 255;
    const g = country.rgb[1] / 255;
    const b = country.rgb[2] / 255;
    const mask = country.m;

    for (let s = 0; s < 6; s++) {
      const s2 = (s + 1) % 6;
      const corners = [
        [0, 0, 0],
        [tx * cosA[s] + bx * sinA[s], ty * cosA[s] + by * sinA[s], tz * cosA[s] + bz * sinA[s]],
        [tx * cosA[s2] + bx * sinA[s2], ty * cosA[s2] + by * sinA[s2], tz * cosA[s2] + bz * sinA[s2]],
      ];
      for (const [ox, oy, oz] of corners) {
        verts[vi++] = nx;
        verts[vi++] = ny;
        verts[vi++] = nz;
        verts[vi++] = ox;
        verts[vi++] = oy;
        verts[vi++] = oz;
        verts[vi++] = r;
        verts[vi++] = g;
        verts[vi++] = b;
        verts[vi++] = ci;
        verts[vi++] = mask;
      }
    }
  }

  cachedGeometry = { verts, vertexCount: vi / FLOATS, stride: FLOATS * 4, pickPos, pickCountry, hexCount: count };
  return cachedGeometry;
}

/** Numbers per arc vertex: its position (3), the next point along the arc (3), how far along it is, which side of the line. */
const ARC_FLOATS = 8;

/**
 * Arcs from the chosen city to the other cities of the language, lifted off the ground in the
 * middle. Each arc is a strip of triangles: two vertices per point, one for each edge of the ribbon.
 */
function buildArcVertices(hubs, activeIdx = 0) {
  if (!Array.isArray(hubs) || hubs.length < 2) return { data: new Float32Array(0), segments: [] };
  const origin = hubs[activeIdx] || hubs[0];
  const toVec = (h) => {
    const la = h.lat * DEG;
    const lo = h.lon * DEG;
    const cl = Math.cos(la);
    return [cl * Math.sin(lo), Math.sin(la), cl * Math.cos(lo)];
  };
  const o = toVec(origin);
  const steps = 48;
  const out = [];
  const segments = [];

  for (let i = 0; i < hubs.length; i++) {
    if (i === activeIdx) continue;
    const dst = toVec(hubs[i]);
    const dot = Math.max(-0.999, Math.min(0.999, o[0] * dst[0] + o[1] * dst[1] + o[2] * dst[2]));
    const ang = Math.acos(dot);
    if (ang < 0.04) continue;
    // A longer flight climbs higher, but never so high that it stands away from the planet.
    const arcLift = Math.min(0.15, 0.025 + ang * 0.07);
    const sinA = Math.sin(ang);
    const points = [];
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const w0 = Math.sin((1 - t) * ang) / sinA;
      const w1 = Math.sin(t * ang) / sinA;
      const r = 1.012 + Math.sin(t * Math.PI) * arcLift;
      points.push([(o[0] * w0 + dst[0] * w1) * r, (o[1] * w0 + dst[1] * w1) * r, (o[2] * w0 + dst[2] * w1) * r]);
    }
    const first = out.length / ARC_FLOATS;
    for (let k = 0; k <= steps; k++) {
      const here = points[k];
      // The last point has no next one: carry on in the direction it arrived from.
      const next = k < steps ? points[k + 1] : here.map((c, axis) => 2 * c - points[k - 1][axis]);
      for (const side of [-1, 1]) out.push(here[0], here[1], here[2], next[0], next[1], next[2], k / steps, side);
    }
    segments.push([first, (steps + 1) * 2]);
  }
  return { data: new Float32Array(out), segments };
}

const DEAD = { live: false, still: true, set() {}, pick: () => null, stop() {} };

export function startHexGlobe(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: true, depth: true, powerPreference: 'high-performance' });
  if (!gl) return DEAD;

  const gradients = hasGradients(gl);
  let planetProg = program(gl, QUAD_VS, orbitShader({ gradients, clouds: false }) + PLANET_MAIN);
  if (!planetProg && gradients) planetProg = program(gl, QUAD_VS, orbitShader({ gradients: false, clouds: false }) + PLANET_MAIN);
  const hexProg = program(gl, HEX_VS, HEX_FS);
  const arcProg = program(gl, ARC_VS, ARC_FS);
  if (!planetProg || !hexProg || !arcProg) return DEAD;

  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  const software = isSoftwareRenderer(renderer);
  const still = software || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Canvas pixels per CSS pixel: without a graphics card it follows the size of the box (see fit).
  let scale = pixelScale({ software, width: canvas.clientWidth, height: canvas.clientHeight });

  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const geo = getHexGeometry();
  const hexBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, hexBuf);
  gl.bufferData(gl.ARRAY_BUFFER, geo.verts, gl.STATIC_DRAW);

  const arcBuf = gl.createBuffer();
  let arcSegments = [];

  const uPlanet = { p: gl.getAttribLocation(planetProg, 'p'), ...uniforms(gl, planetProg, [...ORBIT_UNIFORMS, 'uRim']) };
  const uHex = {
    aCenter: gl.getAttribLocation(hexProg, 'aCenter'),
    aOffset: gl.getAttribLocation(hexProg, 'aOffset'),
    aColor: gl.getAttribLocation(hexProg, 'aColor'),
    aMeta: gl.getAttribLocation(hexProg, 'aMeta'),
    ...uniforms(gl, hexProg, [...CAMERA_UNIFORMS, 'uLangBit', 'uFocus', 'uHoverCountry', 'uAccent', 'uSun']),
  };
  const uArc = {
    aPos: gl.getAttribLocation(arcProg, 'aPos'),
    aNext: gl.getAttribLocation(arcProg, 'aNext'),
    aMeta: gl.getAttribLocation(arcProg, 'aMeta'),
    ...uniforms(gl, arcProg, [...CAMERA_UNIFORMS, 'uAccent', 'uTime', 'uWidth']),
  };

  gl.useProgram(planetProg);
  bindMapSamplers(gl, uPlanet);

  const state = {
    x: 800,
    y: 440,
    r: 320,
    lon: 18 * DEG,
    lat: 20 * DEG,
    lang: 'all', // 'all', or the code of the language picked out
    accent: [0.3, 0.88, 1.0],
    hoverCountry: -1,
    hubs: null,
    activeHub: 0,
  };

  let lastHubsKey = '';
  let stopped = false;
  let frame = 0;
  let dirty = true;
  let focus = 0; // eases between 0 (every country) and 1 (one language)
  let lastNow = performance.now();
  const started = lastNow;
  const toEarthMatrix = new Float32Array(9);

  const wake = () => {
    if (!frame && !stopped) frame = requestAnimationFrame(loop);
  };

  let mapsReady = 0;
  const maps = earthMaps(gl, (slot) => {
    if (slot === 'day') mapsReady = 1;
    dirty = true;
    wake();
  });

  const fit = () => {
    const vw = Math.max(1, canvas.clientWidth);
    const vh = Math.max(1, canvas.clientHeight);
    if (software) scale = pixelScale({ software, width: vw, height: vh });
    const pw = Math.round(vw * scale);
    const ph = Math.round(vh * scale);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
      gl.viewport(0, 0, pw, ph);
    }
    return { vw, vh, pw, ph };
  };

  /** The uniforms of orbitGLSL.js. */
  const setOrbit = (u, { vh }, seconds) => {
    gl.uniform3f(u.uOrb, state.x * scale, (vh - state.y) * scale, Math.max(1, state.r * scale));
    gl.uniform1f(u.uTime, seconds);
    gl.uniformMatrix3fv(u.uToEarth, false, toEarthMatrix);
    gl.uniform1f(u.uCloudShift, 0);
    gl.uniform3f(u.uSun, SUN[0], SUN[1], SUN[2]);
    // Behind the planet nothing of the sun's disc shows, and the lens has nothing to flare on.
    gl.uniform4f(u.uSunDisc, 0, 0, SUN_RADIUS, 0);
    gl.uniform3f(u.uSunTint, 1, 1, 1);
    gl.uniform4f(u.uGlare, 1, 0, 1, 0);
    // City lights are turned down while every country is covered in tiles, and come up as the tiles sink back.
    gl.uniform4f(u.uLook, mapsReady, 0, 0.32 + 0.68 * focus, 0.86);
    // No sunlit air (see PLANET_MAIN): the rim takes the colour of the chosen language instead.
    gl.uniform2f(u.uAir, 0, 1);
    gl.uniform3f(u.uGlow, 0, 0, 0);
    const a = state.accent;
    gl.uniform3f(u.uRim, 0.30 + (a[0] - 0.30) * 0.6 * focus, 0.62 + (a[1] - 0.62) * 0.6 * focus, 1.0 + (a[2] - 1.0) * 0.6 * focus);
  };

  const draw = (now) => {
    if (stopped || document.hidden) return;
    const size = fit();
    const { vw, vh } = size;
    const seconds = (now - started) / 1000;
    const dt = Math.min(0.1, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    const langBit = state.lang === 'all' ? 0 : HEX_LANG_BITS[state.lang] || 0;
    const wantFocus = langBit > 0 ? 1 : 0;
    focus = still ? wantFocus : focus + (wantFocus - focus) * (1 - Math.exp(-dt * 7));
    if (Math.abs(wantFocus - focus) < 0.002) focus = wantFocus;

    viewToEarthMatrix(state.lon, state.lat, toEarthMatrix);

    gl.clearColor(0.004, 0.006, 0.018, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. the planet
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(planetProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(uPlanet.p);
    gl.vertexAttribPointer(uPlanet.p, 2, gl.FLOAT, false, 0, 0);
    setOrbit(uPlanet, size, seconds);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(uPlanet.p);

    // 2. the hexagons
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(hexProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, hexBuf);
    gl.enableVertexAttribArray(uHex.aCenter);
    gl.enableVertexAttribArray(uHex.aOffset);
    gl.enableVertexAttribArray(uHex.aColor);
    gl.enableVertexAttribArray(uHex.aMeta);
    gl.vertexAttribPointer(uHex.aCenter, 3, gl.FLOAT, false, geo.stride, 0);
    gl.vertexAttribPointer(uHex.aOffset, 3, gl.FLOAT, false, geo.stride, 12);
    gl.vertexAttribPointer(uHex.aColor, 3, gl.FLOAT, false, geo.stride, 24);
    gl.vertexAttribPointer(uHex.aMeta, 2, gl.FLOAT, false, geo.stride, 36);
    gl.uniform2f(uHex.uViewport, vw, vh);
    gl.uniform3f(uHex.uOrbCss, state.x, state.y, state.r);
    gl.uniform1f(uHex.uLon, state.lon);
    gl.uniform1f(uHex.uLat, state.lat);
    gl.uniform1f(uHex.uLangBit, langBit);
    gl.uniform1f(uHex.uFocus, focus);
    gl.uniform1f(uHex.uHoverCountry, state.hoverCountry);
    gl.uniform3f(uHex.uAccent, state.accent[0], state.accent[1], state.accent[2]);
    gl.uniform3f(uHex.uSun, SUN[0], SUN[1], SUN[2]);
    gl.drawArrays(gl.TRIANGLES, 0, geo.vertexCount);
    gl.disableVertexAttribArray(uHex.aCenter);
    gl.disableVertexAttribArray(uHex.aOffset);
    gl.disableVertexAttribArray(uHex.aColor);
    gl.disableVertexAttribArray(uHex.aMeta);

    // 3. arcs between the cities of the chosen language
    if (focus > 0.5 && arcSegments.length > 0) {
      gl.depthMask(false);
      // Light on light: where arcs cross, and where they leave the chosen city together, they add up.
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(arcProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, arcBuf);
      gl.enableVertexAttribArray(uArc.aPos);
      gl.enableVertexAttribArray(uArc.aNext);
      gl.enableVertexAttribArray(uArc.aMeta);
      gl.vertexAttribPointer(uArc.aPos, 3, gl.FLOAT, false, ARC_FLOATS * 4, 0);
      gl.vertexAttribPointer(uArc.aNext, 3, gl.FLOAT, false, ARC_FLOATS * 4, 12);
      gl.vertexAttribPointer(uArc.aMeta, 2, gl.FLOAT, false, ARC_FLOATS * 4, 24);
      gl.uniform2f(uArc.uViewport, vw, vh);
      gl.uniform3f(uArc.uOrbCss, state.x, state.y, state.r);
      gl.uniform1f(uArc.uLon, state.lon);
      gl.uniform1f(uArc.uLat, state.lat);
      gl.uniform3f(uArc.uAccent, state.accent[0], state.accent[1], state.accent[2]);
      gl.uniform1f(uArc.uTime, still ? 0 : seconds);
      gl.uniform1f(uArc.uWidth, 2.6);
      for (const [startIdx, count] of arcSegments) gl.drawArrays(gl.TRIANGLE_STRIP, startIdx, count);
      gl.disableVertexAttribArray(uArc.aPos);
      gl.disableVertexAttribArray(uArc.aNext);
      gl.disableVertexAttribArray(uArc.aMeta);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(true);
    }
  };

  const loop = (now) => {
    frame = 0;
    if (stopped || document.hidden) return;
    const wantFocus = state.lang === 'all' ? 0 : 1;
    if (dirty || !still) {
      draw(now);
      dirty = false;
    }
    if (!still || focus !== wantFocus) frame = requestAnimationFrame(loop);
  };

  const onResize = () => {
    dirty = true;
    wake();
  };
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
  window.addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', onResize);
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  return {
    live: true,
    still,
    set(values) {
      let changed = false;
      for (const k of Object.keys(values)) {
        if (k in state && state[k] !== values[k]) {
          state[k] = values[k];
          changed = true;
        }
      }
      // The arcs only change with the language or the chosen city.
      const hubsKey = `${state.lang}:${state.activeHub}:${state.hubs?.length ?? 0}`;
      if (hubsKey !== lastHubsKey) {
        lastHubsKey = hubsKey;
        const built = buildArcVertices(state.hubs, state.activeHub);
        arcSegments = built.segments;
        gl.bindBuffer(gl.ARRAY_BUFFER, arcBuf);
        gl.bufferData(gl.ARRAY_BUFFER, built.data, gl.DYNAMIC_DRAW);
        changed = true;
      }
      if (!changed && !values.sync) return;
      if (values.sync && !stopped && !document.hidden) {
        draw(performance.now());
        dirty = false;
        if (!still && !frame) frame = requestAnimationFrame(loop);
        return;
      }
      dirty = true;
      wake();
    },

    /** The country whose tiles are under a point of the screen, or null. */
    pick(clientX, clientY) {
      const r = Math.max(1, state.r);
      const seenAt = unproject((clientX - state.x) / r, -(clientY - state.y) / r);
      if (!seenAt) return null;
      const [ex, ey, ez] = toEarth(seenAt, state.lon, state.lat);

      let bestDot = 0.9994; // within about 2° of the centre of a tile
      let bestCountry = -1;
      const pos = geo.pickPos;
      for (let i = 0; i < geo.hexCount; i++) {
        const d = ex * pos[i * 3] + ey * pos[i * 3 + 1] + ez * pos[i * 3 + 2];
        if (d > bestDot) {
          bestDot = d;
          bestCountry = geo.pickCountry[i];
        }
      }
      if (bestCountry < 0) return null;
      return { index: bestCountry, ...HEX_COUNTRIES[bestCountry] };
    },

    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onResize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      maps.dispose();
      gl.deleteBuffer(quadBuf);
      gl.deleteBuffer(hexBuf);
      gl.deleteBuffer(arcBuf);
      gl.deleteProgram(planetProg);
      gl.deleteProgram(hexProg);
      gl.deleteProgram(arcProg);
    },
  };
}
