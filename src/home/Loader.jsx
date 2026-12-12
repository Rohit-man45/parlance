import { useEffect, useRef } from 'react';
import { NARROW, restRadius, unit } from './canvas.js';
import { HEAD_START, sunAt, sunEmerging } from './sun.js';

/**
 * The opening sequence, matched directly to Kaito Note's loader:
 *   0.00 -> 1.15s : crisp hairline ring + rolling 3-digit odometer (000 -> 100)
 *                   while the dim blue-teal orb awakens inside the ring
 *   1.15 -> 2.15s : digits dissolve, center crosshair & ticks appear, orb expands
 *                   to full hero radius and brightens as four sweeping arcs unfurl
 *   2.15 -> 2.75s : vertical meridian locks at x = 50% (half-sphere reveal) and
 *                   the loader hands seamlessly over to the resting hero
 *
 * Drives the shared WebGL Sphere ref directly so there is no second context
 * and zero seam between loader and hero. `view` is the hero's view of Earth
 * (LANG_VIEW in sun.js): the loader runs the end of its night, and the hero
 * takes over as the first sliver of the sun shows over the limb.
 *
 * It is not played for a visitor who asked for less motion (Home does not mount it), nor on a
 * computer without a graphics card (it ends itself at once): there the page simply opens.
 */

const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const DIGITS_HUNDRED = ['0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '1'];
const DIGITS_TEN = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const DIGITS_ONE = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

export default function Loader({ sphereRef, view, onReveal, onDone }) {
  const viewRef = useRef(view);
  const rootRef = useRef(null);
  const hundredRef = useRef(null);
  const tenRef = useRef(null);
  const oneRef = useRef(null);
  const progressRef = useRef(null);
  const ringRef = useRef(null);
  const crossRef = useRef(null);
  const arcsRef = useRef(null);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useEffect(() => {
    // Home does not mount this for a visitor who asked for less motion (see opening.js).
    const T_COUNT = 1150;
    const T_EXPAND = 2150;
    const T_DONE = 2750;
    const started = performance.now();
    let revealed = false;
    let finished = false;
    let frame = 0;
    let safety = 0;

    const heroRadius = () => restRadius(window.innerWidth);
    const smallRadius = () => {
      const vw = window.innerWidth;
      return unit(vw) * (vw <= NARROW ? 80 : 100);
    };

    /** Ends the opening: the sphere at rest in the hero, the page revealed, the loader gone. */
    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(frame);
      clearTimeout(safety);
      const vw = window.innerWidth;
      // Where the hero's own clock starts: before first light where time runs, at first light where it stands still.
      const seconds = document.documentElement.classList.contains('no-gpu') ? 0 : -HEAD_START;
      sphereRef.current?.set({
        x: vw / 2,
        y: window.innerHeight / 2,
        r: heroRadius(),
        clip: vw / 2,
        alpha: 1,
        dim: 0,
        ...sunAt(viewRef.current, seconds),
      });
      if (!revealed) {
        revealed = true;
        onReveal?.();
      }
      onDone?.();
    };

    const tick = (now) => {
      const elapsed = now - started;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cx = vw / 2;
      const cy = vh / 2;
      const r0 = smallRadius();
      const r1 = heroRadius();

      // Phase 1: rolling odometer 000 -> 100 + ring + awakening orb
      const pCount = clamp(elapsed / T_COUNT, 0, 1);
      const countEase = easeInOutCubic(pCount);
      const val = countEase * 100;
      const stepPct = 100 / 11; // 11 rows per column

      // Hundreds column flips cleanly near 100; tens tracks 0..10; ones rolls fast and lands on 0
      const hPos = clamp((val - 88) / 12, 0, 1) * 10;
      const tPos = (val / 100) * 10;
      const oPos = ((val * 2.5) % 10) * (1 - clamp((val - 92) / 8, 0, 1)) + clamp((val - 92) / 8, 0, 1) * 10;

      if (hundredRef.current) hundredRef.current.style.transform = `translate3d(0, ${-(hPos * stepPct)}%, 0)`;
      if (tenRef.current) tenRef.current.style.transform = `translate3d(0, ${-(tPos * stepPct)}%, 0)`;
      if (oneRef.current) oneRef.current.style.transform = `translate3d(0, ${-(oPos * stepPct)}%, 0)`;

      // Phase 2: expand orb + draw pinwheel arcs
      const pExpand = clamp((elapsed - T_COUNT) / (T_EXPAND - T_COUNT), 0, 1);
      const expandEase = easeOutExpo(pExpand);

      // Phase 3: meridian lock + handoff to hero
      const pLock = clamp((elapsed - T_EXPAND) / (T_DONE - T_EXPAND), 0, 1);
      const lockEase = easeInOutCubic(pLock);

      if (progressRef.current) {
        const fadeOut = 1 - clamp((elapsed - (T_COUNT - 80)) / 240, 0, 1);
        progressRef.current.style.opacity = String(fadeOut);
      }

      if (ringRef.current) {
        const ringScale = 1 + expandEase * ((r1 / r0) - 1);
        const ringAlpha = (1 - lockEase) * (0.45 + 0.35 * clamp(pCount * 2, 0, 1));
        ringRef.current.style.transform = `scale(${ringScale.toFixed(4)})`;
        ringRef.current.style.opacity = String(ringAlpha.toFixed(3));
      }

      if (crossRef.current) {
        const crossIn = clamp((elapsed - T_COUNT + 40) / 220, 0, 1);
        const crossOut = 1 - clamp((elapsed - (T_EXPAND - 120)) / 360, 0, 1);
        crossRef.current.style.opacity = String((crossIn * crossOut).toFixed(3));
      }

      if (arcsRef.current) {
        const arcProgress = clamp((elapsed - (T_COUNT + 120)) / 880, 0, 1);
        const arcEase = easeOutExpo(arcProgress);
        const arcFade = 1 - lockEase;
        arcsRef.current.style.setProperty('--arc', String(arcEase.toFixed(4)));
        arcsRef.current.style.opacity = String((clamp(arcProgress * 3, 0, 1) * arcFade).toFixed(3));
      }

      // Drive the shared WebGL sphere directly
      const orbWake = clamp((pCount - 0.32) / 0.68, 0, 1);
      const r = r0 + (r1 - r0) * expandEase;
      const dim = 1 - easeInOutCubic(clamp((elapsed - (T_COUNT + 150)) / 850, 0, 1));
      const clip = pLock > 0 ? cx * lockEase : -1;
      const alpha = orbWake * 0.96;
      // The sun starts hidden behind the top of the planet, where it lights the air above the limb,
      // and travels its own path to one o'clock while the sphere opens: the page appears as it rises.
      const sun = sunEmerging(viewRef.current, easeInOutCubic(clamp((elapsed - T_COUNT * 0.55) / (T_DONE - T_COUNT * 0.55), 0, 1)));
      sphereRef.current?.set({ x: cx, y: cy, r, clip, alpha: Math.min(1, alpha + expandEase * 0.15), dim, ...sun });

      if (pLock > 0.35 && !revealed) {
        revealed = true;
        onReveal?.();
      }

      if (rootRef.current) {
        rootRef.current.style.opacity = String((1 - lockEase).toFixed(3));
      }

      if (elapsed < T_DONE) frame = requestAnimationFrame(tick);
      else finish();
    };

    if (document.documentElement.classList.contains('no-gpu')) {
      // Without a graphics card (Sphere.jsx marks the page) every frame of this sequence takes the
      // processor a good part of a second: it would be a slideshow that keeps the page waiting.
      // The page opens at once instead. (From a timer, so the page's own first effects have run.)
      safety = setTimeout(finish, 0);
    } else {
      frame = requestAnimationFrame(tick);
      // The sequence is driven by animation frames, and a browser sends none to a tab opened in the
      // background or a preview that is not on screen. The page must not wait behind its loader for them.
      safety = setTimeout(finish, T_DONE + 1500);
    }

    const onKey = (e) => {
      if (e.key === 'Escape') finish();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(safety);
      window.removeEventListener('keydown', onKey);
    };
  }, [sphereRef, onReveal, onDone]);

  return (
    <div ref={rootRef} className="loader" role="status" aria-label="Parlance">
      <div ref={ringRef} className="loader-ring" aria-hidden="true">
        <svg viewBox="0 0 200 200" fill="none">
          <circle cx="100" cy="100" r="99" stroke="currentColor" strokeWidth="0.9" />
        </svg>
      </div>

      <div ref={progressRef} className="loader-count" aria-hidden="true">
        <span className="loader-col" ref={hundredRef}>
          {DIGITS_HUNDRED.map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </span>
        <span className="loader-col" ref={tenRef}>
          {DIGITS_TEN.map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </span>
        <span className="loader-col" ref={oneRef}>
          {DIGITS_ONE.map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </span>
      </div>

      <div ref={crossRef} className="loader-cross" aria-hidden="true">
        <span className="loader-cross-h" />
        <span className="loader-cross-v" />
        <span className="loader-tick loader-tick-t1" />
        <span className="loader-tick loader-tick-t2" />
        <span className="loader-tick loader-tick-b1" />
        <span className="loader-tick loader-tick-b2" />
      </div>

      <svg ref={arcsRef} className="loader-arcs" viewBox="0 0 1000 1000" fill="none" aria-hidden="true">
        {/* Four sweeping tangent arcs that unfurl outward from center (500,500) like a pinwheel */}
        <circle className="loader-arc" cx="250" cy="500" r="250" transform="rotate(0 250 500)" />
        <circle className="loader-arc" cx="750" cy="500" r="250" transform="rotate(180 750 500)" />
        <circle className="loader-arc" cx="500" cy="250" r="250" transform="rotate(90 500 250)" />
        <circle className="loader-arc" cx="500" cy="750" r="250" transform="rotate(-90 500 750)" />
      </svg>
    </div>
  );
}
