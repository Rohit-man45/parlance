import Lenis from 'lenis';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FOUNDATIONS, LANGUAGES, SCENARIOS, SPOKEN, languageByCode, lineIn, scenarioById } from '../../shared/index.js';
import { WORLD_LANGUAGES } from '../../shared/world.js';
import Rich from '../components/Rich.jsx';
import ScenePlate from '../components/ScenePlate.jsx';
import { sunDirection, sunOnScreen } from '../components/orbit.js';
import { isCobaltScene } from '../components/sceneSpecs.js';
import Sphere from '../components/Sphere.jsx';
import { cap, figure, useT } from '../i18n/index.js';
import { useAccount } from '../lib/account.js';
import { openConnect } from '../lib/assist.js';
import { reachOf } from '../lib/reach.js';
import { speak, useSpeaking } from '../lib/speech.js';
import { isFoundationDone, setProfile, suggested, useStore } from '../lib/store.js';
import { navigate } from '../route.js';
import { Link } from '../router.jsx';
import { NARROW, restRadius } from './canvas.js';
import Diagram from './Diagram.jsx';
import Loader from './Loader.jsx';
import { markOpeningPlayed, opensWithLoader } from './opening.js';
import Peacock from './Peacock.jsx';
import PhraseDemo from './PhraseDemo.jsx';
import Split from './Split.jsx';
import { HEAD_START, LANG_VIEW, sunAt } from './sun.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** The four steps of a lesson, in order. Their names and descriptions are in src/i18n. */
const STEPS = ['listen', 'speak', 'roleplay', 'review'];

/** Six signature situations composed on a balanced 12-column editorial magazine grid. */
const FEATURED = [
  { id: 'cafe', span: 'span-7' },
  { id: 'hotel', span: 'span-5' },
  { id: 'directions', span: 'span-4' },
  { id: 'doctor', span: 'span-4' },
  { id: 'shopping', span: 'span-4' },
  { id: 'work', span: 'span-7' },
];

const QUICK = ['cafe', 'doctor', 'work'];

const DEG = Math.PI / 180;

function LiveClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return <>{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}</>;
}

/**
 * The home page: what Parlance is, a way to start at once (choose your
 * languages, hear a phrase), how a lesson works, and the situations.
 *
 * One fixed WebGL sphere sits behind everything. The opening loader moves it
 * first; after that the scroll position does, and the sun keeps its own time
 * (see the effect below, and sun.js).
 */
export default function Home({ health, onChrome }) {
  const sphereRef = useRef(null);
  const orbRingRef = useRef(null);
  const washRef = useRef(null);
  const heroGeomRef = useRef(null);
  const heroSideRef = useRef(null);
  const introTextRef = useRef(null);
  const introSecRef = useRef(null);
  const stageSecRef = useRef(null);
  const methodSecRef = useRef(null);
  const footerRef = useRef(null);
  const pillarRefs = useRef([]);
  const lenisRef = useRef(null);
  const lettersRef = useRef(null); // the letters of the "about" text, looked up once per language
  const openedRef = useRef(null); // when the hero opened: its clock counts from here (sun.js)
  // The view of Earth the sun is worked out for: `now` glides to `target` when the language changes.
  const viewRef = useRef({ target: null, now: null, redraw: null });

  // Without the opening (it has played, or the visitor asked for less motion: see opening.js)
  // the page starts as it does on coming back to it, revealed and at rest.
  const [loading, setLoading] = useState(opensWithLoader);
  const [revealed, setRevealed] = useState(() => !opensWithLoader());
  const [activePillar, setActivePillar] = useState(0);

  const t = useT();
  const profile = useStore((s) => s.profile);
  const progress = useStore((s) => s.progress);
  const signedIn = useAccount((account) => account.status === 'in');
  const locked = health?.accounts !== false && !signedIn;
  const speaking = useSpeaking();

  const learns = languageByCode(profile.learns);
  const speaksBye = languageByCode(profile.speaks).bye;
  const nameOf = (code) => t(`lang.${code}`);
  const learnsName = nameOf(profile.learns);
  const levelName = (id) => `${id} · ${t(`level.${id}`)}`;

  const course = `${cap(nameOf(profile.speaks))} → ${cap(learnsName)} · ${levelName(profile.level)}`;
  const nextFoundation = FOUNDATIONS.find((f) => !isFoundationDone(progress, profile.learns, f.id)) ?? FOUNDATIONS[0];
  const levelScenarios = SCENARIOS.filter((s) => s.level === profile.level);
  const firstScene = suggested(progress, profile.learns, levelScenarios.length ? levelScenarios : SCENARIOS);
  const firstLink = profile.level === 'A1' ? `foundation/${nextFoundation.id}` : `learn/${firstScene.id}`;
  const firstTitle = profile.level === 'A1' ? t(`found.${nextFoundation.id}.title`) : t(`scene.${firstScene.id}.title`);
  const firstLevel = profile.level === 'A1' ? 'A1' : firstScene.level;

  const handleReveal = useCallback(() => {
    setRevealed(true);
    onChrome?.({ hidden: false });
  }, [onChrome]);

  const handleDone = useCallback(() => {
    markOpeningPlayed();
    setLoading(false);
    setRevealed(true);
    onChrome?.({ hidden: false });
  }, [onChrome]);

  // Hide the frame while the black counter loader is up; restore it on leaving the page.
  useEffect(() => {
    onChrome?.({ hidden: loading && !revealed, scrollPct: 0, lightTop: false, lightBottom: false });
    return () => onChrome?.({ hidden: false, scrollPct: 0, lightTop: false, lightBottom: false, onBackToTop: null });
  }, [loading, revealed, onChrome]);

  // A new language means new letters in the "about" text, and Earth glides smoothly to that region.
  useEffect(() => {
    lettersRef.current = null;
  }, [profile.speaks]);

  const view = LANG_VIEW[profile.learns] ?? LANG_VIEW.es;
  useEffect(() => {
    sphereRef.current?.set({ lon: view.lon, lat: view.lat });
    // The sun belongs to the view: the effect below takes it there, and draws once where nothing else would.
    viewRef.current.target = view;
    viewRef.current.redraw?.();
  }, [view]);

  // Smooth scrolling, and everything that follows the scroll position: the sphere, the hero
  // drawing, the letters that light up, the colour wash and the light footer.
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sunView = viewRef.current;
    // The day passes only where frames are cheap and motion is wanted (Sphere.jsx marks a page
    // without a graphics card). Elsewhere the hero keeps the moment of first light.
    const live = !reduced && !document.documentElement.classList.contains('no-gpu');
    if (!loading) openedRef.current ??= performance.now();
    const secondsSinceFirstLight = (now) => (live && openedRef.current !== null ? (now - openedRef.current) / 1000 - HEAD_START : 0);
    const lenis = reduced
      ? null
      : new Lenis({
          duration: 1.15,
          easing: (t) => Math.min(1, 1.001 - 2 ** (-10 * t)),
          smoothWheel: true,
        });
    lenisRef.current = lenis;

    onChrome?.({
      onBackToTop: () => {
        if (lenis) lenis.scrollTo(0, { duration: 1.2 });
        else window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    });

    let lastPct = -1;
    let lastLightTop = false;
    let lastLightBottom = false;
    let lastPillar = 0;
    let lastLit = -1;
    let lastGeomOpacity = 1;
    let lastStay = '';
    let phraseCard = null;
    let lastScrollY = Number.NaN;
    let lastVw = 0;
    let lastVh = 0;
    let lastRing = '';
    let lastWash = '';
    let lastRim = '';
    let lastSunTime = performance.now();
    let lastAmbientSun = 0;
    let scene = null; // where the sphere is and how far the hero has been scrolled away
    let card = null; // the middle of the phrase card on screen, while it is there
    // Gentle architectural parallax against the pointer (settles to rest when pointer stops).
    const pointer = { x: 0, y: 0 };
    const drift = { x: 0, y: 0 };
    let driftDirty = false;

    // The sphere and its sun. Called when the page has moved and, where time runs, on every frame.
    const placeSphere = (now) => {
      const dt = clamp((now - lastSunTime) / 1000, 0, 0.1);
      lastSunTime = now;
      const { target } = sunView;
      if (!scene || !target) return;

      // Earth glides to another language's part of the world (sphereGL.js); the sun's day goes with it.
      let at = sunView.now;
      if (!at || !live) {
        at = sunView.now = { lat: target.lat, hour: target.hour, decl: target.decl };
      } else if (at.lat !== target.lat || at.hour !== target.hour || at.decl !== target.decl) {
        const k = 1 - Math.exp(-dt * 5.2);
        const near = Math.abs(target.lat - at.lat) + Math.abs(target.hour - at.hour) + Math.abs(target.decl - at.decl) < 1e-4;
        at.lat = near ? target.lat : at.lat + (target.lat - at.lat) * k;
        at.hour = near ? target.hour : at.hour + (target.hour - at.hour) * k;
        at.decl = near ? target.decl : at.decl + (target.decl - at.decl) * k;
      }

      const sun = sunAt(at, secondsSinceFirstLight(now), scene.pGrow);
      sphereRef.current?.set({ x: scene.cx, y: scene.cy, r: scene.r, clip: scene.clip, alpha: scene.alpha, dim: 0, ...sun });

      // While the phrase card is there, its glass catches the sun on the edge that faces it (.sunlit in home.css).
      if (card && phraseCard) {
        const seen = sunOnScreen(sunDirection(sun.sunPhase, sun.sunAz));
        const toSunX = scene.cx + seen.x * scene.r - card.x;
        const toSunY = scene.cy - seen.y * scene.r - card.y;
        // A CSS gradient angle: 0 points up and it turns clockwise.
        const angle = (Math.atan2(toSunX, -toSunY) / DEG).toFixed(1);
        const lit = (seen.inFrame ? seen.visible : 0).toFixed(2);
        if (`${angle}:${lit}` !== lastRim) {
          lastRim = `${angle}:${lit}`;
          phraseCard.style.setProperty('--sun-angle', `${angle}deg`);
          phraseCard.style.setProperty('--sun-lit', lit);
        }
      }
    };

    const updateScene = (scrollY, force = false, now = performance.now()) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const moved = force || Math.abs(scrollY - lastScrollY) > 0.05 || vw !== lastVw || vh !== lastVh;

      // Read phase: batch all layout measurements before any DOM writes to prevent forced reflows.
      let docH = 0;
      let footerTop = Infinity;
      let stageTop = vh * 3;
      let introRect = null;
      let methodTop = Infinity;
      let pillar = lastPillar;
      let cardBox = null;

      if (moved) {
        docH = Math.max(1, document.documentElement.scrollHeight - vh);
        footerTop = footerRef.current ? footerRef.current.getBoundingClientRect().top : Infinity;
        for (let i = 0; i < pillarRefs.current.length; i++) {
          const el = pillarRefs.current[i];
          if (el && el.getBoundingClientRect().top < vh * 0.56) pillar = i;
        }
        if (!loading) {
          stageTop = stageSecRef.current ? stageSecRef.current.getBoundingClientRect().top : vh * 3;
          if (heroSideRef.current) {
            phraseCard ??= heroSideRef.current.querySelector('.sunlit');
            const pGrowPre = clamp(scrollY / (vh * 0.72), 0, 1);
            if (phraseCard && 1 - clamp(pGrowPre / 0.24, 0, 1) > 0) {
              cardBox = phraseCard.getBoundingClientRect();
            }
          }
          if (introTextRef.current && introSecRef.current) {
            introRect = introSecRef.current.getBoundingClientRect();
          }
          if (washRef.current && methodSecRef.current) {
            methodTop = methodSecRef.current.getBoundingClientRect().top;
          }
        }
      }

      if (moved) {
        lastScrollY = scrollY;
        lastVw = vw;
        lastVh = vh;

        const pct = Math.round(clamp(scrollY / docH, 0, 1) * 100);
        const lightTop = footerTop < 44;
        const lightBottom = footerTop < vh - 36;

        if (pct !== lastPct || lightTop !== lastLightTop || lightBottom !== lastLightBottom) {
          lastPct = pct;
          lastLightTop = lightTop;
          lastLightBottom = lightBottom;
          onChrome?.({ scrollPct: pct, lightTop, lightBottom });
        }

        if (pillar !== lastPillar) {
          lastPillar = pillar;
          setActivePillar(pillar);
        }
      }

      // The loader moves the sphere until it has finished.
      if (loading) return;

      if (moved) {
        const cx = vw / 2;
        const cy = vh / 2;
        const baseR = restRadius(vw);
        const bigR = vw <= NARROW ? vw * 0.62 : Math.min(vw * 0.44, vh * 0.62);

        // The sphere grows as the hero scrolls away...
        const pGrow = clamp(scrollY / (vh * 0.72), 0, 1);
        const growEase = 1 - (1 - pGrow) ** 3;

        // ...and fades as the black section arrives.
        const pFadeOut = clamp(1 - (stageTop - vh * 0.25) / (vh * 0.85), 0, 1);

        const r = lerp(baseR, bigR, growEase);
        // Without WebGL a flat disc stands in, and at rest only its right half shows.
        const clip = pGrow < 0.01 ? cx : pGrow < 0.45 ? lerp(cx, 0, pGrow / 0.45) : -1;
        const alpha = 1 - pFadeOut;

        // The sun keeps the page's own time (sun.js); scrolling the hero away turns that clock on by a morning.
        scene = { cx, cy, r, clip, alpha, pGrow };

        // A thin ring around the whole sphere once it is open
        if (orbRingRef.current) {
          const ringAlpha = (clamp((pGrow - 0.35) / 0.5, 0, 1) * alpha * 0.52).toFixed(3);
          const ringSize = `${(r * 2 + 4).toFixed(1)}px`;
          const key = `${ringAlpha}:${ringSize}`;
          if (key !== lastRing) {
            lastRing = key;
            orbRingRef.current.style.opacity = ringAlpha;
            orbRingRef.current.style.width = ringSize;
            orbRingRef.current.style.height = ringSize;
          }
        }

        // The hero drawing opens outwards and fades as the sphere grows.
        const geomOpacity = 1 - clamp(pGrow * 1.4, 0, 1);
        if (heroGeomRef.current && (geomOpacity > 0 || lastGeomOpacity > 0)) {
          lastGeomOpacity = geomOpacity;
          const geom = heroGeomRef.current.style;
          geom.opacity = geomOpacity.toFixed(3);
          geom.setProperty('--grow', growEase.toFixed(3));
          heroGeomRef.current.classList.toggle('is-paused', geomOpacity <= 0.01);
        }

        // The lead and the phrase card leave before the growing planet reaches them: its bright limb would cross their text.
        if (heroSideRef.current) {
          const stay = (1 - clamp(pGrow / 0.24, 0, 1)).toFixed(3);
          if (stay !== lastStay) {
            lastStay = stay;
            heroSideRef.current.style.setProperty('--stay', stay);
            heroSideRef.current.classList.toggle('is-gone', Number(stay) < 0.02);
          }

          // Where the card is, for the light on its rim (placeSphere).
          card = cardBox ? { x: cardBox.left + cardBox.width / 2, y: cardBox.top + cardBox.height / 2 } : null;
        }

        // The "about" text lights up letter by letter as it is scrolled through.
        if (introRect && introTextRef.current) {
          const prog = clamp((vh * 0.72 - introRect.top) / (introRect.height * 0.62), 0, 1);
          let letters = lettersRef.current;
          if (!letters) {
            letters = lettersRef.current = introTextRef.current.querySelectorAll('.ch');
            lastLit = -1;
          }
          const lit = Math.floor(prog * letters.length);
          if (lit !== lastLit) {
            if (lastLit === -1) {
              for (let i = 0; i < letters.length; i++) letters[i].classList.toggle('is-lit', i <= lit);
            } else if (lit > lastLit) {
              for (let i = Math.max(0, lastLit + 1); i <= Math.min(lit, letters.length - 1); i++) {
                letters[i].classList.add('is-lit');
              }
            } else {
              for (let i = Math.max(0, lit + 1); i <= Math.min(lastLit, letters.length - 1); i++) {
                letters[i].classList.remove('is-lit');
              }
            }
            lastLit = lit;
          }
        }

        // A blue wash rises from the bottom-left through the lower sections, and leaves before the footer.
        if (washRef.current && methodSecRef.current) {
          const washIn = clamp(1 - (methodTop - vh * 0.25) / (vh * 0.65), 0, 1);
          const washOut = clamp(1 - (vh * 0.85 - footerTop) / (vh * 0.55), 0, 1);
          const nextWash = (washIn * washOut).toFixed(3);
          if (nextWash !== lastWash) {
            lastWash = nextWash;
            washRef.current.style.opacity = nextWash;
          }
        }
      }

      // The day goes on between scrolls at ~30fps when idle, and every frame during scroll or view glide.
      const { target, now: sunNow } = sunView;
      const sunSettling = Boolean(
        target && sunNow && (sunNow.lat !== target.lat || sunNow.hour !== target.hour || sunNow.decl !== target.decl),
      );
      if (moved || sunSettling) {
        lastAmbientSun = now;
        placeSphere(now);
      } else if (live && scene && scene.alpha > 0.002 && now - lastAmbientSun >= 32) {
        lastAmbientSun = now;
        placeSphere(now);
      }

      // Pointer parallax eases only while active and hero geometry is visible (zero layout reads).
      if (!reduced && !loading && driftDirty && heroGeomRef.current && lastGeomOpacity > 0) {
        const dx = pointer.x - drift.x;
        const dy = pointer.y - drift.y;
        if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
          drift.x = pointer.x;
          drift.y = pointer.y;
          driftDirty = false;
        } else {
          drift.x += dx * 0.07;
          drift.y += dy * 0.07;
        }
        const geom = heroGeomRef.current.style;
        geom.setProperty('--mx', drift.x.toFixed(3));
        geom.setProperty('--my', drift.y.toFixed(3));
      }
    };

    let rafId = 0;
    const raf = (time) => {
      lenis?.raf(time);
      updateScene(lenis ? lenis.scroll : window.scrollY, false, time);
      rafId = requestAnimationFrame(raf);
    };
    sunView.redraw = () => updateScene(lenis ? lenis.scroll : window.scrollY, true);
    updateScene(window.scrollY, true);
    if (!reduced) rafId = requestAnimationFrame(raf);

    const onScroll = () => updateScene(window.scrollY);
    const onPointer = (e) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      driftDirty = true;
    };
    const onResize = () => updateScene(lenis ? lenis.scroll : window.scrollY, true);
    if (reduced) window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });

    return () => {
      cancelAnimationFrame(rafId);
      if (reduced) window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('resize', onResize);
      lenis?.destroy();
      lenisRef.current = null;
      sunView.redraw = null;
    };
  }, [loading, onChrome]);

  const scrollTo = (target) => {
    if (lenisRef.current) lenisRef.current.scrollTo(target, { duration: 1.2 });
    else if (typeof target === 'number') window.scrollTo({ top: target, behavior: 'smooth' });
    else target?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="home">
      {/* The one WebGL sphere, fixed behind every section */}
      <div className="sphere-stage" aria-hidden="true">
        <Sphere ref={sphereRef} />
        <div ref={orbRingRef} className="orb-ring" />
      </div>

      {/* The five vertical lines of the page grid, spaced by the sphere's radius */}
      <div className={`rails ${revealed ? 'is-ready' : ''}`} aria-hidden="true">
        <span className="rail rail-1" />
        <span className="rail rail-2" />
        <span className="rail rail-3" />
        <span className="rail rail-4" />
        <span className="rail rail-5" />
      </div>

      <div ref={washRef} className="ambient-wash" aria-hidden="true" />

      {/* The opening loader, once per visit */}
      {loading && <Loader sphereRef={sphereRef} view={view} onReveal={handleReveal} onDone={handleDone} />}

      <main className={`home-main ${revealed ? 'is-ready' : ''}`}>
        {/* ============ 1. HERO: what this is, and a way to start ============ */}
        <section className="hero">
          <div ref={heroGeomRef} className="hero-geom" aria-hidden="true">
            <Peacock />
          </div>

          <div ref={heroSideRef} className="hero-side">
            <p className="hero-lead">{t('home.lead')}</p>
            <PhraseDemo health={health} />
          </div>

          <div className="hero-main">
            <p className="hero-eyebrow">{t('home.eyebrow')}</p>
            <h1 className="hero-title">
              <Split text={t('home.title', { lang: learnsName })} />
            </h1>

            <div className="start" role="group" aria-label={t('home.start')}>
              <label className="start-cell">
                <span className="label">{t('set.speaks')}</span>
                <select id="home-speaks" value={profile.speaks} onChange={(e) => setProfile({ speaks: e.target.value })}>
                  {SPOKEN.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.native}
                    </option>
                  ))}
                </select>
              </label>
              <label className="start-cell">
                <span className="label">{t('set.learns')}</span>
                <select id="home-learns" value={profile.learns} onChange={(e) => setProfile({ learns: e.target.value })}>
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {cap(nameOf(l.code))} · {l.native}
                    </option>
                  ))}
                </select>
              </label>
              <Link to="learn" id="home-start" className="start-go" data-cursor="→">
                {t('home.start')}
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </section>

        {/* ============ 2. HELLO: the first word, and what Parlance is ============ */}
        <section ref={introSecRef} className="intro">
          <div className="intro-hello">
            <span className="hello-word" lang={learns.code}>
              {learns.hello}
            </span>
            <button
              type="button"
              id="home-hello-play"
              className={`chip hello-play ${speaking === 'home-hello' ? 'is-on' : ''}`}
              data-cursor="▶"
              onClick={() => speak(learns.hello, learns.locale, { id: 'home-hello' })}
            >
              <span aria-hidden="true">▶</span> {t('home.hello', { lang: learnsName })}
            </button>
          </div>

          <div className="intro-body">
            <p ref={introTextRef} className="intro-copy">
              <Split text={t('home.about')} />
            </p>

            <div className="intro-sub">
              <p className="intro-note">{t('home.aboutNote')}</p>
              <Link to="learn" id="home-choose" className="plus" data-cursor="→">
                {t('home.choose')}
              </Link>
            </div>
          </div>
        </section>

        {/* ============ 3. LIVING LANGUAGE MANIFESTO & FIRST LESSON ============ */}
        <section ref={stageSecRef} className="stage">
          <div className="stage-statement">
            {/* Subtle grainy astronomical armillary geometry tying Section 3 back to the Hero Earth */}
            <svg className="stage-astrolabe" viewBox="-400 -400 800 800" aria-hidden="true">
              <circle className="stage-ring" cx="0" cy="0" r="240" />
              <circle className="stage-ring is-dash" cx="0" cy="0" r="326" />
              <circle className="stage-ring is-faint" cx="0" cy="0" r="388" />
              <ellipse className="stage-ring is-tilt" cx="0" cy="0" rx="372" ry="118" transform="rotate(-14)" />
              <line className="stage-axis" x1="-395" y1="0" x2="395" y2="0" />
              <line className="stage-axis" x1="0" y1="-395" x2="0" y2="395" />
            </svg>

            <div className="stage-core">
              <span className="label brace stage-kicker">{t('home.situations')}</span>
              <h2 className="stage-headline">
                <Split text={t('home.statement')} />
              </h2>

              {/* Interactive 8-Language Living Constellation: tap any language to switch & hear it spoken */}
              <div className="stage-langs" role="list" aria-label={t('set.learns')}>
                {LANGUAGES.map((l) => {
                  const wl = WORLD_LANGUAGES[l.code];
                  const active = profile.learns === l.code;
                  const isTalking = speaking === `stage-hello-${l.code}`;
                  return (
                    <button
                      key={l.code}
                      type="button"
                      className={`stage-lang-pill ${active ? 'is-active' : ''} ${isTalking ? 'is-speaking' : ''}`}
                      style={{ '--lang-accent': wl?.accent ?? '#a1e0e7' }}
                      aria-pressed={active}
                      onClick={() => {
                        setProfile({ learns: l.code });
                        speak(l.hello, l.locale, { id: `stage-hello-${l.code}` });
                      }}
                    >
                      <span className="stage-lang-top">
                        <span className="stage-lang-dot" />
                        <span className="stage-lang-reach">
                          {l.code.toUpperCase()} · {wl?.speakers ?? ''}
                        </span>
                      </span>
                      <span className="stage-lang-hello" lang={l.code}>
                        {l.hello}
                      </span>
                      <span className="stage-lang-name">{cap(nameOf(l.code))}</span>
                    </button>
                  );
                })}
              </div>

              {/* Clean architectural bridge connecting the manifesto straight to the Explore globe */}
              <div className="stage-bridge">
                <span className="stage-bridge-stat">
                  <strong>08</strong> {t('home.situations')}
                </span>
                <span className="stage-bridge-sep" aria-hidden="true" />
                <span className="stage-bridge-stat">
                  <strong>04</strong> {STEPS.map((s) => t(`step.${s}`)).join(' · ')}
                </span>
                <span className="stage-bridge-sep" aria-hidden="true" />
                <Link to="world" className="stage-bridge-link">
                  {t('nav.explore')} · {reachOf(t, profile.learns)} <span aria-hidden="true">→</span>
                </Link>
              </div>
            </div>
          </div>

          <div className="stage-cta">
            <Link to={firstLink} id="home-first-lesson" className="stage-play">
              {t('home.firstLesson')}
            </Link>
            <p className="stage-caption">
              {firstTitle} · {cap(learnsName)} · {levelName(firstLevel)}
            </p>
          </div>
        </section>

        {/* ============ 4. HOW IT WORKS: the four steps of a lesson ============ */}
        <section ref={methodSecRef} className="method">
          <div className="method-head">
            <div className="method-kicker label brace">{t('home.how')}</div>
            <h2 className="method-intro">
              <Split text={t('home.howTitle')} />
            </h2>
            <p className="method-side">{t('home.howNote')}</p>
          </div>

          <div className="method-grid">
            <div className="method-diagram">
              <Diagram active={activePillar} />
            </div>

            <ol className="method-list">
              {STEPS.map((id, i) => (
                <li
                  key={id}
                  ref={(el) => {
                    pillarRefs.current[i] = el;
                  }}
                  className={`pillar ${activePillar === i ? 'is-active' : ''}`}
                >
                  <span className="pillar-num">0{i + 1}</span>
                  <h3 className="pillar-title">{t(`step.${id}`)}</h3>
                  <p className="pillar-body">{t(`home.how.${id}`)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ============ 5. THE SITUATIONS: curated 12-column generative editorial showcase ============ */}
        <section className="gallery">
          <div className="gallery-header">
            <div className="gallery-header-copy">
              <span className="label brace gallery-kicker">{t('home.situations')}</span>
              <h2 className="gallery-heading">
                <Split text={t('learn.title', { lang: learnsName })} />
              </h2>
            </div>
            <Link to="learn" id="home-view-all" className="gallery-all-btn plus">
              {t('home.viewAll')}
            </Link>
          </div>

          <div className="gallery-grid">
            {FEATURED.map(({ id, span }, idx) => {
              const scenario = scenarioById(id);
              const title = t(`scene.${id}.title`);
              const sampleLine = scenario?.lines?.[1] ?? scenario?.lines?.[0];
              const targetQuote = sampleLine ? lineIn(sampleLine, profile.learns) : { text: '', roman: '' };
              const meaningQuote = sampleLine ? lineIn(sampleLine, profile.speaks) : { text: '' };
              const cobalt = isCobaltScene(id);
              return (
                <article key={id} className={`gallery-item ${span}`}>
                  <Link to={`learn/${id}`} className={`gallery-card ${cobalt ? 'is-cobalt' : ''}`}>
                    <div className="gallery-art">
                      <ScenePlate id={id} lang={profile.learns} />
                      <div className="gallery-art-badges">
                        <span className="gallery-index">{String(idx + 1).padStart(2, '0')}</span>
                        <span className="gallery-lvl">{levelName(scenario.level)}</span>
                      </div>
                    </div>

                    <div className="gallery-body">
                      <h3 className="gallery-title">{title}</h3>
                      {targetQuote.text && (
                        <div className="gallery-dialogue">
                          <p className="gallery-quote" lang={profile.learns}>
                            “{targetQuote.text}”
                          </p>
                          {meaningQuote.text && meaningQuote.text !== targetQuote.text && (
                            <p className="gallery-meaning">{meaningQuote.text}</p>
                          )}
                        </div>
                      )}
                      <div className="gallery-foot">
                        <span className="gallery-lines">{t('learn.lines', { n: scenario.lines.length })}</span>
                        <span className="gallery-go">
                          {t('act.open')} <span aria-hidden="true">→</span>
                        </span>
                      </div>
                    </div>
                  </Link>
                </article>
              );
            })}

            {/* Row 3 companion card: live 3D dotted orbital globe spotlight tailored to the learner's language */}
            {(() => {
              const wl = WORLD_LANGUAGES[profile.learns] ?? WORLD_LANGUAGES.es;
              return (
                <article className="gallery-item span-5">
                  <Link to="world" className="world-spotlight" style={{ '--spot-accent': wl.accent }}>
                    <div className="world-spot-canvas" aria-hidden="true">
                      <ScenePlate id="world" lang={profile.learns} />
                    </div>
                    <div className="world-spot-content">
                      <span className="label brace world-spot-kicker">{t('world.kicker')}</span>
                      <h3 className="world-spot-title">
                        <Rich text={t('world.where', { lang: learnsName })} />
                      </h3>
                      <p className="world-spot-meta">
                        <Rich text={t('world.speakers', { n: figure(profile.speaks, wl.speakers) })} /> · {reachOf(t, profile.learns, profile.speaks)}
                      </p>
                      <div className="world-spot-hubs">
                        {wl.hubs.slice(0, 4).map((h) => (
                          <span key={h.name} className="world-spot-hub">
                            <i />
                            {h.name}
                          </span>
                        ))}
                      </div>
                      <span className="world-spot-go">
                        {t('world.globe')} <span aria-hidden="true">→</span>
                      </span>
                    </div>
                  </Link>
                </article>
              );
            })()}
          </div>
        </section>

        {/* ============ 6. ONE LAST INVITATION ============ */}
        <section className="closing">
          <div className="closing-rings" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <Link to="learn" id="home-cta-speak" className="closing-link" data-cursor="→">
            {t('home.closing')}
          </Link>
        </section>

        {/* ============ 7. THE LIGHT FOOTER ============ */}
        <footer ref={footerRef} className="site-footer">
          <div className="footer-arcs" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>

          <div className="footer-grid">
            <nav className="footer-nav" aria-label={t('nav.menu')}>
              <button type="button" className="footer-nav-item" data-cursor="↑" onClick={() => scrollTo(0)}>
                {t('nav.home')}
              </button>
              <Link to="learn" className="footer-nav-item" data-cursor="→">
                {t('nav.learn')}
              </Link>
              <Link to="world" className="footer-nav-item" data-cursor="→">
                {t('nav.explore')}
              </Link>
              <Link to="review" className="footer-nav-item" data-cursor="→">
                {t('nav.review')}
              </Link>
            </nav>

            {/* The page opened with hello in the language being learned; it closes with see you soon. */}
            <div className="footer-bye">
              <button
                type="button"
                id="home-bye-play"
                className={`footer-bye-word serif ${speaking === 'home-bye' ? 'is-on' : ''}`}
                lang={learns.code}
                data-cursor="▶"
                onClick={() => speak(learns.bye, learns.locale, { id: 'home-bye' })}
              >
                {learns.bye}
              </button>
              {speaksBye !== learns.bye && <span className="footer-bye-meaning label">{speaksBye}</span>}
            </div>

            <div className="footer-info">
              <div className="footer-block">
                <span className="footer-label serif">{t('footer.course')}</span>
                <p>{course}</p>
                <p className="footer-clock">
                  <LiveClock />
                </p>
              </div>

              <div className="footer-block">
                <span className="footer-label serif">{t('footer.tutor')}</span>
                <p>
                  <button type="button" id="footer-ai" className="footer-ai" onClick={() => (locked ? navigate('login') : openConnect())}>
                    {health?.mode === 'live' ? t('ai.connected', { model: health.model }) : `${t('ai.off')} · ${t('ai.connect')}`}
                  </button>
                </p>
                <p>{health?.voice === 'neural' ? t('status.neuralVoice') : t('status.browserVoice')}</p>
              </div>

              <div className="footer-block">
                <span className="footer-label serif">{t('footer.quick')}</span>
                <ul className="footer-quick">
                  {QUICK.map((id) => (
                    <li key={id}>
                      <Link to={`learn/${id}`}>{t(`scene.${id}.title`)} ↗</Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
