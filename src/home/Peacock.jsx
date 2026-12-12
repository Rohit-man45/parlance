/**
 * Precision celestial & observatory geometry framing the 4K 3D Earth in the hero.
 *
 * Designed for razor-crisp architectural balance and genuine 3D orbital depth:
 *   - SVG planetary occlusion mask (#pk-earth-cut) hides back-hemisphere orbital arcs behind Earth
 *   - finely graduated equatorial vernier ring (72 precision degree ticks) rotating at observatory pace
 *   - sunlit atmospheric horizon calibration brackets hugging Earth's blue limb
 *   - dual counter-inclined 3D orbital planes (-18 deg primary, +30 deg transfer) with luminous
 *     orbiting beacons that visibly pass in front of Earth and eclipse behind its opposite limb
 *   - zero wire clutter behind text (clean radial veil over the bottom-left headline)
 */
import { SUNRISE_AZIMUTH } from './sun.js';

const BOX = '-300 -300 600 600';

const pt = (deg, radius) => {
  const rad = (deg * Math.PI) / 180;
  return [Number((Math.cos(rad) * radius).toFixed(2)), Number((-Math.sin(rad) * radius).toFixed(2))];
};

function arcPath(radius, a1, a2) {
  const [x1, y1] = pt(a1, radius);
  const [x2, y2] = pt(a2, radius);
  const large = Math.abs(a2 - a1) > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${large} 0 ${x2} ${y2}`;
}

/** 72 crisp equatorial degree ticks around r = 148 (cardinal, 30 deg major, 5 deg vernier). */
const VERNIER_TICKS = Array.from({ length: 72 }, (_, i) => {
  const deg = i * 5;
  const cardinal = deg % 90 === 0;
  const major = !cardinal && deg % 30 === 0;
  const rIn = cardinal ? 143 : major ? 145 : 147;
  const rOut = cardinal ? 154.5 : major ? 151.5 : 149.2;
  const [x1, y1] = pt(deg, rIn);
  const [x2, y2] = pt(deg, rOut);
  const kind = cardinal ? 'is-cardinal' : major ? 'is-major' : 'is-minor';
  return { deg, x1, y1, x2, y2, kind };
});

/** Four delicate diagonal observatory crosshairs at 45/135/225/315 deg. */
const RETICLES = [45, 135, 225, 315].map((deg) => {
  const [x, y] = pt(deg, 174);
  return { deg, x, y };
});

const [limbTopX, limbTopY] = pt(56, 108.5);
const [limbBotX, limbBotY] = pt(-56, 108.5);

export default function Peacock() {
  return (
    <>
      {/* Calm precision vernier & outer horizon frame */}
      <svg className="pk pk-base" viewBox={BOX} aria-hidden="true">
        <circle className="pk-line pk-line-faint" cx="0" cy="0" r="196" />
        <g className="pk-spin-slow">
          <circle className="pk-line pk-line-dash" cx="0" cy="0" r="148" />
          {VERNIER_TICKS.map((t) => (
            <line key={t.deg} className={`pk-tick ${t.kind}`} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} />
          ))}
        </g>
        {RETICLES.map((r) => (
          <g key={r.deg} className="pk-reticle" transform={`translate(${r.x} ${r.y})`}>
            <line x1="-3.2" y1="0" x2="3.2" y2="0" />
            <line x1="0" y1="-3.2" x2="0" y2="3.2" />
          </g>
        ))}
      </svg>

      {/* Depth-occluded 3D inclined orbits + sunlit horizon brackets */}
      <div className="pk-veil">
        <svg className="pk pk-fan" viewBox={BOX} aria-hidden="true">
          <defs>
            {/* Planetary body occlusion mask so back orbital halves vanish cleanly behind Earth */}
            <mask id="pk-earth-cut" maskUnits="userSpaceOnUse" x="-300" y="-300" width="600" height="600">
              <rect x="-300" y="-300" width="600" height="600" fill="#fff" />
              <circle cx="0" cy="0" r="100.8" fill="#000" />
            </mask>

            <linearGradient id="pk-orbit-grad" x1="-144" y1="0" x2="144" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#8ce4ff" stopOpacity="0.06" />
              <stop offset="48%" stopColor="#9ee8ff" stopOpacity="0.46" />
              <stop offset="82%" stopColor="#e8f9ff" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#68c6ff" stopOpacity="0.16" />
            </linearGradient>

            <linearGradient id="pk-limb-grad" x1="0" y1="-108" x2="0" y2="108" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#7cdbff" stopOpacity="0.06" />
              <stop offset="38%" stopColor="#a8eeff" stopOpacity="0.58" />
              <stop offset="50%" stopColor="#ffffff" stopOpacity="0.78" />
              <stop offset="62%" stopColor="#a8eeff" stopOpacity="0.58" />
              <stop offset="100%" stopColor="#7cdbff" stopOpacity="0.06" />
            </linearGradient>
          </defs>

          {/* Atmospheric limb calibration brackets, turned so the bright one is centred on the rising sun */}
          <g transform={`rotate(${-SUNRISE_AZIMUTH})`}>
            <path className="pk-limb-sun" d={arcPath(108.5, -56, 56)} stroke="url(#pk-limb-grad)" />
            <path className="pk-arc pk-arc-echo" d={arcPath(108.5, 148, 212)} />
            <circle className="pk-node is-pin" cx={limbTopX} cy={limbTopY} r="1.25" />
            <circle className="pk-node is-pin" cx={limbBotX} cy={limbBotY} r="1.25" />
          </g>

          {/* Secondary high-inclination transfer orbit (+30 deg, occluded behind Earth) */}
          <g className="pk-tilt-alt">
            <path className="pk-orbit-back" mask="url(#pk-earth-cut)" d="M 164 0 A 164 46 0 0 0 -164 0" />
            <path className="pk-orbit-alt-front" d="M -164 0 A 164 46 0 0 0 164 0" />
            <g className="pk-sat-warm">
              <circle className="pk-node is-warm" cx="0" cy="0" r="1.65" />
              <circle className="pk-node-halo is-warm-halo" cx="0" cy="0" r="4.5" />
            </g>
          </g>

          {/* Primary equatorial-inclined satellite orbit (-18 deg, occluded behind Earth) */}
          <g className="pk-tilt">
            <path className="pk-orbit-back" mask="url(#pk-earth-cut)" d="M 144 0 A 144 42 0 0 0 -144 0" />
            <path className="pk-orbit-front" d="M -144 0 A 144 42 0 0 0 144 0" stroke="url(#pk-orbit-grad)" />
            <g className="pk-sat-glide">
              <circle className="pk-node is-accent" cx="0" cy="0" r="2.1" />
              <circle className="pk-node-halo" cx="0" cy="0" r="6" />
            </g>
          </g>
        </svg>
      </div>
    </>
  );
}
