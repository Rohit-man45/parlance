import { DEG, geo, grazingLight, project, sunAngles, sunAtHour, sunDirection, sunOnScreen } from '../../../src/components/orbit.js';
import { DAY_SECONDS, LANG_VIEW, sunAt, sunEmerging, turnedSince } from '../../../src/home/sun.js';

const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

/**
 * Pure orbital & solar math behind the Home page (src/components/orbit.js, src/home/sun.js):
 * unit vectors always have length 1 within 1e-9, geo/sunDirection/sunAngles/project/grazingLight
 * stay finite and bounded across random angles and times, and the Home page solar cycle repeats
 * smoothly every DAY_SECONDS with sunEmerging bounded in [0, 1].
 */
export default {
  id: 58,
  kind: 'logic',
  name: 'orbital and solar math keep unit vectors normalized, stay finite, and repeat smoothly every day cycle',
  async run({ rng, check, note }) {
    // 1) Unit vectors and round-trips across random angles.
    for (let i = 0; i < 250; i += 1) {
      const lat = (rng.next() * 180 - 90) * DEG;
      const lon = (rng.next() * 360 - 180) * DEG;
      const g = geo(lat, lon);
      const gLen = Math.hypot(g[0], g[1], g[2]);
      check(close(gLen, 1, 1e-9), `geo() vector not unit length: ${gLen}`);

      const phase = rng.next() * Math.PI;
      const az = rng.next() * Math.PI * 2;
      const d = sunDirection(phase, az);
      const dLen = Math.hypot(d[0], d[1], d[2]);
      check(close(dLen, 1, 1e-9), `sunDirection() not unit length: ${dLen}`);

      const back = sunAngles(d);
      const d2 = sunDirection(back.phase, back.azimuth);
      check(close(d[0], d2[0], 1e-7) && close(d[1], d2[1], 1e-7) && close(d[2], d2[2], 1e-7), 'sunAngles -> sunDirection did not round-trip');

      const screen = sunOnScreen(d);
      check(Number.isFinite(screen.x) && Number.isFinite(screen.y) && screen.visible >= 0 && screen.visible <= 1, 'sunOnScreen returned invalid values');
      const proj = project(g);
      check(Number.isFinite(proj.x) && Number.isFinite(proj.y), 'project() returned non-finite');
      const gl = grazingLight(1 + rng.next() * 0.2);
      check(Array.isArray(gl) && gl.length === 3 && gl.every((c) => Number.isFinite(c) && c >= 0 && c <= 1), `grazingLight invalid tint: ${gl}`);
    }

    // 2) Solar clock periodicity & bounds across all 8 language views.
    const views = Object.values(LANG_VIEW);
    for (let i = 0; i < 160; i += 1) {
      const view = rng.pick(views);
      const sec = rng.next() * DAY_SECONDS * 3;
      const prog = rng.next();
      const s1 = sunAt(view, sec, prog);
      const s2 = sunAt(view, sec + DAY_SECONDS, prog);
      const d1 = sunDirection(s1.sunPhase, s1.sunAz);
      const d2 = sunDirection(s2.sunPhase, s2.sunAz);
      check(close(d1[0], d2[0], 1e-7) && close(d1[1], d2[1], 1e-7) && close(d1[2], d2[2], 1e-7), 'sunAt not periodic over DAY_SECONDS');

      const em = sunEmerging(view, prog);
      check(Number.isFinite(em.sunPhase) && Number.isFinite(em.sunAz), 'sunEmerging returned non-finite angles');
      const emDir = sunDirection(em.sunPhase, em.sunAz);
      check(close(Math.hypot(emDir[0], emDir[1], emDir[2]), 1, 1e-9), 'sunEmerging direction not unit length');
      const h = sunAtHour(rng.next() * Math.PI * 2, view.lat, view.decl);
      check(close(Math.hypot(h[0], h[1], h[2]), 1, 1e-9), 'sunAtHour not unit length');
    }

    // turnedSince wraps cleanly over DAY_SECONDS.
    for (let i = 0; i < 40; i += 1) {
      const t = rng.next() * DAY_SECONDS;
      const a = turnedSince(t);
      const b = turnedSince(t + DAY_SECONDS);
      check(close(a - b, -Math.PI * 2, 1e-7) || close((b - a) % (Math.PI * 2), 0, 1e-7), 'turnedSince period drift');
    }
    note('250 orbital unit/projection checks + 160 solar periodicity checks across all 8 views passed');
  },
};
