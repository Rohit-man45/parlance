import { useEffect, useRef } from 'react';
import ScenePicture from './ScenePicture.jsx';
import { SCENE_SPECS } from './sceneSpecs.js';

/**
 * The picture at the top of a situation's card.
 *
 * A situation's plate says what the situation is: a line drawing of it (ScenePicture.jsx: a
 * cup for the café, a map and a route for finding your way) stands in front of a quiet ground
 * woven from the letters of the language being learned. The ground is texture and nothing
 * more, so it is drawn once and stands still; the drawing is what the eye should find.
 *
 *   - `glyph-fluid` / `glyph-voice` / `glyph-orbs`: the three weaves of the ground, made of
 *     characters from the language the learner is studying (Spanish, Japanese, Hindi, French,
 *     German, Italian, Portuguese, English).
 *   - `orbital-globe`: the card that leads to the Explore page has no drawing in front: its
 *     picture is a turning dotted globe with orbits and city beacons.
 *
 * Performance:
 *   - A situation's plate is painted once, and again only when its size or language changes.
 *   - The globe turns at about 24 frames a second while it is on screen (IntersectionObserver),
 *     and holds one frame under `prefers-reduced-motion: reduce`.
 */

const LANG_CHARS = {
  es: ' .,:;=+*?%$#ñáéíóú¿¡ESPAÑOLHOLA',
  fr: ' .,:;=+*?%$#éèêçàœFRANÇAISBONJOUR',
  de: ' .,:;=+*?%$#äöüßDEUTSCHHALLO',
  it: ' .,:;=+*?%$#àèéìòùITALIANOCIAO',
  pt: ' .,:;=+*?%$#ãõçáéPORTUGUÊSOLÁ',
  hi: ' .,:;=+*?%$#अआइईउकखगघनमस्तेहिन्दी',
  ja: ' .,:;=+*?%$#あいうえおかきくけこ語話日本語',
  en: ' .,:;=+*?%$#PARLANCEVOICESPEAK',
};

function drawBackdrop(ctx, w, h, spec) {
  const grad = ctx.createLinearGradient(0, 0, w * 0.9, h);
  grad.addColorStop(0, spec.bg0);
  grad.addColorStop(1, spec.bg1);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const g1 = ctx.createRadialGradient(w * 0.24, h * 0.20, 0, w * 0.24, h * 0.20, Math.max(w, h) * 0.72);
  g1.addColorStop(0, spec.glowA);
  g1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h);

  const g2 = ctx.createRadialGradient(w * 0.82, h * 0.86, 0, w * 0.82, h * 0.86, Math.max(w, h) * 0.66);
  g2.addColorStop(0, spec.glowB);
  g2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, w, h);
}

/** The ground of a situation's plate: a field of characters, denser where its weave runs. */
function drawGlyphField(ctx, w, h, t, spec, lang) {
  const chars = LANG_CHARS[lang] || LANG_CHARS.en;
  const cellX = w > 420 ? 12.5 : 11;
  const cellY = w > 420 ? 14 : 12.5;
  const cols = Math.ceil(w / cellX);
  const rows = Math.ceil(h / cellY);
  const s = spec.seed;
  const low = spec.glyphLow;
  const hi = spec.glyphHi;

  ctx.font = `500 ${Math.round(cellY * 0.76)}px ui-monospace, "SF Mono", "Noto Sans Devanagari Variable", "Hiragino Sans", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Precompute moving fluid blob centers for organic Maple Research / Velum silhouette motion
  const blobs = [
    { x: 0.30 + 0.14 * Math.sin(t * 0.42 + s), y: 0.42 + 0.16 * Math.cos(t * 0.36 + s), r: 0.32 },
    { x: 0.70 + 0.15 * Math.cos(t * 0.34 + s * 1.7), y: 0.52 + 0.14 * Math.sin(t * 0.48 + s), r: 0.34 },
    { x: 0.50 + 0.18 * Math.sin(t * 0.28 + s * 2.3), y: 0.34 + 0.18 * Math.cos(t * 0.40 + s * 1.4), r: 0.28 },
  ];

  for (let row = 0; row < rows; row++) {
    const ny = (row + 0.5) / rows;
    for (let col = 0; col < cols; col++) {
      const nx = (col + 0.5) / cols;
      let v = 0;

      if (spec.mode === 'glyph-voice') {
        // Conversational voice dual-harmonic wavefield (inspired by Maple Research voice cards)
        const wave1 = Math.sin(nx * 5.8 + t * 0.75 + s) * 0.18;
        const wave2 = Math.cos(nx * 10.4 - t * 0.55 + s * 2.1) * 0.08;
        const wave3 = Math.sin(nx * 3.1 + ny * 4.0 + t * 0.42) * 0.10;
        const dist = Math.abs(ny - (0.50 + wave1 + wave2));
        const band = Math.exp(-dist * dist * 16.5);
        const ripple = 0.5 + 0.5 * Math.sin(nx * 14.0 + ny * 9.0 - t * 0.9 + s + wave3 * 5.0);
        v = band * (0.48 + 0.52 * ripple);
      } else if (spec.mode === 'glyph-orbs') {
        // Organic undulating metaball contours (Maple Research fluid shapes)
        let field = 0;
        for (const b of blobs) {
          const dx = (nx - b.x) * (w / Math.max(1, h));
          const dy = ny - b.y;
          field += (b.r * b.r) / (dx * dx + dy * dy + 0.036);
        }
        // Sculpt hollow organic voids inside dense fluid rings like Maple Research!
        const ring = Math.max(0, 1 - Math.abs(field - 1.55) * 1.15);
        const core = field > 2.35 ? 0 : Math.min(1, Math.max(0, (field - 0.85) * 0.85));
        v = Math.max(ring * 0.95, core * 0.72);
      } else {
        // Velum sweeping weather / atmospheric glyph currents
        const sx = nx * 3.8 + s;
        const sy = ny * 3.1 + s * 0.7;
        const f1 = Math.sin(sx + Math.cos(sy * 1.2 + t * 0.45) * 1.3 + t * 0.32);
        const f2 = Math.cos(sy * 1.5 - Math.sin(sx * 1.1 - t * 0.38) * 1.25 - t * 0.25);
        const f3 = Math.sin((nx - ny) * 6.0 + t * 0.48 + s);
        const combined = (f1 * 0.46 + f2 * 0.38 + f3 * 0.16) * 0.5 + 0.5;
        // Carve bold negative-space organic currents so text glyphs read like graphic art!
        v = combined < 0.44 ? 0 : Math.min(1, (combined - 0.44) / 0.52);
      }

      if (v < 0.08) continue;

      // Deterministic glyph choice modulated by density & subtle shimmer
      const hash = Math.abs(Math.sin((col + 13.7) * 12.9898 + (row + 7.3) * 78.233 + Math.floor(t * 1.8) * 0.15 + s));
      const idx = Math.min(chars.length - 1, Math.max(1, Math.floor(v * (chars.length - 2) + hash * 2.2)));
      const ch = chars[idx];
      if (ch === ' ') continue;

      const mix = Math.min(1, Math.pow(v, 1.15));
      const r = Math.round(low[0] + (hi[0] - low[0]) * mix);
      const g = Math.round(low[1] + (hi[1] - low[1]) * mix);
      const b = Math.round(low[2] + (hi[2] - low[2]) * mix);
      // Kept faint: the drawing in front is what should be seen first.
      const alpha = ((0.16 + mix * 0.76) * 0.46).toFixed(2);
      ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
      ctx.fillText(ch, (col + 0.5) * cellX, (row + 0.5) * cellY);
    }
  }

  // A pool of the plate's own dark behind the middle, where the drawing stands.
  const pool = ctx.createRadialGradient(w * 0.5, h * 0.52, 0, w * 0.5, h * 0.52, Math.max(w * 0.42, h * 0.62));
  pool.addColorStop(0, spec.shade);
  pool.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, w, h);
}

/** Live 3D rotating dotted Earth + orbital satellite tracks (Image 1 & Image 2 inspired for World Spotlight). */
function drawOrbitalGlobe(ctx, w, h, t, spec) {
  const cx = w * 0.72;
  const cy = h * 0.48;
  const R = Math.min(w * 0.42, h * 0.44);
  const rot = t * 0.16;
  const tilt = 0.34;
  const [sr, sg, sb] = spec.stroke;
  const [ar, ag, ab] = spec.accent;

  // Electric atmospheric Earth rim glow
  const atmo = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R * 1.38);
  atmo.addColorStop(0, 'rgba(20, 96, 200, 0.16)');
  atmo.addColorStop(0.55, `rgba(${sr},${sg},${sb},0.34)`);
  atmo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = atmo;
  ctx.fillRect(0, 0, w, h);

  const project = (lat, lon, radius = R) => {
    const cl = Math.cos(lat);
    const x0 = cl * Math.sin(lon + rot);
    const y0 = Math.sin(lat);
    const z0 = cl * Math.cos(lon + rot);
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    const y1 = y0 * ct - z0 * st;
    const z1 = y0 * st + z0 * ct;
    return { x: cx + x0 * radius, y: cy - y1 * radius, z: z1 };
  };

  // Faint lat/lon meridian mesh
  ctx.lineWidth = 0.8;
  for (let latDeg = -60; latDeg <= 60; latDeg += 30) {
    const lat = (latDeg * Math.PI) / 180;
    ctx.strokeStyle = `rgba(${sr},${sg},${sb},0.16)`;
    ctx.beginPath();
    let open = false;
    for (let s = 0; s <= 64; s++) {
      const p = project(lat, (s / 64) * Math.PI * 2);
      if (p.z > 0) {
        if (!open) {
          ctx.moveTo(p.x, p.y);
          open = true;
        } else {
          ctx.lineTo(p.x, p.y);
        }
      } else {
        open = false;
      }
    }
    ctx.stroke();
  }

  // Crisp 3D dotted telemetry grid across the globe hemisphere (Image 1 aesthetic)
  for (let latDeg = -70; latDeg <= 70; latDeg += 14) {
    const lat = (latDeg * Math.PI) / 180;
    const step = Math.max(12, Math.round(14 / Math.max(0.25, Math.cos(lat))));
    for (let lonDeg = 0; lonDeg < 360; lonDeg += step) {
      const p = project(lat, (lonDeg * Math.PI) / 180);
      if (p.z <= 0.05) continue;
      const a = 0.14 + p.z * 0.56;
      ctx.fillStyle = `rgba(${sr},${sg},${sb},${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 0.9 + p.z * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Crisp glowing horizon silhouette rim
  ctx.strokeStyle = `rgba(${sr},${sg},${sb},0.62)`;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();

  // Tilted orbital trajectory ring with glowing satellite & city beacons
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.34);
  ctx.strokeStyle = 'rgba(218, 246, 255, 0.36)';
  ctx.setLineDash([3, 5]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, 0, R * 1.38, R * 0.42, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  const satA = t * 0.65;
  const sx = Math.cos(satA) * R * 1.38;
  const sy = Math.sin(satA) * R * 0.42;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Pulsing golden/cyan hub beacons locked on the 3D sphere
  const hubs = [
    [0.52, -0.4],
    [0.18, 0.9],
    [-0.36, -0.9],
    [0.42, 2.1],
  ];
  for (const [lat, lon] of hubs) {
    const p = project(lat, lon);
    if (p.z < 0.18) continue;
    ctx.strokeStyle = `rgba(${ar},${ag},${ab},${(0.45 * p.z).toFixed(2)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(${ar},${ag},${ab},0.95)`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
}


export default function ScenePlate({ id, lang = 'es' }) {
  const canvasRef = useRef(null);
  const spec = SCENE_SPECS[id] ?? SCENE_SPECS.custom;
  const turning = spec.mode === 'orbital-globe';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let visible = false;
    let lastDraw = 0;
    const start = performance.now();

    const fit = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w, h };
    };

    const renderFrame = (now) => {
      const { w, h } = fit();
      const t = reduced || !turning ? 1.8 : (now - start) / 1000;
      drawBackdrop(ctx, w, h, spec);
      if (turning) drawOrbitalGlobe(ctx, w, h, t, spec);
      else drawGlyphField(ctx, w, h, t, spec, lang);
    };

    const tick = (now) => {
      rafId = 0;
      if (!visible || document.hidden) return;
      if (now - lastDraw >= 40) {
        renderFrame(now);
        lastDraw = now;
      }
      rafId = requestAnimationFrame(tick);
    };

    renderFrame(performance.now());

    // Only the globe moves, and only while it can be seen.
    const io =
      turning && !reduced && typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            ([entry]) => {
              visible = Boolean(entry?.isIntersecting);
              if (visible && !rafId) {
                lastDraw = 0;
                rafId = requestAnimationFrame(tick);
              } else if (!visible && rafId) {
                cancelAnimationFrame(rafId);
                rafId = 0;
              }
            },
            { rootMargin: '80px' },
          )
        : null;
    io?.observe(canvas);

    // A plate that is laid out later (fonts arriving, a card opening) is painted again at its new size.
    const sized = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => renderFrame(performance.now())) : null;
    sized?.observe(canvas);

    return () => {
      cancelAnimationFrame(rafId);
      io?.disconnect();
      sized?.disconnect();
    };
  }, [spec, lang, turning]);

  return (
    <div className={`scene-plate is-${spec.theme}`} style={{ '--pic': `rgb(${spec.glyphHi?.join(' ') ?? '255 255 255'})` }} aria-hidden="true">
      <canvas ref={canvasRef} className="plate-canvas" />
      {!turning && <ScenePicture id={SCENE_SPECS[id] ? id : 'custom'} />}
      <div className="plate-sheen" />
    </div>
  );
}
