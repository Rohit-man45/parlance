/**
 * Bulletproof two-tier Earth texture loader & shared in-memory cache.
 *
 * Tier 1 (instant, ~5ms, zero network):
 *   Decodes the inlined 1024x512 real NASA Blue Marble, Black Marble, and
 *   water/topography maps directly from bundle data URIs — guaranteeing Earth
 *   NEVER appears as a blank blue ball, even offline, in sandboxed iframes,
 *   or during tab switches.
 *
 * Tier 2 (4K upgrade, cached permanently in memory across Home <-> World):
 *   Loads the 4096x2048 NASA WebP textures once with CORS safety & subpath
 *   resolution and hot-swaps every active WebGL sphere seamlessly to 4K clarity.
 */
import { INLINE_AUX, INLINE_DAY, INLINE_NIGHT } from '../assets/earthInline.js';

const CACHE = {
  day: null,
  night: null,
  aux: null,
  clouds: null,
};
const RANK = { day: 0, night: 0, aux: 0, clouds: 0 };
// The small in-bundle maps are kept too: a globe that starts later shows them at once while
// its copy of the 4K map is being decoded (see glEarth.js).
const SMALL = { day: null, night: null, aux: null };
const LISTENERS = new Set();
let started = false;

function notify(slot, img) {
  for (const fn of LISTENERS) {
    try {
      fn(slot, img);
    } catch {
      /* ignore individual listener error */
    }
  }
}

function resolveAsset(relPath) {
  try {
    if (typeof window !== 'undefined' && window.location?.href?.startsWith('http')) {
      return new URL(relPath, window.location.href).href;
    }
  } catch {
    /* fallback below */
  }
  return `/${relPath}`;
}

function loadOne(slot, src, tier, fallbackSrc) {
  if (typeof Image === 'undefined') return;
  const img = new Image();
  if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.onload = () => {
    if (!img.naturalWidth || !img.naturalHeight) return;
    if (tier === 1) SMALL[slot] = img;
    if (tier < RANK[slot]) return; // never downgrade 4K back to inline 1K
    RANK[slot] = tier;
    CACHE[slot] = img;
    notify(slot, img);
  };
  img.onerror = () => {
    if (fallbackSrc && fallbackSrc !== src) loadOne(slot, fallbackSrc, tier, null);
  };
  img.src = src;
}

/**
 * A 4K map as the bytes of its file. A browser decodes a picture handed over as a file on a
 * thread of its own (glEarth.js asks for that), whereas an <img> given to WebGL is decoded
 * there and then, on the main thread, in the middle of whatever is moving on the page.
 * Where that is not possible (an old browser, a page opened from a file) the <img> is used.
 */
function loadLarge(slot, src, fallbackSrc) {
  if (typeof fetch !== 'function' || typeof createImageBitmap !== 'function') {
    loadOne(slot, src, 2, fallbackSrc);
    return;
  }
  fetch(src)
    .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(String(response.status)))))
    .then((file) => {
      RANK[slot] = 2;
      CACHE[slot] = file;
      notify(slot, file);
    })
    .catch(() => loadOne(slot, fallbackSrc && fallbackSrc !== src ? fallbackSrc : src, 2, null));
}

function boot() {
  if (started || typeof Image === 'undefined') return;
  started = true;
  // Tier 1: instant in-bundle real NASA Earth (zero network, zero CORS, guaranteed!)
  loadOne('day', INLINE_DAY, 1);
  loadOne('night', INLINE_NIGHT, 1);
  loadOne('aux', INLINE_AUX, 1);
  // Tier 2: full 4K upgrade (subpath-safe with root fallback, cached in memory across routes)
  loadLarge('day', resolveAsset('earth/day.webp'), '/earth/day.webp');
  loadLarge('night', resolveAsset('earth/night.webp'), '/earth/night.webp');
  loadLarge('aux', resolveAsset('earth/aux.webp'), '/earth/aux.webp');
  loadLarge('clouds', resolveAsset('earth/clouds.webp'), '/earth/clouds.webp');
}

/**
 * Subscribe a WebGL sphere instance to receive every ready Earth texture
 * (synchronously from cache if already loaded: the small map first, then the 4K one;
 * and each 4K map again as it arrives).
 */
export function subscribeEarthTextures(onTexture) {
  boot();
  LISTENERS.add(onTexture);
  for (const slot of ['day', 'night', 'aux', 'clouds']) {
    if (SMALL[slot] && SMALL[slot] !== CACHE[slot]) onTexture(slot, SMALL[slot]);
    if (CACHE[slot]) onTexture(slot, CACHE[slot]);
  }
  return () => {
    LISTENERS.delete(onTexture);
  };
}
