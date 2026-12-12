import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/index.js';

const SIZE = 320; // internal canvas pixels
const GRID = 32; // scoring resolution
const FONT = '"Noto Sans Devanagari", "Plus Jakarta Sans", system-ui, sans-serif';

function drawGlyph(ctx, text, color) {
  ctx.clearRect(0, 0, SIZE, SIZE);
  let px = SIZE * 0.58;
  ctx.font = `300 ${px}px ${FONT}`;
  const width = ctx.measureText(text).width;
  if (width > SIZE * 0.82) px *= (SIZE * 0.82) / width;
  ctx.font = `300 ${px}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, SIZE / 2, SIZE / 2);
}

function toCells(ctx) {
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  const cell = SIZE / GRID;
  const out = new Uint8Array(GRID * GRID);
  for (let y = 0; y < SIZE; y += 2) {
    for (let x = 0; x < SIZE; x += 2) {
      if (data[(y * SIZE + x) * 4 + 3] > 55) out[Math.floor(y / cell) * GRID + Math.floor(x / cell)] = 1;
    }
  }
  return out;
}

const near = (mask, k) => {
  const x = k % GRID;
  const y = (k - x) / GRID;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < GRID && ny < GRID && mask[ny * GRID + nx]) return true;
    }
  }
  return false;
};

/** coverage: how much of the letter was drawn over. precision: how much of the ink stays near the letter. */
function scoreTrace(glyph, ink) {
  let g = 0;
  let covered = 0;
  let n = 0;
  let onTarget = 0;
  for (let k = 0; k < glyph.length; k++) {
    if (glyph[k]) {
      g += 1;
      if (near(ink, k)) covered += 1;
    }
    if (ink[k]) {
      n += 1;
      if (near(glyph, k)) onTarget += 1;
    }
  }
  return { coverage: g ? covered / g : 0, precision: n ? onTarget / n : 0 };
}

/**
 * Interactive letter drawing & tracing pad.
 * Pass `key={item.id}` so switching characters mounts a clean pad.
 */
export default function WritePad({ text, lang, onPass }) {
  const t = useT();
  const guideRef = useRef(null);
  const inkRef = useRef(null);
  const drawing = useRef(false);
  const [showGuide, setShowGuide] = useState(true);
  const [hasInk, setHasInk] = useState(false);
  const [status, setStatus] = useState(null); // null | 'pass' | 'cover' | 'stay'

  useEffect(() => {
    const ctx = guideRef.current?.getContext('2d');
    if (!ctx) return;
    if (showGuide || status === 'pass') {
      drawGlyph(ctx, text, status === 'pass' ? 'rgba(161, 224, 231, 0.55)' : 'rgba(161, 224, 231, 0.24)');
    } else {
      ctx.clearRect(0, 0, SIZE, SIZE);
    }
  }, [text, showGuide, status]);

  const point = (e) => {
    const rect = inkRef.current.getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * SIZE, ((e.clientY - rect.top) / rect.height) * SIZE];
  };

  const down = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = inkRef.current.getContext('2d');
    Object.assign(ctx, { lineWidth: 13, lineCap: 'round', lineJoin: 'round', strokeStyle: '#ffffff' });
    const [x, y] = point(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    setHasInk(true);
    if (status && status !== 'pass') setStatus(null);
  };

  const move = (e) => {
    if (!drawing.current) return;
    const ctx = inkRef.current.getContext('2d');
    const [x, y] = point(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const up = () => {
    drawing.current = false;
  };

  const clear = () => {
    inkRef.current.getContext('2d').clearRect(0, 0, SIZE, SIZE);
    setHasInk(false);
    setStatus(null);
  };

  const check = () => {
    const off = document.createElement('canvas');
    off.width = off.height = SIZE;
    const octx = off.getContext('2d', { willReadFrequently: true });
    drawGlyph(octx, text, '#000');
    const { coverage, precision } = scoreTrace(toCells(octx), toCells(inkRef.current.getContext('2d', { willReadFrequently: true })));
    if (coverage >= 0.55 && precision >= 0.5) {
      setStatus('pass');
      onPass?.();
    } else {
      setStatus(coverage < 0.55 ? 'cover' : 'stay');
    }
  };

  return (
    <div className="pad-wrap">
      <div className={`pad ${status === 'pass' ? 'is-pass' : ''}`}>
        <div className="pad-grid" aria-hidden="true" />
        <canvas ref={guideRef} width={SIZE} height={SIZE} aria-hidden="true" />
        <canvas
          ref={inkRef}
          id="write-pad"
          width={SIZE}
          height={SIZE}
          lang={lang}
          aria-label={t('draw.area', { text })}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
      </div>

      {status && (
        <p className={`pad-note ${status === 'pass' ? 'is-pass' : ''}`} role="status">
          {t(`draw.${status}`)}
        </p>
      )}

      <div className="pad-actions">
        <button type="button" className={`ghost-btn ${showGuide ? 'is-on' : ''}`} aria-pressed={showGuide} onClick={() => setShowGuide((v) => !v)}>
          {showGuide ? t('draw.hideGuide') : t('draw.showGuide')}
        </button>
        <button type="button" id="pad-clear" className="ghost-btn" onClick={clear} disabled={!hasInk}>
          {t('draw.clear')}
        </button>
        <button type="button" id="pad-check" className="primary-btn" onClick={check} disabled={!hasInk}>
          {t('draw.check')}
        </button>
      </div>
    </div>
  );
}
