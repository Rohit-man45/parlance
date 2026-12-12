/**
 * One camera and one sun for every globe in Parlance.
 *
 * The camera hangs at geostationary distance from Earth's centre and looks straight at it,
 * which is where "satellite view" pictures of the whole Earth are taken from. Positions on
 * screen are measured from the centre of the disc in limb radii: the edge of the planet is
 * always at distance 1, whatever its size in pixels.
 *
 * View space: +x right, +y up, +z from Earth towards the camera. Earth has radius 1.
 *
 * The sun is a direction fixed to Earth: the place on the ground that has it straight overhead.
 * That place runs west along one line of latitude, once round in a day, and the line it keeps
 * to is set by the season and never leaves the tropics. Nothing else moves the sun. A camera
 * that stays above one place therefore sees it travel a circle about Earth's axis; a camera
 * that is carried round the planet sees it rise and set as often as it goes round.
 *
 * The two WebGL globes (sphereGL.js, hexGlobeGL.js) repeat this arithmetic in GLSL, and the
 * Explore page uses it in JavaScript to place city labels and to find the country under the
 * pointer. tests/orbit.test.js checks that the three agree.
 */

export const DEG = Math.PI / 180;

/** The tilt of Earth's axis: the sun is never overhead further than this from the equator. */
export const AXIAL_TILT = 23.44 * DEG;

/** Geostationary orbit: 42 164 km from the centre of an Earth 6 371 km in radius. */
export const CAMERA_DISTANCE = 42164 / 6371;
/** The screen scale that puts the limb at radius 1: sqrt(D² − 1). */
export const CAMERA_K = Math.sqrt(CAMERA_DISTANCE * CAMERA_DISTANCE - 1);
/** View-space z of the limb circle. A surface point with a smaller z is over the horizon. */
export const LIMB_Z = 1 / CAMERA_DISTANCE;
/** How large Earth looks from the camera: the angle between its centre and its limb. */
export const EARTH_ANGLE = Math.asin(1 / CAMERA_DISTANCE);
/** The sun's disc is 0.533° across from Earth; this is its radius on screen, in limb radii, when it sits at the limb. */
export const SUN_RADIUS = (CAMERA_K * (0.2666 * DEG)) / Math.cos(EARTH_ANGLE) ** 2;

/**
 * The air. Its layers are drawn ten to thirty times deeper than the real ones (8 km of gas
 * would be a quarter of a pixel on a 300-pixel globe), but a vertical line through it crosses
 * the real amount of air. So the colours come out as they do in orbit: blue overhead, white
 * and then orange where sunlight grazes the surface, though sunsets are paler than real ones.
 */
export const AIR = {
  top: 0.085, // where the shell ends, in Earth radii above the surface
  rayleighHeight: 0.014,
  mieHeight: 0.006,
  rayleighDepth: [0.046, 0.108, 0.265], // red, green, blue: blue scatters 5.7 times more than red
  mieDepth: 0.02,
  mieExtinction: 1.1,
};

/** (latitude, longitude) in degrees to a unit vector fixed to Earth: y through the north pole, z through 0°N 0°E. */
export function geo(latDeg, lonDeg) {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG;
  const c = Math.cos(lat);
  return [c * Math.sin(lon), Math.sin(lat), c * Math.cos(lon)];
}

/** An Earth-fixed vector as the camera sees it, when the camera is above (lon, lat), in radians. */
export function toView(e, lon, lat) {
  const cg = Math.cos(lon);
  const sg = Math.sin(lon);
  const px = e[0] * cg - e[2] * sg;
  const pz = e[0] * sg + e[2] * cg;
  const cl = Math.cos(lat);
  const sl = Math.sin(lat);
  return [px, e[1] * cl - pz * sl, e[1] * sl + pz * cl];
}

/** The reverse of toView. */
export function toEarth(v, lon, lat) {
  const cl = Math.cos(lat);
  const sl = Math.sin(lat);
  const py = v[1] * cl + v[2] * sl;
  const pz = -v[1] * sl + v[2] * cl;
  const cg = Math.cos(lon);
  const sg = Math.sin(lon);
  return [v[0] * cg + pz * sg, py, -v[0] * sg + pz * cg];
}

/** toEarth as a 3x3 matrix in the column order WebGL expects. */
export function viewToEarthMatrix(lon, lat, out = new Float32Array(9)) {
  const axes = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let i = 0; i < 3; i++) {
    const e = toEarth(axes[i], lon, lat);
    out[i * 3] = e[0];
    out[i * 3 + 1] = e[1];
    out[i * 3 + 2] = e[2];
  }
  return out;
}

/**
 * Where a view-space point lands on screen, in limb radii with y up.
 * `front` is false once a surface point has gone over the horizon.
 */
export function project(v) {
  const w = CAMERA_K / (CAMERA_DISTANCE - v[2]);
  return { x: v[0] * w, y: v[1] * w, front: v[2] > LIMB_Z };
}

/** The point of the globe seen at a screen position (limb radii, y up), in view space; null off the disc. */
export function unproject(qx, qy) {
  const r2 = qx * qx + qy * qy;
  if (r2 >= 1) return null;
  const s = (CAMERA_K * (CAMERA_DISTANCE - Math.sqrt(1 - r2))) / (r2 + CAMERA_K * CAMERA_K);
  return [qx * s, qy * s, CAMERA_DISTANCE - CAMERA_K * s];
}

/**
 * The direction of the sun in view space, from two angles in radians:
 *   phase    how far the sun is from the point exactly behind Earth. 0 hides it behind the
 *            planet, EARTH_ANGLE puts it on the limb, π/2 lights the globe from the side and
 *            π puts it behind the camera, for a full Earth.
 *   azimuth  where around the disc it is: 0 on the right, π/2 at the top.
 */
export function sunDirection(phase, azimuth) {
  const s = Math.sin(phase);
  return [s * Math.cos(azimuth), s * Math.sin(azimuth), -Math.cos(phase)];
}

/** The phase that puts the centre of the sun `rho` limb radii from the centre of the disc. */
export const phaseAtLimbDistance = (rho) => Math.atan(rho / CAMERA_K);

/** The reverse of sunDirection: the two angles of a view-space direction, as { phase, azimuth }. */
export function sunAngles(v) {
  return { phase: Math.acos(Math.min(1, Math.max(-1, -v[2]))), azimuth: Math.atan2(v[1], v[0]) };
}

/**
 * The direction of the sun in view space when it stands straight above the place
 * (sunLat, sunLon) on Earth and the camera is above (lon, lat). All four in radians.
 * The sun is so far away that it is in the same direction from the camera as from the ground.
 */
export function sunFromOverhead(sunLat, sunLon, lon, lat) {
  const c = Math.cos(sunLat);
  return toView([c * Math.sin(sunLon), Math.sin(sunLat), c * Math.cos(sunLon)], lon, lat);
}

/** The reverse: the place that has the sun overhead, as { lat, lon }, when the camera above (lon, lat) sees it in the direction `v`. */
export function overheadFromSun(v, lon, lat) {
  const e = toEarth(v, lon, lat);
  return { lat: Math.asin(Math.min(1, Math.max(-1, e[1]))), lon: Math.atan2(e[0], e[2]) };
}

/**
 * The sun for a camera that stays above one place, by the time of day there.
 *   hour  how far Earth has turned since midnight on the camera's meridian, in radians: π at noon
 *   lat   the camera's latitude
 *   decl  the sun's declination: the latitude it is overhead at, set by the season
 * At midnight the sun is behind the planet, above or below the middle of the disc by lat + decl;
 * it comes out to the right, passes behind the camera at noon and returns from the left.
 */
export function sunAtHour(hour, lat, decl) {
  return sunFromOverhead(decl, Math.PI - hour, 0, lat);
}

/** The reverse: the time of day and the season, as { hour, decl }, at which a camera at latitude `lat` sees the sun in the direction `v`. */
export function hourFromSun(v, lat) {
  const overhead = overheadFromSun(v, 0, lat);
  const hour = Math.PI - overhead.lon;
  return { hour: hour - 2 * Math.PI * Math.floor(hour / (2 * Math.PI)), decl: overhead.lat };
}

/**
 * How high the sun stands, as the sine of its elevation, at the point of the limb an angle
 * `around` (radians) round the disc from the sun's own azimuth. Zero is sunrise there. Below
 * zero the ground is dark and Earth's shadow stands elevation² / 2 radii tall in the air
 * above it: that height decides whether the limb glows white, amber, or only as a thin blue line.
 */
export const sunElevationAtLimb = (phase, around) =>
  Math.sin(phase) * Math.cos(EARTH_ANGLE) * Math.cos(around) - Math.sin(EARTH_ANGLE) * Math.cos(phase);

/** The reverse: how far round the limb from the sun's azimuth the sun stands at that elevation. Clamped to what the limb offers. */
export function limbAngleForSunElevation(phase, sinElevation) {
  const cosAround = (Math.sin(EARTH_ANGLE) * Math.cos(phase) + sinElevation) / (Math.sin(phase) * Math.cos(EARTH_ANGLE));
  return Math.acos(Math.min(1, Math.max(-1, cosAround)));
}

/**
 * What is left of white sunlight after it has passed Earth at `b` radii from the centre
 * (b ≥ 1 clears the ground). `depth` is how deep the layers of air are drawn: 1 on a globe.
 */
export function grazingLight(b, depth = 1) {
  if (b < 1) return [0, 0, 0];
  const column = (height) => 2 * Math.sqrt((Math.PI / 2) * (b / height)) * Math.exp(-(b - 1) / height);
  const rayleigh = column(AIR.rayleighHeight * depth);
  const mie = column(AIR.mieHeight * depth) * AIR.mieDepth * AIR.mieExtinction;
  return AIR.rayleighDepth.map((depth) => Math.exp(-depth * rayleigh - mie));
}

/**
 * How the sun looks to the camera for a given direction:
 *   x, y     its centre on screen in limb radii (y up)
 *   inFrame  false when it is beside or behind the camera
 *   visible  the share of its disc that clears the limb, 0 to 1
 *   tint     its colour after the air it shines through
 */
export function sunOnScreen(sun, airDepth = 1) {
  if (sun[2] > -0.02) return { x: 0, y: 0, inFrame: false, visible: 0, tint: [1, 1, 1] };
  const w = CAMERA_K / -sun[2];
  const x = sun[0] * w;
  const y = sun[1] * w;
  const rho = Math.hypot(x, y);
  // The limb is nearly straight across so small a disc: the part above it is a circular segment.
  const h = Math.max(-1, Math.min(1, (rho - 1) / SUN_RADIUS));
  const visible = Math.min(1, Math.max(0, 0.5 + (h * Math.sqrt(1 - h * h) + Math.asin(h)) / Math.PI));
  // The light comes, on average, from the middle of the part that shows.
  const seen = Math.max(rho, 1) + SUN_RADIUS * 0.5 * (1 - visible);
  const b = (CAMERA_DISTANCE * seen) / Math.sqrt(seen * seen + CAMERA_K * CAMERA_K);
  return { x, y, inFrame: true, visible, tint: grazingLight(Math.max(b, 1), airDepth) };
}
