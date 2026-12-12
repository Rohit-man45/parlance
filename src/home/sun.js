/**
 * The sun on the home page, and the clock it keeps.
 *
 * The camera stays above the part of the world where the language is spoken, as a satellite in
 * geostationary orbit stays above one meridian. Earth does not turn under such a camera: a day
 * shows as the sun going round the planet instead, on a circle about Earth's axis (sunAtHour in
 * orbit.js). Seen from there the sun comes out from behind the planet a few minutes after
 * midnight on the ground below, leaves to the right, lights the whole disc from behind the
 * camera at noon, returns from the left and goes down behind the planet again just before the
 * next midnight. The path is the real one; only the clock is the page's own:
 *
 *   - A whole day passes in about two minutes (DAY_SECONDS), and not at an even pace. Time runs
 *     slowly while the sun is near the planet, slowest while it crosses the limb, and quickly
 *     while it is out of the picture, so that sunrise and sunset can be watched and the hours
 *     between them do not have to be waited for.
 *   - The page opens as the sun rises at one o'clock on the limb. First light, when its disc has
 *     all but cleared the limb, is the picture the page is composed around, and the one a
 *     visitor who asked for less motion keeps.
 *   - Scrolling the hero away turns the clock on by a morning, and back again.
 *   - The opening loader runs the last minutes of the night: the sun travels behind the top of
 *     the planet, lighting the air above it, to the place where it will rise.
 *
 * The season is chosen per view: the day of the year on which the sun, seen from there, rises
 * at one o'clock. That needs the camera within some thirty degrees of the equator, because the
 * sun itself never leaves the tropics; tests/sun.test.js holds every view to it.
 */
import { DEG, SUN_RADIUS, hourFromSun, phaseAtLimbDistance, sunAngles, sunAtHour, sunDirection } from '../components/orbit.js';

/** Where round the disc the sun rises, in degrees: 0 on the right, 90 at the top. The hero drawing is turned to face it. */
export const SUNRISE_AZIMUTH = 55;

/** First light: the sun's disc has all but cleared the limb. */
const FIRST_LIGHT = sunDirection(phaseAtLimbDistance(1 + SUN_RADIUS * 0.9), SUNRISE_AZIMUTH * DEG);

/** The page opens this many seconds before first light, as the upper edge of the sun reaches the limb. */
export const HEAD_START = 3;

/** How far a full scroll of the hero turns Earth on: from first light to about half past eight in the morning under the camera. */
const MORNING = 128 * DEG;

/** How much of the night the loader runs through before the page opens, as an angle of Earth's turning: about twenty minutes. */
const LAST_OF_NIGHT = 4.6 * DEG;

/**
 * The point of Earth under the camera for each language being learned. The hero opens on the
 * night side, so each view is framed on the lights of the places where the language is
 * spoken; the same framing is lit by day as the sun comes round.
 */
const PLACES = {
  es: { lon: -46, lat: 20 }, // the Atlantic between them: Spain on the right, the Americas on the left
  en: { lon: -52, lat: 30 }, // North America's east coast across to Britain and Ireland
  fr: { lon: -4, lat: 30 }, // France above the Sahara, West Africa below and Québec on the limb
  de: { lon: 9, lat: 30 }, // Germany, Austria and Switzerland in the lights of Europe, over the Mediterranean
  it: { lon: 12, lat: 30 }, // the boot of Italy in the middle of the Mediterranean
  pt: { lon: -30, lat: 6 }, // Brazil on the left, Portugal upper right
  hi: { lon: 76, lat: 21 }, // India, from the Himalayas to the ocean
  ja: { lon: 132, lat: 30 }, // Japan and the lit coast of East Asia
};

/**
 * Each view with the time and the season of its first light:
 *   lon, lat  the point under the camera, in radians
 *   hour      the time of day there at first light, as the angle Earth has turned since midnight
 *   decl      the sun's declination on the day that puts first light at one o'clock
 */
export const LANG_VIEW = Object.fromEntries(
  Object.entries(PLACES).map(([code, place]) => {
    const lat = place.lat * DEG;
    return [code, { lon: place.lon * DEG, lat, ...hourFromSun(FIRST_LIGHT, lat) }];
  }),
);

/* ---------- the clock ---------- */

const TURN = 2 * Math.PI;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (from, to, v) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** First light comes this long after midnight on every view, to within a fraction of a degree. */
const FIRST_LIGHT_HOUR = 5.3 * DEG;

/**
 * How fast the day runs, in degrees of Earth's turning a second, by how far the sun is from its
 * midnight place behind the planet (0 to 180 degrees):
 *   LIMB  while its disc crosses the limb, some five degrees either side of midnight
 *   NEAR  while it is close enough to the planet to be in the picture
 *   NOON  around noon, when the whole disc is in daylight
 *   FAST  everywhere between
 * A real day turns at 0.004 degrees a second.
 */
const PACE = { LIMB: 0.3, NEAR: 0.8, NOON: 4, FAST: 9 };

function pace(hour) {
  const wrapped = hour - TURN * Math.round(hour / TURN);
  const fromMidnight = Math.abs(wrapped) / DEG;
  let speed = mix(PACE.FAST, PACE.NOON, smooth(140, 166, fromMidnight));
  speed = mix(speed, PACE.NEAR, 1 - smooth(18, 46, fromMidnight));
  speed = mix(speed, PACE.LIMB, Math.exp(-(((fromMidnight - 5.4) / 2.2) ** 2)));
  return speed * DEG;
}

/** The clock as a table: seconds since first light at every quarter of a degree of the day. */
const STEP = 0.25 * DEG;
const CLOCK = (() => {
  const seconds = [0];
  for (let i = 0; i < Math.round(TURN / STEP); i++) {
    seconds.push(seconds[i] + STEP / pace(FIRST_LIGHT_HOUR + (i + 0.5) * STEP));
  }
  return seconds;
})();

/** How long a whole day lasts on the page, in seconds. */
export const DAY_SECONDS = CLOCK[CLOCK.length - 1];

/** How far Earth has turned, in radians, `seconds` after first light. Negative before it; a day later it has come round again. */
export function turnedSince(seconds) {
  const days = Math.floor(seconds / DAY_SECONDS);
  const rest = seconds - days * DAY_SECONDS;
  let low = 0;
  let high = CLOCK.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (CLOCK[middle] <= rest) low = middle;
    else high = middle;
  }
  const part = (rest - CLOCK[low]) / (CLOCK[high] - CLOCK[low]);
  return days * TURN + (low + part) * STEP;
}

/* ---------- the sun ---------- */

/**
 * The sun, as { sunPhase, sunAz } for Sphere.set().
 *   view      one of LANG_VIEW (or anything with its lat, hour and decl)
 *   seconds   real seconds since first light; the page opens at -HEAD_START
 *   progress  how far the hero has been scrolled away, 0 to 1
 */
export function sunAt(view, seconds = 0, progress = 0) {
  const p = clamp01(progress);
  const hour = view.hour + turnedSince(seconds) + MORNING * (p * p * (3 - 2 * p));
  const { phase, azimuth } = sunAngles(sunAtHour(hour, view.lat, view.decl));
  return { sunPhase: phase, sunAz: azimuth };
}

/** The sun while the loader runs: from behind the top of the planet (0) to where the page opens (1). */
export function sunEmerging(view, progress) {
  const hour = view.hour + turnedSince(-HEAD_START) - LAST_OF_NIGHT * (1 - clamp01(progress));
  const { phase, azimuth } = sunAngles(sunAtHour(hour, view.lat, view.decl));
  return { sunPhase: phase, sunAz: azimuth };
}
