/**
 * Client hash router (src/route.js) tested against a model with a synthetic window object:
 * navigate() updates location.hash and previousRoute(), navigating to the current route is a
 * no-op that leaves previousRoute() untouched, and external hashchange/popstate events keep
 * current and previousRoute() synchronized.
 */
export default {
  id: 57,
  kind: 'logic',
  name: 'client router tracks hash changes, popstate events, no-op navigation, and previousRoute accurately',
  async run({ rng, check, equal, note }) {
    const prevWindow = globalThis.window;
    const listeners = new Map();
    let scrolls = 0;
    let pushes = 0;
    const win = {
      location: { hash: '#/learn' },
      history: {
        pushState(_s, _t, url) {
          pushes += 1;
          win.location.hash = url;
        },
      },
      scrollTo() {
        scrolls += 1;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
    };
    globalThis.window = win;

    try {
      const { navigate, previousRoute } = await import(`../../../src/route.js?layer57=${Date.now()}`);
      let modelCur = 'learn';
      let modelPrev = '';
      const routes = ['', 'learn', 'learn/cafe', 'learn/hotel', 'foundation/sounds', 'review', 'world', 'login', 'signup', 'reset', 'account', 'privacy'];

      const steps = 150;
      for (let i = 0; i < steps; i += 1) {
        const target = rng.pick(routes);
        if (rng.bool(0.7)) {
          const beforePush = pushes;
          const beforeScroll = scrolls;
          const prefixed = rng.pick([target, `/${target}`, `#/${target}`]);
          navigate(prefixed);
          if (target === modelCur) {
            equal(pushes, beforePush, 'navigate to same route called pushState');
            equal(scrolls, beforeScroll, 'navigate to same route scrolled');
          } else {
            modelPrev = modelCur;
            modelCur = target;
            equal(win.location.hash, `#/${target}`, 'location.hash mismatch after navigate');
            equal(pushes, beforePush + 1, 'navigate did not call pushState');
          }
        } else {
          win.location.hash = `#/${target}`;
          const ev = rng.pick(['hashchange', 'popstate']);
          for (const fn of listeners.get(ev) ?? []) fn();
          if (target !== modelCur) {
            modelPrev = modelCur;
            modelCur = target;
          }
        }
        equal(previousRoute(), modelPrev, `previousRoute mismatch at step ${i}`);
      }
      check(pushes > 20, 'exercised real navigation');
      note(`${steps} random navigate/hashchange/popstate steps matched router model (${pushes} pushStates)`);
    } finally {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
    }
  },
};
