import { useEffect, useRef } from 'react';
import { LiquidGlass } from './LiquidGlass.jsx';

/**
 * Physical Snell's-law Liquid Glass water-drop cursor (replaces the native triangular OS arrow).
 *
 * Uses the exact `<LiquidGlass>` squircle-dome Snell refraction + chromatic dispersion
 * engine at a fixed 64x64px border-box (so the Retina displacement map builds ONCE and
 * never re-allocates on hover), scaled cleanly on the GPU via `translate3d(...) scale(s)`:
 *   - idle:  0.62 (~40px crystal optical droplet)
 *   - hover: 1.00 (64px magnifying Snell refraction lens over buttons, links, cards, pins)
 *   - press: 0.84 (tactile compression)
 *   - text:  0.42 (compact crystal focus ring over inputs)
 */
const INTERACTIVE =
  'a, button, select, summary, [role="button"], label.start-cell, label.chrome-lang, .scene-card, .gallery-card, .world-spotlight, .stage-lang-pill, .stage-tab, .world-pin, [data-cursor]';
const TEXT_FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea';

export default function Cursor() {
  const lensRef = useRef(null);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return undefined;

    const el = lensRef.current;
    if (!el) return undefined;

    let x = 0;
    let y = 0;
    let targetX = 0;
    let targetY = 0;
    let scale = 0.62;
    let targetScale = 0.62;
    let isHover = false;
    let isText = false;
    let isDown = false;
    let isLightBg = false;
    let lastNode = null;
    let frame = 0;
    let lastNow = 0;
    let shown = false;

    const computeTargetScale = () => {
      if (isText) return 0.42;
      if (isDown) return isHover ? 0.84 : 0.54;
      if (isHover) return 1.0;
      return 0.62;
    };

    const paint = () => {
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
    };

    const follow = (now) => {
      const dt = lastNow ? Math.min(0.06, Math.max(0.001, (now - lastNow) / 1000)) : 0.016;
      lastNow = now;

      const dx = targetX - x;
      const dy = targetY - y;
      const ds = targetScale - scale;
      const posK = 1 - Math.exp(-dt * 36);
      const scaleK = 1 - Math.exp(-dt * 18);

      x += dx * posK;
      y += dy * posK;
      scale += ds * scaleK;

      if (Math.abs(dx) < 0.08 && Math.abs(dy) < 0.08) {
        x = targetX;
        y = targetY;
      }
      if (Math.abs(ds) < 0.0015) {
        scale = targetScale;
      }

      paint();

      if (x !== targetX || y !== targetY || scale !== targetScale) {
        frame = requestAnimationFrame(follow);
      } else {
        frame = 0;
        lastNow = 0;
      }
    };

    const wake = () => {
      if (!frame) frame = requestAnimationFrame(follow);
    };

    const syncTarget = (node) => {
      if (node === lastNode) return;
      lastNode = node;
      const target = node instanceof Element ? node : null;
      const nextText = Boolean(target?.closest(TEXT_FIELD));
      const nextHover = !nextText && Boolean(target?.closest(INTERACTIVE));
      const nextLight = Boolean(target?.closest('.site-footer, .is-light'));

      if (nextHover !== isHover) {
        isHover = nextHover;
        el.classList.toggle('is-hover', isHover);
      }
      if (nextText !== isText) {
        isText = nextText;
        el.classList.toggle('is-text', isText);
      }
      if (nextLight !== isLightBg) {
        isLightBg = nextLight;
        el.classList.toggle('is-light-bg', isLightBg);
      }
      targetScale = computeTargetScale();
    };

    const move = (event) => {
      if (event.pointerType === 'touch') return;
      targetX = event.clientX;
      targetY = event.clientY;
      syncTarget(event.target);

      if (!shown) {
        shown = true;
        x = targetX;
        y = targetY;
        scale = targetScale;
        paint();
        el.classList.add('is-on');
        document.documentElement.classList.add('has-glass-cursor');
      }
      wake();
    };

    const leave = () => {
      shown = false;
      isDown = false;
      isHover = false;
      isText = false;
      el.classList.remove('is-on', 'is-hover', 'is-text', 'is-down');
      document.documentElement.classList.remove('has-glass-cursor');
    };

    const down = (event) => {
      if (event.pointerType === 'touch') return;
      isDown = true;
      targetScale = computeTargetScale();
      el.classList.add('is-down');
      wake();
    };

    const up = () => {
      if (!isDown) return;
      isDown = false;
      targetScale = computeTargetScale();
      el.classList.remove('is-down');
      wake();
    };

    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', down, { passive: true });
    window.addEventListener('pointerup', up, { passive: true });
    window.addEventListener('blur', leave);
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      document.documentElement.classList.remove('has-glass-cursor');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('blur', leave);
      document.documentElement.removeEventListener('pointerleave', leave);
    };
  }, []);

  return (
    <div ref={lensRef} className="glass-cursor" aria-hidden="true">
      <LiquidGlass
        className="glass-cursor-drop"
        radius={32}
        scale={36}
        aberration={8}
        bevelDepth={24}
        frost={0.35}
        tint={0.08}
      >
        <span className="glass-cursor-rim" />
      </LiquidGlass>
      <span className="glass-cursor-core" />
    </div>
  );
}
