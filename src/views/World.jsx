import { useEffect, useMemo, useRef, useState } from 'react';
import { LANGUAGES, languageByCode } from '../../shared/index.js';
import { WORLD_LANGUAGES } from '../../shared/world.js';
import { HEX_COUNTRIES, HEX_LANG_BITS } from '../assets/hexWorld.js';
import HexGlobe from '../components/HexGlobe.jsx';
import Rich from '../components/Rich.jsx';
import Spark from '../components/Spark.jsx';
import { DEG, LIMB_Z, geo, project, toView } from '../components/orbit.js';
import { cap, figure, useT } from '../i18n/index.js';
import { openTutor } from '../lib/assist.js';
import { reachOf } from '../lib/reach.js';
import { speak, useSpeaking } from '../lib/speech.js';
import { setProfile, useStore } from '../lib/store.js';
import { navigate } from '../route.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const LANG_ORDER = ['es', 'fr', 'de', 'it', 'pt', 'hi', 'ja', 'en'];

/** Where the camera is when the page opens: over the Sahara, with Europe above and Africa below. */
const OPENING_VIEW = { lon: 18 * DEG, lat: 21 * DEG };
/** How fast the globe turns while it orbits by itself, in radians a second: once round in two minutes. */
const ORBIT_SPEED = 0.052;
/** How far the globe can be zoomed out and in, as a share of its resting size. */
const ZOOM_MIN = 0.78;
const ZOOM_MAX = 1.42;

function countryParlanceCodes(mask) {
  if (!mask) return [];
  const out = [];
  for (const code of LANG_ORDER) {
    if (mask & HEX_LANG_BITS[code]) out.push(code);
  }
  return out;
}

/**
 * Where a city is on screen, through the same camera as the globe (components/orbit.js).
 * The point is taken at the height of the raised tiles, so a label points at the top of
 * its country rather than at the ground beneath it. `depth` falls to LIMB_Z at the horizon.
 */
function projectHub(latDeg, lonDeg, viewLon, viewLat, cx, cy, r) {
  const v = toView(geo(latDeg, lonDeg), viewLon, viewLat);
  const lifted = project([v[0] * 1.015, v[1] * 1.015, v[2] * 1.015]);
  return { x: cx + lifted.x * r, y: cy - lifted.y * r, depth: v[2] };
}

/** Compute collision-free hex globe center & radius so the left Explore window never overlaps Earth. */
function computeStage(vw, vh, zoom) {
  const narrow = vw <= 980;
  if (narrow) {
    const cx = vw * 0.5;
    const cy = Math.max(205, vh * 0.30);
    const r = Math.min(vw * 0.40, vh * 0.25) * zoom;
    return { cx, cy, r, narrow };
  }
  const panelW = Math.min(418, vw * 0.36);
  const cardRight = Math.max(344, panelW) + 34;
  const clearW = Math.max(360, vw - cardRight - 28);
  const clearTop = 74;
  const clearBottom = vh - 68;
  const clearH = Math.max(300, clearBottom - clearTop);
  const cx = cardRight + clearW * 0.5;
  const cy = clearTop + clearH * 0.5;
  const r = Math.min(clearW * 0.44, clearH * 0.46) * zoom;
  return { cx, cy, r, narrow };
}

/** Strictly non-overlapping 2D callout layout for projected 3D city anchors. */
function layoutCallouts(projected, stage, vw, vh) {
  const visible = projected.filter((p) => p.vis > 0.02).sort((a, b) => a.dotY - b.dotY);
  if (!visible.length) return;

  const minX = stage.narrow ? 14 : Math.max(344, Math.min(418, vw * 0.36)) + 44;
  const maxX = vw - 16;
  const minY = 76;
  const maxY = vh - 86;

  const avgX = visible.reduce((sum, p) => sum + p.dotX, 0) / visible.length;
  const spreadX = Math.max(...visible.map((p) => p.dotX)) - Math.min(...visible.map((p) => p.dotX));
  const dense = visible.length >= 3 && spreadX < 185;
  const offset = dense ? clamp(stage.r * 0.24, 56, 84) : 28;

  visible.forEach((p, idx) => {
    let side = dense ? (idx % 2 === 0 ? -1 : 1) : p.dotX < Math.min(stage.cx, avgX) - 10 ? -1 : 1;
    if (side < 0 && p.dotX - offset - p.w < minX) side = 1;
    if (side > 0 && p.dotX + offset + p.w > maxX) side = -1;
    p.side = side;
    p.labelX = side < 0 ? Math.max(minX + p.w, p.dotX - offset) : Math.min(maxX - p.w, p.dotX + offset);
    p.labelY = clamp(p.dotY + (dense ? (idx - (visible.length - 1) / 2) * 9 : 0), minY, maxY);
  });

  const padX = 12;
  const padY = 10;
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (let i = 0; i < visible.length; i++) {
      for (let j = i + 1; j < visible.length; j++) {
        const a = visible[i];
        const b = visible[j];
        const aL = a.side < 0 ? a.labelX - a.w : a.labelX;
        const aR = a.side < 0 ? a.labelX : a.labelX + a.w;
        const bL = b.side < 0 ? b.labelX - b.w : b.labelX;
        const bR = b.side < 0 ? b.labelX : b.labelX + b.w;
        if (!(aR + padX > bL && bR + padX > aL)) continue;
        const minGapY = (a.h + b.h) * 0.5 + padY;
        const dy = b.labelY - a.labelY;
        if (Math.abs(dy) < minGapY) {
          const push = (minGapY - Math.abs(dy)) * 0.56 + 0.5;
          const dir = dy >= 0 ? 1 : -1;
          a.labelY = clamp(a.labelY - dir * push, minY, maxY);
          b.labelY = clamp(b.labelY + dir * push, minY, maxY);
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
}

function formatCoords(latRad, lonRad) {
  const lonDeg = ((lonRad / DEG) % 360 + 540) % 360 - 180;
  const latDeg = latRad / DEG;
  const ns = latDeg >= 0 ? 'N' : 'S';
  const ew = lonDeg >= 0 ? 'E' : 'W';
  return `${Math.abs(latDeg).toFixed(1)}° ${ns} · ${Math.abs(lonDeg).toFixed(1)}° ${ew}`;
}

/**
 * Explore & Language Search Atlas (#world / #explore).
 *
 *   - 3D WebGL Hexed-Polygons Globe (6,167 Natural Earth country hexes over the real planet)
 *   - Two seamless modes: full jewel-tone World Mosaic + elevated Language Spotlight with
 *     3D great-circle flight arcs & non-overlapping leader-line city beacons
 *   - Live ray-sphere country hover/click inspector across all 176 countries
 *   - Sculpted Liquid Glass Explore & Search Command Window (instant language/country/city/goal search)
 *
 * The globe is an atlas by night (components/hexGlobeGL.js): there is no sun on this page.
 */
export default function World() {
  const t = useT();
  const profile = useStore((s) => s.profile);
  const speaking = useSpeaking();

  const initialCode = WORLD_LANGUAGES[profile.learns] ? profile.learns : 'es';

  const [globeMode, setGlobeMode] = useState('mosaic'); // 'mosaic' (globe.gl multicolor) | 'focus' (language spotlight)
  const [selected, setSelected] = useState(initialCode);
  const [activeHub, setActiveHub] = useState(0);
  const [query, setQuery] = useState('');
  const [zoom, setZoom] = useState(1);
  const [autoSpin, setAutoSpin] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [hoveredCountry, setHoveredCountry] = useState(null);
  const [pinnedCountry, setPinnedCountry] = useState(null);
  const [stage, setStage] = useState(() =>
    typeof window !== 'undefined' ? computeStage(window.innerWidth, window.innerHeight, 1) : { cx: 920, cy: 440, r: 320, narrow: false },
  );

  const globeRef = useRef(null);
  const searchRef = useRef(null);
  const coordRef = useRef(null);
  const wakeRef = useRef(null); // asks the frame loop for one more frame (it rests when nothing moves)
  const orbitRef = useRef(0); // how fast the camera is orbiting by itself right now, radians a second
  const pageRef = useRef(null);
  const touchesRef = useRef(new Map()); // the fingers (or the mouse button) held down on the globe
  const pinchRef = useRef(null); // while two fingers are down: how far apart they started, and the zoom then
  const pinElsRef = useRef([]);
  const lineElsRef = useRef([]);
  const dotElsRef = useRef([]);
  const dragMovedRef = useRef(0);

  // Iconic Europe / Africa / Middle East opening framing (matches globe.gl hexed-polygons preview)
  const camRef = useRef({
    lon: OPENING_VIEW.lon,
    lat: OPENING_VIEW.lat,
    targetLon: OPENING_VIEW.lon,
    targetLat: OPENING_VIEW.lat,
    velLon: 0,
    velLat: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
    cx: stage.cx,
    cy: stage.cy,
    r: stage.r,
  });

  const info = WORLD_LANGUAGES[selected] ?? WORLD_LANGUAGES.es;
  const lang = languageByCode(selected);
  const nameOf = (code) => cap(t(`lang.${code}`));
  // Live instant search across all 8 languages, their hubs/goals, and all 176 real countries
  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return { langMatches: new Set(LANGUAGES.map((l) => l.code)), countries: [], hubs: [] };
    }
    const langMatches = new Set();
    const hubs = [];
    for (const l of LANGUAGES) {
      const wl = WORLD_LANGUAGES[l.code];
      const hay = [
        l.code,
        l.name,
        l.native,
        l.hello,
        t(`lang.${l.code}`),
        reachOf(t, l.code),
        ...(wl?.helpful ?? []),
        ...(wl?.hubs ?? []).flatMap((h) => [h.name, h.region, h.note]),
      ]
        .join(' ')
        .toLowerCase();
      if (hay.includes(q)) langMatches.add(l.code);
      for (let i = 0; i < (wl?.hubs?.length ?? 0); i++) {
        const h = wl.hubs[i];
        if (`${h.name} ${h.region}`.toLowerCase().includes(q)) {
          hubs.push({ ...h, langCode: l.code, hubIdx: i, accent: wl.accent });
        }
      }
    }
    const countries = [];
    for (let i = 0; i < HEX_COUNTRIES.length; i++) {
      const c = HEX_COUNTRIES[i];
      const pCodes = countryParlanceCodes(c.m);
      const pNames = pCodes.map((code) => languageByCode(code)?.name ?? '').join(' ');
      const hay = `${c.n} ${c.c} ${c.s} ${pNames}`.toLowerCase();
      if (hay.includes(q)) {
        countries.push({ index: i, ...c, parlance: pCodes });
        for (const pc of pCodes) langMatches.add(pc);
      }
    }
    // Sort matching countries: exact prefix & Parlance-taught countries first
    countries.sort((a, b) => {
      const aPre = a.n.toLowerCase().startsWith(q) ? 1 : 0;
      const bPre = b.n.toLowerCase().startsWith(q) ? 1 : 0;
      if (aPre !== bPre) return bPre - aPre;
      if (Boolean(a.m) !== Boolean(b.m)) return a.m ? -1 : 1;
      return a.n.localeCompare(b.n);
    });
    return { langMatches, countries: countries.slice(0, 6), hubs: hubs.slice(0, 4) };
  }, [query, t]);

  // Keyboard: `/` goes to the search field and Escape leaves it; with nothing focused, the arrow
  // keys turn the globe and + and - zoom it.
  useEffect(() => {
    const onKey = (e) => {
      const focused = document.activeElement;
      const typing = focused?.tagName === 'INPUT' || focused?.tagName === 'TEXTAREA';
      if (e.key === '/' && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape' && focused === searchRef.current) {
        setQuery('');
        searchRef.current?.blur();
      } else if ((!focused || focused === document.body) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const c = camRef.current;
        const turn = 9 * DEG;
        if (e.key === 'ArrowLeft') c.targetLon -= turn;
        else if (e.key === 'ArrowRight') c.targetLon += turn;
        else if (e.key === 'ArrowUp') c.targetLat = clamp(c.targetLat + turn, -1.22, 1.22);
        else if (e.key === 'ArrowDown') c.targetLat = clamp(c.targetLat - turn, -1.22, 1.22);
        else if (e.key === '+' || e.key === '=') setZoom((z) => clamp(Number((z + 0.14).toFixed(3)), ZOOM_MIN, ZOOM_MAX));
        else if (e.key === '-') setZoom((z) => clamp(Number((z - 0.14).toFixed(3)), ZOOM_MIN, ZOOM_MAX));
        else return;
        e.preventDefault();
        if (e.key.startsWith('Arrow')) setAutoSpin(false);
        wakeRef.current?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The wheel zooms the globe. It is listened to directly because React's own wheel handler may not
  // stop the browser, and two things must be stopped: a pinch on a trackpad arrives as a wheel with
  // Ctrl held and would zoom the whole page, and in a narrow window, where the page itself scrolls,
  // a plain wheel belongs to the page.
  useEffect(() => {
    const page = pageRef.current;
    if (!page) return undefined;
    const onWheel = (e) => {
      if (e.target.closest('.explore-panel')) return;
      const pinch = e.ctrlKey;
      if (!pinch && page.scrollHeight > page.clientHeight + 1) return;
      e.preventDefault();
      const step = -e.deltaY * (pinch ? 0.006 : 0.0008);
      setZoom((z) => clamp(Number((z + step).toFixed(3)), ZOOM_MIN, ZOOM_MAX));
    };
    page.addEventListener('wheel', onWheel, { passive: false });
    return () => page.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const update = () => {
      const next = computeStage(window.innerWidth, window.innerHeight, zoom);
      camRef.current.cx = next.cx;
      camRef.current.cy = next.cy;
      camRef.current.r = next.r;
      setStage(next);
    };
    update();
    window.addEventListener('resize', update, { passive: true });
    return () => window.removeEventListener('resize', update);
  }, [zoom]);

  const activeHoverIdx = hoveredCountry ? hoveredCountry.index : pinnedCountry ? pinnedCountry.index : -1;

  // One loop for the camera, the WebGL globe and the city labels, so that all of them are placed
  // in the same frame. It rests when nothing is moving; wakeRef asks it for another frame.
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // The camera glides and orbits only where frames are cheap and motion is wanted.
    const live = !reduced && !globeRef.current?.isStill();
    let rafId = 0;
    let lastNow = performance.now();
    let needsDraw = true;
    let lastCoordText = '';

    const syncFrame = (now = performance.now()) => {
      rafId = 0;
      const dt = clamp((now - lastNow) / 1000, 0.001, 0.1);
      lastNow = now;
      const c = camRef.current;
      let moving = false;

      if (!live) {
        // Without a graphics card every frame of a glide is a slow one: go straight to the target instead.
        orbitRef.current = 0;
        if (c.lon !== c.targetLon || c.lat !== c.targetLat) {
          c.lon = c.targetLon;
          c.lat = c.targetLat;
          moving = true;
        }
      } else if (c.dragging) {
        orbitRef.current = 0;
        const dragK = 1 - Math.exp(-dt * 26);
        c.lon += (c.targetLon - c.lon) * dragK;
        c.lat += (c.targetLat - c.lat) * dragK;
        moving = true;
      } else {
        // Orbiting by itself, the globe turns the way Earth does, west to east, so the countries
        // cross the picture from left to right. It picks up speed and slows down gently.
        const orbiting = autoSpin && globeMode === 'mosaic' && !pinnedCountry;
        orbitRef.current += ((orbiting ? ORBIT_SPEED : 0) - orbitRef.current) * (1 - Math.exp(-dt * 1.6));
        if (!orbiting && orbitRef.current < 0.0004) orbitRef.current = 0;
        if (orbitRef.current > 0) {
          c.targetLon -= dt * orbitRef.current;
          moving = true;
        }
        if (Math.abs(c.velLon) > 0.0001 || Math.abs(c.velLat) > 0.0001) {
          c.targetLon += c.velLon * (dt * 60);
          c.targetLat = clamp(c.targetLat + c.velLat * (dt * 60), -1.22, 1.22);
          const decay = Math.pow(0.90, dt * 60);
          c.velLon *= decay;
          c.velLat *= decay;
          moving = true;
        } else {
          c.velLon = 0;
          c.velLat = 0;
        }
        let dLon = c.targetLon - c.lon;
        dLon -= Math.PI * 2 * Math.round(dLon / (Math.PI * 2));
        const dLat = c.targetLat - c.lat;
        if (Math.abs(dLon) > 0.0004 || Math.abs(dLat) > 0.0004) {
          const glideK = 1 - Math.exp(-dt * 7.8);
          c.lon += dLon * glideK;
          c.lat += dLat * glideK;
          moving = true;
        } else if (c.lon !== c.targetLon || c.lat !== c.targetLat) {
          c.lon = c.targetLon;
          c.lat = c.targetLat;
          moving = true;
        }
      }

      const redraw = moving || needsDraw;
      needsDraw = false;

      if (redraw) {
        globeRef.current?.set({
          x: c.cx,
          y: c.cy,
          r: c.r,
          lon: c.lon,
          lat: c.lat,
          lang: globeMode === 'mosaic' ? 'all' : selected,
          accent: info.spotColor,
          hoverCountry: activeHoverIdx,
          hubs: globeMode === 'focus' ? info.hubs : null,
          activeHub,
          sync: true,
        });

        // The readout under the globe: the place the camera is above.
        if (coordRef.current) {
          const nextCoord = formatCoords(c.lat, c.lon);
          if (nextCoord !== lastCoordText) {
            lastCoordText = nextCoord;
            coordRef.current.textContent = nextCoord;
          }
        }
      }

      if (redraw) {
        const showPins = globeMode === 'focus';
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const projected = info.hubs.map((hub, i) => {
          const p = projectHub(hub.lat, hub.lon, c.lon, c.lat, c.cx, c.cy, c.r);
          const pinEl = pinElsRef.current[i];
          return {
            i,
            dotX: p.x,
            dotY: p.y,
            labelX: p.x + 28,
            labelY: p.y,
            w: pinEl?.offsetWidth || 104,
            h: pinEl?.offsetHeight || 26,
            side: 1,
            // A label fades out as its city nears the horizon and is gone before the city is.
            vis: showPins ? clamp((p.depth - LIMB_Z - 0.03) / 0.18, 0, 1) : 0,
          };
        });

        if (showPins) layoutCallouts(projected, stage, vw, vh);

        for (const p of projected) {
          const pinEl = pinElsRef.current[p.i];
          const lineEl = lineElsRef.current[p.i];
          const dotEl = dotElsRef.current[p.i];
          const shown = showPins && p.vis > 0.02;
          if (pinEl) {
            pinEl.classList.toggle('is-left', p.side < 0);
            pinEl.style.transform = `translate3d(${p.labelX.toFixed(1)}px, ${p.labelY.toFixed(1)}px, 0)`;
            pinEl.style.opacity = p.vis.toFixed(3);
            pinEl.style.visibility = shown ? 'visible' : 'hidden';
            pinEl.style.pointerEvents = shown && p.vis > 0.35 ? 'auto' : 'none';
          }
          if (lineEl) {
            const endX = p.labelX + (p.side < 0 ? 3 : -3);
            lineEl.setAttribute('x1', p.dotX.toFixed(1));
            lineEl.setAttribute('y1', p.dotY.toFixed(1));
            lineEl.setAttribute('x2', endX.toFixed(1));
            lineEl.setAttribute('y2', p.labelY.toFixed(1));
            lineEl.style.opacity = (p.vis * 0.78).toFixed(3);
            lineEl.style.visibility = shown ? 'visible' : 'hidden';
          }
          if (dotEl) {
            dotEl.setAttribute('cx', p.dotX.toFixed(1));
            dotEl.setAttribute('cy', p.dotY.toFixed(1));
            dotEl.style.opacity = p.vis.toFixed(3);
            dotEl.style.visibility = shown ? 'visible' : 'hidden';
          }
        }
      }

      // The loop goes on only while the camera is on its way somewhere.
      if (moving) rafId = requestAnimationFrame(syncFrame);
    };

    wakeRef.current = () => {
      if (!rafId) rafId = requestAnimationFrame(syncFrame);
    };
    syncFrame(performance.now());
    return () => {
      cancelAnimationFrame(rafId);
      wakeRef.current = null;
    };
  }, [info, selected, activeHub, globeMode, stage, autoSpin, pinnedCountry, activeHoverIdx]);

  /** Sends the camera to a place on Earth (radians); it glides there the short way round. */
  const flyTo = (lon, lat) => {
    const c = camRef.current;
    c.velLon = 0;
    c.velLat = 0;
    c.targetLon = lon;
    c.targetLat = lat;
    wakeRef.current?.();
  };

  const pickLanguage = (code, hubIdx = 0) => {
    const next = WORLD_LANGUAGES[code] ?? WORLD_LANGUAGES.es;
    setSelected(code);
    setActiveHub(hubIdx);
    setGlobeMode('focus');
    setAutoSpin(false);
    setPinnedCountry(null);
    const focusTarget = hubIdx > 0 && next.hubs[hubIdx] ? next.hubs[hubIdx] : next.center;
    flyTo(focusTarget.lon * DEG, focusTarget.lat * DEG);
  };

  const focusHub = (hub, idx) => {
    setActiveHub(idx);
    setGlobeMode('focus');
    setAutoSpin(false);
    setPinnedCountry(null);
    flyTo(hub.lon * DEG, hub.lat * DEG);
  };

  const focusCountry = (country) => {
    setAutoSpin(false);
    setPinnedCountry(country);
    flyTo(country.lo * DEG, clamp(country.la * DEG, -1.15, 1.15));
    const codes = countryParlanceCodes(country.m);
    if (codes.length > 0) {
      setSelected(codes[0]);
      setActiveHub(0);
      setGlobeMode('focus');
    } else {
      setGlobeMode('mosaic');
    }
  };

  /** Every country in its own colour again, from wherever the camera is. */
  const switchToMosaic = () => {
    setGlobeMode('mosaic');
    setPinnedCountry(null);
    setAutoSpin(true);
    wakeRef.current?.();
  };

  const resetView = () => {
    setZoom(1);
    setPinnedCountry(null);
    if (globeMode === 'mosaic') {
      flyTo(OPENING_VIEW.lon, OPENING_VIEW.lat);
      setAutoSpin(true);
    } else {
      flyTo(info.center.lon * DEG, info.center.lat * DEG);
    }
  };

  const changeZoom = (step) => setZoom((z) => clamp(Number((z + step).toFixed(3)), ZOOM_MIN, ZOOM_MAX));

  const onPointerDown = (e) => {
    if (e.target.closest('button, a, select, input, .explore-panel, .world-controls, .hex-inspector')) return;
    const c = camRef.current;
    touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touchesRef.current.size === 2) {
      // A second finger: the two of them pinch the globe larger or smaller instead of turning it.
      const [a, b] = [...touchesRef.current.values()];
      pinchRef.current = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom };
      c.dragging = false;
      dragMovedRef.current = Infinity;
      return;
    }
    c.dragging = true;
    c.lastX = e.clientX;
    c.lastY = e.clientY;
    c.velLon = 0;
    c.velLat = 0;
    dragMovedRef.current = 0;
    setAutoSpin(false);
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    wakeRef.current?.();
  };

  const onPointerMove = (e) => {
    const c = camRef.current;
    if (touchesRef.current.has(e.pointerId)) touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchRef.current && touchesRef.current.size >= 2) {
      const [a, b] = [...touchesRef.current.values()];
      const ratio = Math.hypot(a.x - b.x, a.y - b.y) / pinchRef.current.distance;
      setZoom(clamp(Number((pinchRef.current.zoom * ratio).toFixed(3)), ZOOM_MIN, ZOOM_MAX));
      return;
    }
    if (c.dragging) {
      const dx = e.clientX - c.lastX;
      const dy = e.clientY - c.lastY;
      c.lastX = e.clientX;
      c.lastY = e.clientY;
      dragMovedRef.current += Math.hypot(dx, dy);
      const sens = 1.65 / Math.max(180, c.r);
      const dLon = -dx * sens;
      const dLat = dy * sens;
      c.targetLon += dLon;
      c.targetLat = clamp(c.targetLat + dLat, -1.22, 1.22);
      c.velLon = dLon * 0.45;
      c.velLat = dLat * 0.45;
      wakeRef.current?.();
      return;
    }
    // Over the window, the controls or a label there is no country to find: the globe may lie under them.
    if (e.target.closest('.explore-panel, .world-controls, .chrome, .hex-inspector, .world-pin')) {
      if (hoveredCountry && !e.target.closest('.hex-inspector')) setHoveredCountry(null);
      return;
    }
    const picked = globeRef.current?.pick(e.clientX, e.clientY) ?? null;
    if ((picked?.index ?? -1) !== (hoveredCountry?.index ?? -1)) {
      setHoveredCountry(picked);
    }
  };

  /** The end of a drag or a pinch. `clicked` is false when the browser took the gesture over (a scroll on a phone). */
  const endPointer = (e, clicked) => {
    const c = camRef.current;
    touchesRef.current.delete(e.pointerId);
    if (pinchRef.current) {
      if (touchesRef.current.size < 2) pinchRef.current = null;
      return;
    }
    if (!c.dragging) return;
    c.dragging = false;
    setDragging(false);
    if (!clicked) {
      c.velLon = 0;
      c.velLat = 0;
    }
    // A press that did not move (less than 6 pixels) is a click: it picks the country under it.
    if (clicked && dragMovedRef.current < 6) {
      const picked = globeRef.current?.pick(e.clientX, e.clientY);
      if (picked) focusCountry(picked);
    }
    wakeRef.current?.();
  };

  const startLearning = (code = selected) => {
    setProfile({ learns: code });
    navigate('learn');
  };

  const inspectCountry = hoveredCountry || pinnedCountry;
  const inspectCodes = inspectCountry ? countryParlanceCodes(inspectCountry.m) : [];

  return (
    <div
      className={`world-page ${dragging ? 'is-dragging' : ''} ${hoveredCountry ? 'is-picking' : ''}`}
      style={{ '--world-accent': info.accent }}
      ref={pageRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endPointer(e, true)}
      onPointerCancel={(e) => endPointer(e, false)}
    >
      {/* Full-viewport WebGL 3D Hexed-Polygons Globe */}
      <div className="world-globe" aria-hidden="true">
        <HexGlobe ref={globeRef} />
      </div>

      {/* Hairline observatory ring subtly framing the 3D Hex Globe */}
      <div
        className="world-astrolabe"
        style={{ left: `${stage.cx}px`, top: `${stage.cy}px`, width: `${stage.r * 2.18}px`, height: `${stage.r * 2.18}px` }}
        aria-hidden="true"
      >
        <svg viewBox="-120 -120 240 240">
          <circle className="astro-ring" cx="0" cy="0" r="109" />
          <circle className="astro-dash" cx="0" cy="0" r="115" />
          <line className="astro-tick" x1="0" y1="-119" x2="0" y2="-112" />
          <line className="astro-tick" x1="0" y1="112" x2="0" y2="119" />
          <line className="astro-tick" x1="-119" y1="0" x2="-112" y2="0" />
          <line className="astro-tick" x1="112" y1="0" x2="119" y2="0" />
        </svg>
      </div>

      {/* Hairline SVG leader lines & exact 3D city coordinate dots (Language Focus mode) */}
      <svg className="world-leaders" aria-hidden="true">
        {info.hubs.map((hub, idx) => (
          <g key={`lead-${selected}-${hub.name}`}>
            <line
              ref={(el) => {
                lineElsRef.current[idx] = el;
              }}
              className={`world-leader-line ${activeHub === idx ? 'is-active' : ''}`}
            />
            <circle
              ref={(el) => {
                dotElsRef.current[idx] = el;
              }}
              className={`world-leader-dot ${activeHub === idx ? 'is-active' : ''}`}
              r={activeHub === idx ? 3.8 : 2.6}
            />
          </g>
        ))}
      </svg>

      {/* Non-overlapping Liquid Glass floating city callout pills (Language Focus mode) */}
      <div className="world-pins" role="group" aria-label={t('world.pins')}>
        {info.hubs.map((hub, idx) => (
          <button
            key={`${selected}-${hub.name}`}
            ref={(el) => {
              pinElsRef.current[idx] = el;
            }}
            type="button"
            className={`world-pin ${activeHub === idx ? 'is-active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              focusHub(hub, idx);
            }}
          >
            <span className="world-pin-dot" />
            <span className="world-pin-name">{hub.name}</span>
          </button>
        ))}
      </div>

      {/* Interactive Hex-Country Telemetry Readout (appears on hover or country click) */}
      {inspectCountry && (
        <aside
          className="hex-inspector"
          aria-live="polite"
          style={{ '--insp-accent': `rgb(${inspectCountry.rgb.join(',')})` }}
        >
          <span className="hex-insp-bar" aria-hidden="true" />
          <div className="hex-insp-top">
            <span
              className="hex-insp-swatch"
              style={{ backgroundColor: `rgb(${inspectCountry.rgb.join(',')})`, boxShadow: `0 0 12px rgb(${inspectCountry.rgb.join(',')})` }}
            />
            <span className="hex-insp-code">{inspectCountry.c}</span>
            {inspectCountry.p && <span className="hex-insp-pop">{t('world.pop', { n: figure(profile.speaks, inspectCountry.p) })}</span>}
          </div>
          <strong className="hex-insp-name">{inspectCountry.n}</strong>
          <p className="hex-insp-langs">
            {inspectCodes.length > 0
              ? inspectCodes.map((code) => nameOf(code)).join(' · ')
              : inspectCountry.s || t('world.local')}
          </p>
          {inspectCodes.length > 0 && (
            <button
              type="button"
              className="hex-insp-cta"
              onClick={() => startLearning(inspectCodes[0])}
            >
              {t('world.learn', { lang: t(`lang.${inspectCodes[0]}`) })} <span aria-hidden="true">→</span>
            </button>
          )}
        </aside>
      )}

      {/* Sculpted Liquid Glass Explore & Language Search Window */}
      <main className="world-hud">
        <section className="explore-panel" aria-label={t('world.panel')}>
          {/* Top specular accent bar */}
          <span className="explore-accent-bar" aria-hidden="true" />

          {/* Header & Globe Mode Segmented Switcher */}
          <div className="explore-head">
            <span className="explore-kicker">{t('world.kicker')}</span>
            <div className="explore-mode" role="group" aria-label={t('world.mode')}>
              <button
                type="button"
                id="world-mode-mosaic"
                className={`explore-mode-btn ${globeMode === 'mosaic' ? 'is-on' : ''}`}
                aria-pressed={globeMode === 'mosaic'}
                onClick={switchToMosaic}
              >
                {t('world.mode.mosaic')}
              </button>
              <button
                type="button"
                id="world-mode-focus"
                className={`explore-mode-btn ${globeMode === 'focus' ? 'is-on' : ''}`}
                aria-pressed={globeMode === 'focus'}
                onClick={() => pickLanguage(selected, activeHub)}
              >
                {t('world.mode.focus')}
              </button>
            </div>
          </div>

          {/* Instant Language / Country / City / Goal Search */}
          <div className="explore-search-wrap">
            <svg className="explore-search-ico" viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="8.8" cy="8.8" r="5.8" />
              <line x1="13.2" y1="13.2" x2="17.5" y2="17.5" />
            </svg>
            <input
              ref={searchRef}
              id="explore-search"
              type="text"
              className="explore-search"
              value={query}
              placeholder={t('world.search')}
              aria-label={t('world.search')}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (searchResults.hubs.length > 0) {
                    const h = searchResults.hubs[0];
                    pickLanguage(h.langCode, h.hubIdx);
                  } else if (searchResults.countries.length > 0) {
                    focusCountry(searchResults.countries[0]);
                  } else if (searchResults.langMatches.size > 0) {
                    pickLanguage([...searchResults.langMatches][0]);
                  }
                }
              }}
            />
            {query ? (
              <button type="button" className="explore-search-clear" aria-label={t('world.search.clear')} onClick={() => setQuery('')}>
                ×
              </button>
            ) : (
              <kbd className="explore-search-kbd" aria-hidden="true">
                /
              </kbd>
            )}
          </div>

          {/* Everything between the search field and the button scrolls if the window is short; the button never leaves. */}
          <div className="explore-body">
          {/* Live Country & City Quick-Jump Matches when searching */}
          {query.trim() && (searchResults.countries.length > 0 || searchResults.hubs.length > 0) && (
            <div className="explore-matches" role="group" aria-label={t('world.matches')}>
              {searchResults.hubs.map((h) => (
                <button
                  key={`hub-${h.langCode}-${h.name}`}
                  type="button"
                  className="explore-match-chip"
                  style={{ '--chip-accent': h.accent }}
                  onClick={() => pickLanguage(h.langCode, h.hubIdx)}
                >
                  <i />
                  <span>{h.name}</span>
                  <small>{nameOf(h.langCode)}</small>
                </button>
              ))}
              {searchResults.countries.map((c) => (
                <button
                  key={`ctry-${c.c}-${c.n}`}
                  type="button"
                  className="explore-match-chip"
                  style={{ '--chip-accent': `rgb(${c.rgb.join(',')})` }}
                  onClick={() => focusCountry(c)}
                >
                  <i />
                  <span>{c.n}</span>
                  <small>{c.parlance.length ? nameOf(c.parlance[0]) : c.s || c.c}</small>
                </button>
              ))}
            </div>
          )}

          {query.trim() && searchResults.langMatches.size === 0 && searchResults.countries.length === 0 && searchResults.hubs.length === 0 && (
            <p className="explore-empty">{t('world.search.none')}</p>
          )}

          {/* Sculpted 2x4 Interactive Language Selector Grid */}
          <div className="explore-langs" role="group" aria-label={t('world.langs')}>
            {LANGUAGES.map((l) => {
              const wl = WORLD_LANGUAGES[l.code];
              const isSelected = selected === l.code && globeMode === 'focus';
              const isCurrent = selected === l.code && globeMode === 'mosaic';
              const hasQuery = Boolean(query.trim());
              const isMatch = hasQuery && searchResults.langMatches.has(l.code);
              // A search narrows the grid to the languages it found. If it found a place where none
              // of the eight is spoken, the whole grid stays, dimmed, so there is still something to pick.
              if (hasQuery && !isMatch && searchResults.langMatches.size > 0) return null;
              const isDim = hasQuery && !isMatch;
              return (
                <button
                  key={l.code}
                  id={`world-lang-${l.code}`}
                  type="button"
                  className={`explore-lang-tile ${isSelected ? 'is-active' : ''} ${isCurrent ? 'is-current' : ''} ${isMatch ? 'is-match' : ''} ${isDim ? 'is-dim' : ''}`}
                  style={{ '--tile-accent': wl?.accent ?? '#a1e0e7' }}
                  aria-pressed={isSelected}
                  onClick={() => pickLanguage(l.code)}
                >
                  <span className="explore-tile-top">
                    <span className="explore-tile-dot" />
                    <span className="explore-tile-meta">
                      {l.code.toUpperCase()} · {wl ? figure(profile.speaks, wl.speakers) : ''}
                    </span>
                  </span>
                  <span className="explore-tile-hello" lang={l.code}>
                    {l.hello}
                  </span>
                  <span className="explore-tile-name">{nameOf(l.code)}</span>
                </button>
              );
            })}
          </div>

          {/* Active Language Spotlight Dossier */}
          <div className="explore-dossier">
            <div className="explore-dossier-head">
              <div className="explore-dossier-titles">
                <h1 className="explore-title">
                  {nameOf(selected)}{' '}
                  <span className="explore-native" lang={selected}>
                    {lang.native}
                  </span>
                </h1>
                <div className="explore-stats">
                  <span className="explore-stat">
                    <Rich text={t('world.speakers', { n: figure(profile.speaks, info.speakers) })} />
                  </span>
                  <span className="explore-stat is-plain">{reachOf(t, selected, profile.speaks)}</span>
                </div>
              </div>
              <button
                type="button"
                id="world-hear"
                className={`explore-play ${speaking === 'world-hello' ? 'is-on' : ''}`}
                title={t('world.hear', { word: lang.hello })}
                onClick={() => speak(lang.hello, lang.locale, { id: 'world-hello' })}
              >
                <span aria-hidden="true">▶</span> {lang.hello}
              </button>
            </div>

            <ul className="explore-helpful">
              {info.helpful.slice(0, 2).map((item, i) => (
                <li key={item}>{t(`world.why.${info.code}.${i + 1}`)}</li>
              ))}
            </ul>

            <div className="explore-hubs-block">
              <span className="explore-sublabel">{t('world.hubs')}</span>
              <div className="explore-hubs">
                {info.hubs.map((hub, idx) => (
                  <button
                    key={hub.name}
                    type="button"
                    className={`explore-hub ${activeHub === idx && globeMode === 'focus' ? 'is-active' : ''}`}
                    onClick={() => focusHub(hub, idx)}
                  >
                    <i />
                    <span>{hub.name}</span>
                  </button>
                ))}
              </div>
              {info.hubs[activeHub] && (
                <p className="explore-hub-note">
                  <strong>{info.hubs[activeHub].name}</strong> · {t(`world.hub.${info.code}.${activeHub + 1}`)}
                </p>
              )}
            </div>

          </div>
          </div>

          <div className="explore-foot">
            <button type="button" id="world-start" className="primary-btn explore-go" onClick={() => startLearning(selected)}>
              {t('home.start')} · {nameOf(selected)} <span aria-hidden="true">→</span>
            </button>
            {/* The tutor answers in the learner's language about another one, so their own language cannot be asked about. */}
            {selected !== profile.speaks.split('-')[0] && (
              <button
                type="button"
                id="world-ask"
                className="explore-ask"
                aria-label={t('ask.open')}
                title={t('ask.open')}
                onClick={() => openTutor({ learns: selected, question: t('ask.lang', { lang: t(`lang.${selected}`) }) })}
              >
                <Spark />
              </button>
            )}
          </div>
        </section>

        {/* Bottom-right Liquid Glass globe instrument controls: one capsule, drawn icons */}
        <div className="world-controls" role="group" aria-label={t('world.controls')}>
          <button type="button" className="world-ctrl-btn" aria-label={t('world.zoomIn')} title={t('world.zoomIn')} disabled={zoom >= ZOOM_MAX} onClick={() => changeZoom(0.14)}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M10 4.6v10.8M4.6 10h10.8" />
            </svg>
          </button>
          <button type="button" className="world-ctrl-btn" aria-label={t('world.zoomOut')} title={t('world.zoomOut')} disabled={zoom <= ZOOM_MIN} onClick={() => changeZoom(-0.14)}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M4.6 10h10.8" />
            </svg>
          </button>
          <span className="world-ctrl-sep" aria-hidden="true" />
          <button
            type="button"
            className={`world-ctrl-btn ${autoSpin && globeMode === 'mosaic' ? 'is-on' : ''}`}
            aria-label={t('world.orbit')}
            aria-pressed={autoSpin && globeMode === 'mosaic'}
            title={t('world.orbit')}
            onClick={() => {
              if (globeMode !== 'mosaic') switchToMosaic();
              else setAutoSpin((spin) => !spin);
            }}
          >
            {/* a planet and the path round it */}
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="10" cy="10" r="2.7" />
              <path d="M14.9 6.9c1.6.4 2.6 1.1 2.6 2 0 1.6-3.4 2.9-7.5 2.9S2.5 10.5 2.5 8.9c0-.9 1-1.6 2.6-2" transform="rotate(-18 10 10)" />
            </svg>
          </button>
          <button type="button" className="world-ctrl-btn" aria-label={t('world.reset')} title={t('world.reset')} onClick={resetView}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="10" cy="10" r="4.6" />
              <path d="M10 2.6v2.8M10 14.6v2.8M2.6 10h2.8M14.6 10h2.8" />
            </svg>
          </button>
        </div>

        {/* The strip under the globe: the place the camera is above, and how to move */}
        <div className="explore-telemetry" aria-hidden="true">
          <span ref={coordRef} className="explore-coords">
            21.0° N · 18.0° E
          </span>
          <span className="explore-tel-sep" />
          <span>{t('world.tel.hint')}</span>
        </div>
      </main>
    </div>
  );
}
