import { SUNRISE_AZIMUTH } from './sun.js';

/**
 * The drawing beside "How it works": a lesson as a sunrise.
 *
 * The planet in the middle is lit a little further by each of the four steps, from a first
 * sliver of light while you listen to full day once you review. The light comes from the
 * upper right, where the sun rises over the planet at the top of the page.
 *
 * Around the planet there is one small figure per step (`active` is 0 to 3):
 *   listen     waves arriving on the dark side
 *   speak      waves leaving from the lit side
 *   role-play  two voices on one orbit, facing each other
 *   review     marks on a ring, each gap twice as long as the last
 *
 * The outer ring carries a marker for each step, and an arc that has reached the current one.
 */

const DEG = Math.PI / 180;
const PLANET = 92;
const RING = 150;

/** How much of the planet each step has lit: 0 is none, 1 is all of it. */
const LIT = [0.1, 0.38, 0.68, 1];

/** A point at an angle (degrees, clockwise from the right, as SVG turns) and a radius. */
const at = (deg, radius) => [Number((Math.cos(deg * DEG) * radius).toFixed(2)), Number((Math.sin(deg * DEG) * radius).toFixed(2))];

/** A circular arc about the centre, clockwise from a1 to a2. */
function arc(radius, a1, a2) {
  const [x1, y1] = at(a1, radius);
  const [x2, y2] = at(a2, radius);
  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${x2} ${y2}`;
}

/** The four steps sit at the top, right, bottom and left of the outer ring. */
const STEPS = [-90, 0, 90, 180].map((deg, index) => {
  const [x, y] = at(deg, RING);
  const [tx, ty] = at(deg, RING + 20);
  return { x, y, tx, ty, label: `0${index + 1}` };
});

/** Review: the first mark is today, and every gap after it is twice the one before. They sit clear of the step markers. */
const REVIEW_MARKS = [-78, -62, -30, 34, 162];
const REVIEW_RING = 121;

export default function Diagram({ active }) {
  const layer = (index) => `diagram-layer ${active === index ? 'is-on' : ''}`;
  // The edge of the light is an ellipse as wide as (1 - 2 × lit) of the disc: a dark one on
  // the lit half up to half-lit, a bright one on the dark half after that.
  const edge = 1 - 2 * LIT[active];

  return (
    <svg className="pillar-svg" viewBox="-184 -184 368 368" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="dg-night" cx="0" cy="0" r={PLANET} gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0d1836" />
          <stop offset="78%" stopColor="#070d22" />
          <stop offset="100%" stopColor="#0b1a40" />
        </radialGradient>
        <linearGradient id="dg-day" x1={-PLANET} y1="0" x2={PLANET} y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#123a8c" />
          <stop offset="52%" stopColor="#2f86e6" />
          <stop offset="86%" stopColor="#9bd6ff" />
          <stop offset="100%" stopColor="#f2fbff" />
        </linearGradient>
        <linearGradient id="dg-rim" x1={-PLANET} y1="0" x2={PLANET} y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6fb6ff" stopOpacity="0.1" />
          <stop offset="55%" stopColor="#8fd0ff" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#eafaff" stopOpacity="1" />
        </linearGradient>
        <radialGradient id="dg-sun-halo">
          <stop offset="0%" stopColor="#fff3d6" stopOpacity="0.95" />
          <stop offset="28%" stopColor="#ffb766" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#ff7a2a" stopOpacity="0" />
        </radialGradient>
        <filter id="dg-soft" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
        <filter id="dg-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <clipPath id="dg-disc">
          <circle r={PLANET} />
        </clipPath>
        {/* What is lit: the half that faces the sun, less or plus the ellipse at the edge of the light. */}
        <mask id="dg-phase" maskUnits="userSpaceOnUse" x="-110" y="-110" width="220" height="220">
          <g filter="url(#dg-soft)">
            <rect x="0" y="-110" width="110" height="220" fill="#fff" />
            <ellipse className="dg-term" rx={PLANET} ry={PLANET + 6} fill="#000" style={{ transform: `scaleX(${Math.max(edge, 0)})` }} />
            <ellipse className="dg-term" rx={PLANET + 10} ry={PLANET + 10} fill="#fff" style={{ transform: `scaleX(${Math.max(-edge, 0)})` }} />
          </g>
        </mask>
      </defs>

      {/* The instrument: two faint axes, the outer ring, and how far round it the lesson has come */}
      <line className="dg-axis" x1={-RING} y1="0" x2={RING} y2="0" />
      <line className="dg-axis" x1="0" y1={-RING} x2="0" y2={RING} />
      <circle className="dg-ring" r={RING} />
      <circle className="dg-progress" r={RING} pathLength="4" transform="rotate(-90)" style={{ strokeDasharray: `${active} 4` }} />

      {/* Role-play, far side: the half of the shared orbit that passes behind the planet */}
      <g className={layer(2)} transform="rotate(-18)">
        <path className="dg-orbit is-back" d="M 132 0 A 132 44 0 0 0 -132 0" />
        <circle className="dg-voice is-partner" cx="104" cy="-27.1" r="4" />
      </g>

      {/* The planet, turned so that its lit side faces the sunrise */}
      <g transform={`rotate(${-SUNRISE_AZIMUTH})`}>
        <circle className="dg-air" r={PLANET + 2} stroke="url(#dg-rim)" filter="url(#dg-glow)" />
        <circle r={PLANET} fill="url(#dg-night)" />
        <g clipPath="url(#dg-disc)">
          <rect x="-110" y="-110" width="220" height="220" fill="url(#dg-day)" mask="url(#dg-phase)" />
        </g>
        <circle className="dg-limb" r={PLANET} stroke="url(#dg-rim)" />

        {/* Listen: sound arrives on the side still in the dark */}
        <g className={layer(0)}>
          <path className="dg-wave dg-wave-in" d={arc(106, 154, 206)} />
          <path className="dg-wave dg-wave-in" d={arc(118, 157, 203)} />
          <path className="dg-wave dg-wave-in" d={arc(130, 160, 200)} />
        </g>

        {/* Speak: your own voice leaves from the side in the light */}
        <g className={layer(1)}>
          <path className="dg-wave dg-wave-out" d={arc(106, -26, 26)} />
          <path className="dg-wave dg-wave-out" d={arc(118, -23, 23)} />
          <path className="dg-wave dg-wave-out" d={arc(130, -20, 20)} />
        </g>

        {/* The sun, on the ring where it rises; brighter with every step */}
        <g className="dg-sun" transform={`translate(${RING} 0)`} style={{ opacity: 0.45 + 0.55 * LIT[active] }}>
          <circle r="17" fill="url(#dg-sun-halo)" />
          <circle r="3.6" fill="#fff6e2" />
        </g>
      </g>

      {/* Role-play, near side: the other half of the orbit, and you */}
      <g className={layer(2)} transform="rotate(-18)">
        <path className="dg-orbit" d="M -132 0 A 132 44 0 0 0 132 0" />
        <circle className="dg-voice" cx="-104" cy="27.1" r="4.6" />
        <circle className="dg-voice-halo" cx="-104" cy="27.1" r="10" />
      </g>

      {/* Review: the same phrase comes back after a day, then two, then four, then eight */}
      <g className={layer(3)}>
        {REVIEW_MARKS.slice(1).map((deg, i) => (
          <path key={deg} className="dg-gap" d={arc(REVIEW_RING, REVIEW_MARKS[i] + 3, deg - 3)} />
        ))}
        {REVIEW_MARKS.map((deg, i) => {
          const [x, y] = at(deg, REVIEW_RING);
          return <circle key={deg} className={`dg-mark ${i === 0 ? 'is-first' : ''}`} cx={x} cy={y} r={i === 0 ? 4.4 : 3.2} />;
        })}
      </g>

      {/* One marker per step on the outer ring */}
      {STEPS.map((step, index) => (
        <g key={step.label} className={`dg-step ${index === active ? 'is-on' : index < active ? 'is-done' : ''}`}>
          <circle className="dg-step-halo" cx={step.x} cy={step.y} r="9" />
          <circle className="dg-step-dot" cx={step.x} cy={step.y} r="3.4" />
          <text className="dg-step-num" x={step.tx} y={step.ty} textAnchor="middle" dominantBaseline="central">
            {step.label}
          </text>
        </g>
      ))}
    </svg>
  );
}
