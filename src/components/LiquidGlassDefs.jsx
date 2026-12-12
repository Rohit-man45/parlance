import { useEffect } from 'react';

/**
 * The grain that lies over every page, like the grain of film.
 *
 * It is one small tile, made once when the app starts and repeated across the window by
 * `.page-grain`: no filter runs while the page is used. A grain has to show on black as well
 * into the page (that leaves black untouched). Each speck is either a little white or a little
 * black, as transparent as it is faint, and the tile is simply laid on top.
 */
function makeGrainTile() {
  if (typeof document === 'undefined') return null;
  // One speck per screen pixel; on a dense screen a speck and a half, or it is too fine to see.
  const density = Math.min(window.devicePixelRatio || 1, 2);
  const cssSize = 240;
  const size = Math.round(cssSize * (density > 1 ? density / 1.5 : 1));
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let seed = 0x517cc1b7;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Three throws added up: most specks are faint and a few stand out, as in film.
  const bell = () => (random() + random() + random()) / 1.5 - 1;

  // A coarser layer under the fine one gives the grain its slight clumping.
  const half = Math.ceil(size / 2);
  const clumps = new Float32Array(half * half);
  for (let i = 0; i < clumps.length; i++) clumps[i] = bell();

  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = bell() * 0.78 + clumps[(y >> 1) * half + (x >> 1)] * 0.34;
      const i = (y * size + x) * 4;
      const tone = v > 0 ? 255 : 0;
      d[i] = tone;
      d[i + 1] = tone;
      d[i + 2] = tone;
      d[i + 3] = Math.min(255, Math.round(Math.abs(v) * 255));
    }
  }
  ctx.putImageData(img, 0, 0);
  return { url: canvas.toDataURL('image/png'), cssSize };
}

export default function LiquidGlassDefs() {
  useEffect(() => {
    const grain = makeGrainTile();
    if (!grain) return;
    const root = document.documentElement.style;
    root.setProperty('--grain-img', `url("${grain.url}")`);
    root.setProperty('--grain-size', `${grain.cssSize}px`);
  }, []);

  return null;
}
