/**
 * The GLSL that both globes share: what a camera in orbit sees at one pixel.
 *
 *   orbitView(px)   stars, Earth lit by the sun, the air around it and the sun's own disc
 *   lensGlare(px)   what a lens adds once the sun is in the picture: bloom and a streak
 *
 * The camera and the air are the ones in orbit.js; its numbers are written into the shader
 * below so the two cannot drift apart.
 *
 * How a pixel is traced. `q` is the pixel's distance from the centre of the disc in limb
 * radii. The camera ray through it passes the centre of Earth at distance sqrt(bImp2); `pm`
 * is the point where it comes closest and `rd` its direction. Everything along the ray is
 * then measured as a signed distance `s` from `pm`, which keeps the arithmetic exact near
 * the limb: at distance s the ray is sqrt(bImp2 + s²) from the centre.
 *
 * The air is single scattering through two exponential layers (Rayleigh for the gas, Mie for
 * haze). Sunlight reaching each sample has already crossed the air on its own way in, which is
 * what turns it orange at the terminator and puts Earth's shadow into the sky.
 */
import { AIR, CAMERA_DISTANCE, CAMERA_K } from './orbit.js';

/** A number as a GLSL float literal. */
const f = (n) => {
  const s = Number(n).toPrecision(9);
  return s.includes('.') || s.includes('e') ? s : `${s}.0`;
};

const [tauR, tauG, tauB] = AIR.rayleighDepth;

/**
 * @param {object} options
 * @param {boolean} options.gradients  the driver can take explicit texture gradients (no seam at the date line)
 * @param {boolean} options.clouds     draw the cloud deck
 */
export function orbitShader({ gradients, clouds }) {
  const extensions = gradients
    ? '#extension GL_OES_standard_derivatives : enable\n#extension GL_EXT_shader_texture_lod : enable\n'
    : '';
  const sample = gradients
    ? `
vec2 gUvDx;
vec2 gUvDy;
void prepareSample(vec2 uv) {
  gUvDx = dFdx(uv);
  gUvDy = dFdy(uv);
  // The map wraps once around the planet: across the date line u jumps by one, which is not a slope.
  if (gUvDx.x > 0.5) gUvDx.x -= 1.0;
  if (gUvDx.x < -0.5) gUvDx.x += 1.0;
  if (gUvDy.x > 0.5) gUvDy.x -= 1.0;
  if (gUvDy.x < -0.5) gUvDy.x += 1.0;
}
vec4 sampleSphere(sampler2D tex, vec2 uv) {
  return texture2DGradEXT(tex, uv, gUvDx, gUvDy);
}`
    : `
void prepareSample(vec2 uv) {}
vec4 sampleSphere(sampler2D tex, vec2 uv) {
  return texture2D(tex, uv);
}`;

  return `${extensions}
precision highp float;
${clouds ? '#define CLOUDS' : ''}

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

// The camera (orbit.js)
const float CAM_D = ${f(CAMERA_DISTANCE)};
const float CAM_K = ${f(CAMERA_K)};

// The air (orbit.js). Earth has radius 1.
const float AIR_TOP_1 = ${f(AIR.top)};
const float HR_1 = ${f(AIR.rayleighHeight)};
const float HM_1 = ${f(AIR.mieHeight)};
const vec3 TAU_R = vec3(${f(tauR)}, ${f(tauG)}, ${f(tauB)});
const float TAU_M = ${f(AIR.mieDepth)};
const float TAU_MX = ${f(AIR.mieDepth * AIR.mieExtinction)};
const float SUN_POWER = 15.0;

uniform vec3 uOrb;        // centre of the disc (device pixels, y up) and the radius of the limb
uniform float uTime;
uniform mat3 uToEarth;    // view space to Earth-fixed space
uniform float uCloudShift; // how far the cloud deck has drifted, in turns
uniform vec3 uSun;        // direction of the sun, view space
uniform vec4 uSunDisc;    // its centre (limb radii, y up), its radius (limb radii), the share of it that shows
uniform vec3 uSunTint;    // its colour after the air it shines through
uniform vec4 uGlare;      // radius of the lens glare (device pixels), its strength, the direction of its streak
uniform vec4 uLook;       // maps ready 0..1, the loader's dim, city lights, moonlight
uniform vec3 uGlow;       // colour of the thin airglow line over the night limb
uniform vec2 uAir;        // how brightly the air shows, and how deep its layers are drawn (1, 1 for a whole globe)
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform sampler2D uAux;    // R, G: slope of the land; B: water
uniform sampler2D uClouds;

// The layers as drawn. A whole globe needs them far deeper than the real ones to show at all;
// a horizon thousands of pixels in radius can come closer to the truth (uAir.y below 1).
// A vertical line crosses the same amount of air either way.
#define HR (HR_1 * uAir.y)
#define HM (HM_1 * uAir.y)
#define AIR_TOP (1.0 + AIR_TOP_1 * uAir.y)

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float max3(vec3 v) {
  return max(v.r, max(v.g, v.b));
}

// Two layers of pinpoint stars.
vec3 starfield(vec2 px, float time) {
  vec3 stars = vec3(0.0);
  vec2 cell1 = floor(px * 0.045);
  vec2 f1 = fract(px * 0.045);
  vec2 rnd1 = hash22(cell1 + 19.7);
  if (hash12(cell1 + 3.1) > 0.955) {
    float dist = length(f1 - (0.18 + 0.64 * rnd1));
    float core = exp(-dist * dist * 160.0);
    float twinkle = 0.72 + 0.28 * sin(time * (1.1 + rnd1.x * 2.4) + rnd1.y * 40.0);
    vec3 tint = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.93, 0.82), rnd1.x);
    stars += tint * core * twinkle * (0.28 + 0.42 * rnd1.y);
  }
  vec2 cell2 = floor(px * 0.019);
  vec2 f2 = fract(px * 0.019);
  vec2 rnd2 = hash22(cell2 + 71.3);
  if (hash12(cell2 + 41.9) > 0.972) {
    float dist = length(f2 - (0.2 + 0.6 * rnd2));
    float core = exp(-dist * dist * 420.0);
    float halo = exp(-dist * dist * 55.0) * 0.22;
    float twinkle = 0.80 + 0.20 * sin(time * (0.8 + rnd2.y * 1.9) + rnd2.x * 55.0);
    vec3 tint = mix(vec3(0.72, 0.88, 1.0), vec3(1.0, 0.96, 0.88), rnd2.y);
    stars += tint * (core + halo) * twinkle * (0.45 + 0.55 * rnd2.x);
  }
  return stars;
}

// A direction fixed to Earth (y north, z through 0°N 0°E) to a position on the map.
vec2 sphereUV(vec3 e) {
  return vec2(0.5 + atan(e.x, e.z) / TAU, 0.5 - asin(clamp(e.y, -1.0, 1.0)) / PI);
}
${sample}

/* ---------- the air ---------- */

// How much more air a slanted line crosses than a vertical one, for an exponential layer
// (Chapman's function, in the closed form by C. Schüler).
//   x  distance from the centre of the planet, in scale heights
//   c  cosine of the angle between the line and straight up; below zero the line dips
//      towards the planet first, passes its lowest point and climbs out again
float chapman(float x, float c) {
  float k = sqrt(1.5707963 * x);
  if (c >= 0.0) return k / ((k - 1.0) * c + 1.0);
  float sn = sqrt(max(1.0 - c * c, 0.0));
  return 2.0 * k * sqrt(sn) * exp(min(x - x * sn, 30.0)) - k / (1.0 - (k - 1.0) * c);
}

float phaseRayleigh(float mu) {
  return 0.0596831 * (1.0 + mu * mu);
}

// Haze throws most of its light forwards: this is what makes the sky blaze around the sun.
float phaseMie(float mu) {
  const float g = 0.88;
  float g2 = g * g;
  return 0.1193662 * ((1.0 - g2) * (1.0 + mu * mu)) / ((2.0 + g2) * pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5));
}

// White sunlight after a straight line through the whole atmosphere that passes b radii from the centre.
vec3 grazing(float b) {
  float cr = 2.0 * sqrt(1.5707963 * b / HR) * exp(-(b - 1.0) / HR);
  float cm = 2.0 * sqrt(1.5707963 * b / HM) * exp(-(b - 1.0) / HM);
  return exp(-TAU_R * cr - TAU_MX * cm);
}

// Sunlight arriving at radius r, where the sun stands at cosine c from straight up.
// dens = density of the two layers there, relative to sea level.
vec3 sunlightAt(float r, float c, vec2 dens) {
  vec3 light = exp(-TAU_R * (dens.x * chapman(r / HR, c)) - TAU_MX * (dens.y * chapman(r / HM, c)));
  // Below the horizon the ray has to clear the ground: its lowest point is r * sin away from the centre.
  if (c < 0.0) light *= smoothstep(0.9965, 1.0035, r * sqrt(max(1.0 - c * c, 0.0)));
  return light;
}

vec3 sunlightOnGround(float c) {
  return sunlightAt(1.0, c, vec2(1.0));
}

// Light scattered towards the camera by the air along one ray.
//   bImp2    squared distance at which the ray passes the centre
//   pmS, mu  dot(closest point, sun) and dot(ray direction, sun)
//   s0, s1   the stretch to add up, measured along the ray from its closest point
// "through" receives what survives of whatever lies beyond that stretch.
vec3 airLight(float bImp2, float pmS, float mu, float s0, float s1, float steps, out vec3 through) {
  float ds = (s1 - s0) / steps;
  vec2 column = vec2(0.0);
  vec3 sumR = vec3(0.0);
  vec3 sumM = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    if (float(i) >= steps) break;
    float s = s0 + (float(i) + 0.5) * ds;
    float r = sqrt(bImp2 + s * s);
    vec2 dens = exp(-max(r - 1.0, 0.0) / vec2(HR, HM));
    column += dens * (0.5 * ds);
    vec3 light = sunlightAt(r, (pmS + s * mu) / r, dens);
    light *= exp(-(TAU_R / HR) * column.x - (TAU_MX / HM) * column.y);
    sumR += light * (dens.x * ds);
    sumM += light * (dens.y * ds);
    column += dens * (0.5 * ds);
  }
  through = exp(-(TAU_R / HR) * column.x - (TAU_MX / HM) * column.y);
  return SUN_POWER * ((TAU_R / HR) * phaseRayleigh(mu) * sumR + (TAU_M / HM) * phaseMie(mu) * sumM);
}

/* ---------- the ground ---------- */

// Earth's surface at the unit vector n (view space), lit by the sun and, on the night side,
// by a full moon behind the camera and by its own cities.
vec3 groundLight(vec3 n, vec2 uv, float grain) {
  vec3 e = uToEarth * n;
  vec3 dayTex = sampleSphere(uDay, uv).rgb;
  vec3 nightTex = sampleSphere(uNight, uv).rgb;
  vec3 auxTex = sampleSphere(uAux, uv).rgb;
  float water = auxTex.b;
  float ready = uLook.x;

  // A little glow around each city: four neighbours of the lights map.
  vec2 texel = vec2(1.0 / 2048.0, 1.0 / 1024.0);
  vec3 nightBlur = (
    sampleSphere(uNight, uv + vec2(texel.x, 0.0)).rgb +
    sampleSphere(uNight, uv - vec2(texel.x, 0.0)).rgb +
    sampleSphere(uNight, uv + vec2(0.0, texel.y)).rgb +
    sampleSphere(uNight, uv - vec2(0.0, texel.y)).rgb
  ) * 0.25;

  // Mountains: tilt the normal by the slope of the land, then bring it back to view space.
  vec2 slope = (auxTex.rg - 0.5) * 2.0;
  vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0001), e));
  vec3 north = cross(e, east);
  vec3 reliefN = normalize(normalize(e + (east * slope.x + north * slope.y) * (0.52 * (1.0 - water))) * uToEarth);

#ifdef CLOUDS
  vec2 uvCloud = vec2(uv.x - uCloudShift, uv.y);
  float clouds = smoothstep(0.20, 0.92, sampleSphere(uClouds, uvCloud).r) * 0.24 * ready;
  float cloudShadow = smoothstep(0.26, 0.92, sampleSphere(uClouds, uvCloud + vec2(-0.0045, 0.002)).r) * 0.15 * ready;
#else
  float clouds = 0.0;
  float cloudShadow = 0.0;
#endif

  float sunUp = dot(n, uSun);
  vec3 before = mix(vec3(0.02, 0.12, 0.30), vec3(0.06, 0.26, 0.52), smoothstep(-0.3, 0.8, sunUp));
  vec3 albedo = mix(before, dayTex, ready);
  vec3 sea = albedo * vec3(0.92, 1.05, 1.16);
  vec3 land = pow(max(albedo, vec3(0.0)), vec3(0.95)) * vec3(1.04, 1.06, 1.01);
  vec3 surface = mix(land, sea, water) * (1.0 - cloudShadow);

  // Day. Sunlight is white overhead and orange where it grazes the ground on its way to the terminator.
  vec3 sunCol = sunlightOnGround(max(sunUp, 0.0));
  float day = smoothstep(-0.08, 0.20, sunUp);
  float diffuse = max(dot(reliefN, uSun), 0.0);
  vec3 halfway = normalize(uSun + vec3(0.0, 0.0, 1.0));
  float nh = max(dot(n, halfway), 0.0);
  vec3 glint = vec3(0.76, 0.92, 1.0) * (pow(nh, 110.0) * 0.38 + pow(nh, 20.0) * 0.13) * water * (1.0 - clouds * 2.2);
  vec3 lit = surface * (0.07 + 1.12 * pow(diffuse, 0.78) * mix(vec3(1.0), sunCol, 0.85)) + glint * sunCol;

  // Night. A full moon stands opposite the sun, so the ground is brightest where it is midnight
  // and dimmer towards the terminator. Moonlit land is grey-blue whatever grows on it; the sea
  // stays close to black.
  float moon = uLook.w * (0.58 + 0.42 * max(-sunUp, 0.0));
  vec3 darkLand = (surface * 0.62 + 0.085) * vec3(0.20, 0.27, 0.47);
  vec3 darkSea = surface * vec3(0.030, 0.052, 0.122) + vec3(0.003, 0.006, 0.016);
  vec3 dark = mix(darkLand, darkSea, water) * moon;

  vec3 rgb = mix(dark, lit, day);

  // The last warm light along the terminator.
  float dusk = exp(-pow((sunUp + 0.015) * 9.5, 2.0));
  rgb += vec3(0.58, 0.27, 0.14) * dusk * (0.14 + 0.16 * clouds) * (1.0 - water * 0.35);

#ifdef CLOUDS
  vec3 cloudCol = mix(vec3(0.03, 0.05, 0.11) * moon * 1.6, vec3(0.95, 0.98, 1.0) * mix(vec3(1.0), sunCol, 0.7), smoothstep(-0.14, 0.32, sunUp));
  cloudCol += vec3(0.85, 0.45, 0.24) * dusk * 0.22;
  rgb = mix(rgb, cloudCol, clouds);
#endif

  // Cities, once the sun is down.
  float night = smoothstep(0.07, -0.17, sunUp);
  vec3 cityCore = pow(max(nightTex, vec3(0.0)), vec3(0.88)) * vec3(1.22, 1.02, 0.66) * 1.54;
  vec3 cityHalo = nightBlur * vec3(1.0, 0.64, 0.22) * 0.48;
  rgb += (cityCore + cityHalo) * night * clamp(1.0 - clouds * 1.85, 0.25, 1.0) * ready * uLook.z;

  float luma = dot(rgb, vec3(0.299, 0.587, 0.114));
  return max(vec3(0.0), rgb + grain * 0.068 * (0.52 + 0.58 * smoothstep(0.02, 0.42, luma)));
}

/* ---------- one pixel ---------- */

// Everything the camera sees at a pixel except the lens glare. Premultiplied: rgb is light,
// alpha is how much of what lies behind the canvas is hidden.
vec4 orbitView(vec2 px) {
  vec2 q = (px - uOrb.xy) / uOrb.z;
  float r2 = dot(q, q);
  float d = sqrt(r2);

  float grainFine = hash12(px + vec2(17.3, 41.9)) - 0.5;
  float grainClump = hash12(floor(px * 0.5) + vec2(53.1, 19.7)) - 0.5;
  float grainDrift = hash12(px + vec2(floor(uTime * 14.0) * 7.13, 11.7)) - 0.5;
  float grain = grainFine * 0.56 + grainClump * 0.24 + grainDrift * 0.20;

  // The map position is worked out for every pixel (clamped onto the disc), so that its
  // slope from one pixel to the next is defined right up to the limb.
  vec2 qc = q * min(1.0, 0.9996 / max(d, 1e-5));
  float r2c = dot(qc, qc);
  float l2c = r2c + CAM_K * CAM_K;
  vec3 rdc = vec3(qc, -CAM_K) * inversesqrt(l2c);
  vec3 pmc = (CAM_D / l2c) * vec3(CAM_K * qc, r2c);
  vec3 n = normalize(pmc - rdc * sqrt(max(1.0 - CAM_D * CAM_D * r2c / l2c, 0.0)));
  vec2 uv = sphereUV(uToEarth * n);
  prepareSample(uv);

  // The ray through this pixel.
  float l2 = r2 + CAM_K * CAM_K;
  float bImp2 = CAM_D * CAM_D * r2 / l2;
  vec3 rd = vec3(q, -CAM_K) * inversesqrt(l2);
  vec3 pm = (CAM_D / l2) * vec3(CAM_K * q, r2);
  float mu = dot(rd, uSun);
  float pmS = dot(pm, uSun);

  float aa = max(0.0022 * uAir.y, 1.15 / max(uOrb.z, 1.0));
  float body = 1.0 - smoothstep(1.0 - aa, 1.0 + aa * 0.6, d);
  float airTop2 = AIR_TOP * AIR_TOP;
  float sT = sqrt(max(airTop2 - bImp2, 0.0));

  /* Beyond the limb: stars, the sun, and the air seen edge-on. */
  vec3 outside = vec3(0.0);
  float outsideCover = 0.0;
  if (body < 0.999) {
    vec3 through = vec3(1.0);
    vec3 air = vec3(0.0);
    float b = sqrt(bImp2);
    // Height above the limb, in the units of a whole globe's air.
    float up = max(b - 1.0, 0.0) / uAir.y;
    if (bImp2 < airTop2) {
      float bb = max(bImp2, 1.0);
      air = airLight(bb, pmS, mu, -sT, sT, 10.0, through);
      // Airglow: the faint line of light the upper air gives off by itself, just above the bright limb.
      float glow = exp(-pow((up - 0.0205) / 0.0058, 2.0));
      air += uGlow * glow * (0.5 + grain * 0.35);
    }
    // The thin upper air, far above the shell, glows blue wherever sunlight reaches it. With the
    // sun behind the planet that is everywhere above Earth's shadow: a blue line round the whole limb.
    float veil = exp(-up * 24.0) * 0.26 + exp(-up * 9.0) * 0.050 + exp(-up * 4.2) * 0.014;
    float veilLit = sunlightAt(max(b, 1.0), pmS / max(b, 1.0), vec2(0.0)).g;
    air += vec3(0.16, 0.50, 1.0) * (veil * veilLit * (0.55 + 0.45 * (1.0 + mu * mu)));

    // The sun's own disc, darker towards its edge. The air in front of it ("through") reddens its lower edge.
    vec3 sun = vec3(0.0);
    if (uSunDisc.w > 0.0) {
      float ds = length(q - uSunDisc.xy) / uSunDisc.z;
      if (ds < 1.25) {
        float edge = 1.0 - smoothstep(1.0 - 1.6 / max(uSunDisc.z * uOrb.z, 1.0), 1.0, ds);
        float limbDark = 0.55 + 0.45 * sqrt(max(1.0 - ds * ds, 0.0));
        sun = vec3(1.0, 0.97, 0.92) * 9.0 * edge * limbDark;
      }
    }

    vec3 stars = starfield(px, uTime) * through * (1.0 - uLook.y * 0.75);
    outside = stars + sun * through + air * uAir.x;
    outsideCover = clamp(max(max3(outside) * 1.15, 1.0 - dot(through, vec3(0.3333))), 0.0, 1.0);
  }

  /* The planet. */
  vec3 planet = vec3(0.0);
  if (body > 0.001) {
    float bb = min(bImp2, 1.0);
    float sG = sqrt(1.0 - bb);
    vec3 ground = groundLight(n, uv, grain);

    // The air between the camera and the ground. Deep in the night nothing in it is lit.
    float sunUp = dot(n, uSun);
    float stGround = sqrt(max(airTop2 - bb, 0.0));
    vec3 through = vec3(1.0);
    vec3 air = vec3(0.0);
    if (sunUp > -0.46) {
      air = airLight(bb, pmS, mu, -stGround, -sG, 6.0, through);
    } else {
      float cosView = clamp(dot(n, -rd), 0.0, 1.0);
      through = exp(-TAU_R * chapman(1.0 / HR, cosView) - TAU_MX * chapman(1.0 / HM, cosView));
    }
    // Satellite maps are made on clear days, looking straight down. Keep them that crisp in the
    // middle of the disc and let the full haze build up only towards the limb.
    float haze = mix(0.34, 1.0, smoothstep(0.55, 1.0, bb));
    planet = ground * pow(through, vec3(haze)) + air * (haze * uAir.x);

    // Airglow continues a little way inside the limb, where the same layer is seen against the ground.
    planet += uGlow * exp(-pow((1.0 - sqrt(bb)) / (0.012 * uAir.y), 2.0)) * (0.10 * uAir.x);

    planet = max(vec3(0.0), planet + grain * 0.02 * max3(air));

    // The loader keeps the planet dim and blue until it opens.
    float luma = dot(planet, vec3(0.28, 0.56, 0.16));
    planet = mix(planet, vec3(luma * 0.34, luma * 0.54, luma * 0.72) + planet * 0.18, uLook.y * 0.80);
  }

  vec3 rgb = mix(outside, planet, body);
  return vec4(rgb, mix(outsideCover, 1.0, body));
}

// What the lens adds when the sun is in the picture. Light only: add it on top.
vec3 lensGlare(vec2 px) {
  if (uSunDisc.w <= 0.0 || uGlare.y <= 0.0) return vec3(0.0);
  vec2 v = px - (uOrb.xy + uSunDisc.xy * uOrb.z);
  float dist = length(v) / uGlare.x;
  if (dist > 3.2) return vec3(0.0);
  float power = uSunDisc.w * uGlare.y;

  // How much of the air the sun has cleared: 0 while it shines through the limb, 1 once it stands
  // in open space. A sun on the limb is orange and so is everything the lens makes of it; a sun
  // that has cleared it is white, and its glare with it.
  float clear = smoothstep(0.30, 0.96, uSunTint.b);

  // Bloom: a white-hot core and a body of the sun's own colour. Around a rising sun the wide skirt
  // stays ember-red against space and turns rose, then violet, where it falls across the night
  // side of the planet; around a white one it is a thin cold haze.
  float core = exp(-dist * dist * 520.0) * 3.4 + exp(-dist * dist * 78.0) * 1.25;
  float body = exp(-dist * dist * 11.0) * 0.56;
  float skirt = exp(-dist * 2.7) * 0.26 + exp(-dist * 1.5) * 0.05;
  float overPlanet = 1.0 - smoothstep(0.98, 1.02, length(px - uOrb.xy) / uOrb.z);
  vec3 warm = mix(vec3(1.0, 0.90, 0.74), vec3(1.0, 0.50, 0.22), smoothstep(0.02, 0.26, dist));
  warm = mix(warm, mix(vec3(1.0, 0.98, 0.95), vec3(0.80, 0.88, 1.0), smoothstep(0.04, 0.5, dist)), clear);
  vec3 ember = mix(vec3(1.0, 0.36, 0.14), vec3(0.62, 0.10, 0.06), smoothstep(0.2, 1.2, dist));
  vec3 rose = mix(vec3(1.0, 0.34, 0.46), vec3(0.44, 0.22, 0.92), smoothstep(0.18, 0.95, dist));
  vec3 outer = mix(mix(ember, rose * 1.35, overPlanet), vec3(0.30, 0.42, 0.78), clear);
  vec3 glare = vec3(1.0, 0.96, 0.90) * core + warm * body + mix(warm, outer, smoothstep(0.08, 0.42, dist)) * skirt * (1.0 - 0.35 * clear);

  // The streak: a thin line through the sun, at the angle the lens gives it.
  float along = dot(v, uGlare.zw) / uGlare.x;
  float across = abs(dot(v, vec2(-uGlare.w, uGlare.z))) / uGlare.x;
  float streak = exp(-across * 260.0) / (1.0 + along * along * 5.5) * 0.34 + exp(-across * 1100.0) * exp(-abs(along) * 1.25) * 0.85;
  glare += mix(vec3(1.0, 0.34, 0.16), vec3(0.62, 0.78, 1.0), clear) * streak;

  // Short rays around the core.
  float angle = atan(v.y, v.x);
  float rays = pow(max(0.0, sin(angle * 9.0 + sin(angle * 4.0 + 1.3) * 1.7)), 14.0) + 0.6 * pow(max(0.0, sin(angle * 23.0 + 0.7)), 22.0);
  glare += mix(vec3(1.0, 0.72, 0.46), vec3(1.0, 0.98, 0.96), clear) * rays * exp(-dist * 9.0) * 0.20;

  // Close to the sun the lens saturates whatever its colour; further out the glare keeps the sun's tint.
  return glare * mix(vec3(1.0), uSunTint, smoothstep(0.0, 0.16, dist) * 0.85 + 0.15) * power;
}

// Bright light rolls off into white instead of clipping; everything below the knee is untouched.
vec3 rollOff(vec3 c) {
  const float knee = 0.72;
  vec3 over = max(c - knee, vec3(0.0));
  return min(c, vec3(knee)) + (1.0 - knee) * (1.0 - exp(-over / (1.0 - knee)));
}
`;
}
