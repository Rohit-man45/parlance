/**
 * Shared browser harness for layers 61 to 100.
 *
 * Launches Chrome once per runner process (so 40 layers do not pay 40 browser startups),
 * gives each layer its own throwaway Parlance server on port 0 and one or more isolated
 * incognito browser contexts (fresh localStorage, sessionStorage, cache), and tracks
 * uncaught page errors, CSP violations, and unexpected console errors.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, sleep, until } from './harness.js';
import { startApp } from './server-kit.js';

let puppeteerMod = null;
let sharedBrowser = null;

async function loadPuppeteer() {
  if (puppeteerMod) return puppeteerMod;
  try {
    puppeteerMod = (await import('puppeteer-core')).default;
    return puppeteerMod;
  } catch (err) {
    if (process.env.PUPPETEER_MODULE) {
      puppeteerMod = (await import(pathToFileURL(process.env.PUPPETEER_MODULE).href)).default;
      return puppeteerMod;
    }
    throw new Error(`Browser layers need puppeteer-core (install it or set PUPPETEER_MODULE): ${err.message}`);
  }
}

export async function getBrowser() {
  if (sharedBrowser?.connected) return sharedBrowser;
  const puppeteer = await loadPuppeteer();
  const executablePath = process.env.CHROME_PATH || '/usr/bin/google-chrome';
  sharedBrowser = await puppeteer.launch({
    executablePath,
    headless: 'new',
    protocolTimeout: 120_000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  });
  return sharedBrowser;
}

export async function closeBrowser() {
  if (sharedBrowser) {
    await sharedBrowser.close().catch(() => {});
    sharedBrowser = null;
  }
}

/** True when a console error is only Chromium's built-in log for an HTTP 4xx/5xx fetch response or offline error. */
const isNetworkConsoleNoise = (text) =>
  /Failed to load resource: (the server responded with a status of (4\d\d|5\d\d)|net::ERR_)/.test(text);

/**
 * Starts a throwaway Parlance server backed by dist/ and hands `{ app, openContext }` to `fn`.
 * Every browser context and the server are closed in finally.
 */
export async function withBrowserApp(serverOpts, fn) {
  if (!existsSync(path.join(ROOT, 'dist', 'index.html'))) throw new Error('run npm run build first');
  const browser = await getBrowser();
  const app = await startApp(serverOpts);
  const contexts = [];

  let autoUser = 0;
  async function openContext({ w = 1440, h = 900, dpr = 1, touch = false, reduced = false, speaks = 'en', learns = 'es', level = 'A1', preseed = true, storage = null, signedIn = false, beforeLoad = null } = {}) {
    const ctx = await browser.createBrowserContext();
    contexts.push(ctx);
    const page = await ctx.newPage();
    await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch });
    if (reduced) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);

    let authSeed = null;
    if (signedIn) {
      autoUser += 1;
      const email = signedIn.email || `auto${autoUser}.${Date.now()}@example.com`;
      const password = signedIn.password || 'clear-morning-parlance';
      const name = signedIn.name ?? 'Learner';
      const reg = await app.call('POST', '/api/auth/signup', { body: { email, password, name } });
      if (reg.status !== 201) throw new Error(`openContext signedIn signup failed: ${reg.status} ${reg.text}`);
      authSeed = { token: reg.json.token, user: reg.json.user, email, password };
    }

    if (preseed || storage || authSeed) {
      const base = storage ? { ...storage } : { 'parlance:v2': JSON.stringify({ profile: { speaks, learns, level }, progress: {}, cards: {}, gone: {}, custom: null, owner: authSeed?.user?.id ?? null }) };
      if (authSeed) base['parlance:session'] = JSON.stringify({ token: authSeed.token, user: authSeed.user });
      await page.evaluateOnNewDocument((entries) => {
        try {
          for (const [k, v] of Object.entries(entries)) {
            if (!localStorage.getItem(k)) localStorage.setItem(k, v);
          }
        } catch {
          /* storage blocked on purpose in resilience tests */
        }
      }, base);
    }
    if (beforeLoad) await page.evaluateOnNewDocument(beforeLoad);

    const pageErrors = [];
    const cspErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e?.message || e)));
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const text = msg.text();
      if (/Content Security Policy|Refused to load|Refused to execute|Refused to connect/i.test(text)) cspErrors.push(text);
      else consoleErrors.push(text);
    });

    const wrap = {
      ctx,
      page,
      pageErrors,
      cspErrors,
      consoleErrors,
      async go(route = '', waitMs = 450) {
        await page.goto(`${app.url}/#/${route}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        await page.waitForSelector('.app', { timeout: 15_000 });
        if (waitMs) await sleep(waitMs);
      },
      async fill(selector, value) {
        await page.waitForSelector(selector, { visible: true, timeout: 10_000 });
        await page.click(selector, { count: 3 });
        await page.keyboard.press('Backspace');
        if (value) await page.type(selector, value, { delay: 0 });
      },
      async click(selector) {
        await page.waitForSelector(selector, { visible: true, timeout: 10_000 });
        await page.click(selector);
      },
      async text(selector) {
        return page.$eval(selector, (el) => (el.textContent || '').trim()).catch(() => '');
      },
      async exists(selector) {
        return Boolean(await page.$(selector));
      },
      async waitText(selector, pred, timeout = 8000) {
        await until(
          async () => {
            const t = await wrap.text(selector);
            return typeof pred === 'function' ? pred(t) : t.includes(pred);
          },
          { timeout, every: 40, what: `${selector} text` },
        );
      },
      /** Opens a second tab in the SAME browser context (shared localStorage). */
      async newTab() {
        const p2 = await ctx.newPage();
        await p2.setViewport({ width: w, height: h, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch });
        p2.on('pageerror', (e) => pageErrors.push(`[tab2] ${e?.message || e}`));
        return p2;
      },
      /** Asserts zero pageerrors, zero CSP violations, and (unless allowNetworkNoise) zero console errors. */
      assertClean(check, { allowNetworkNoise = false } = {}) {
        check(pageErrors.length === 0, `pageerrors: ${pageErrors.join(' | ')}`);
        check(cspErrors.length === 0, `CSP violations: ${cspErrors.join(' | ')}`);
        const badConsole = allowNetworkNoise ? consoleErrors.filter((t) => !isNetworkConsoleNoise(t)) : consoleErrors;
        check(badConsole.length === 0, `console errors: ${badConsole.join(' | ')}`);
      },
      /** Inspects live DOM geometry and visible copy for layout bugs or untranslated tokens. */
      async inspectLayout() {
        return page.evaluate(() => {
          const vw = window.innerWidth;
          const sw = document.documentElement.scrollWidth;
          const tl = document.querySelector('.chrome-tl')?.getBoundingClientRect();
          const tr = document.querySelector('.chrome-tr')?.getBoundingClientRect();
          const chromeVisible = Boolean(tl && tr && tl.width > 0 && tr.width > 0 && getComputedStyle(document.querySelector('.chrome')).opacity !== '0');
          const chromeOverlap = chromeVisible && !(tl.right <= tr.left + 1 || tr.right <= tl.left + 1 || tl.bottom <= tr.top + 1 || tr.bottom <= tl.top + 1);
          const inputs = [...document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])')]
            .filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0)
            .map((el) => ({ id: el.id, fontSize: parseFloat(getComputedStyle(el).fontSize) }));
          const buttons = [...document.querySelectorAll('main button, main a.primary-btn, main a.ghost-btn')]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
            })
            .map((el) => {
              const r = el.getBoundingClientRect();
              return { id: el.id || el.textContent.trim().slice(0, 24), left: r.left, right: r.right, width: r.width, height: r.height };
            });
          const clippedButtons = buttons.filter((b) => b.right > vw + 2 || b.left < -2);
          const bodyText = (document.body.innerText || '').trim();
          const rawPlaceholders = bodyText.match(/\{(?:name|email|seconds|lang|model|ms|n|ok|total|reset|scene|said)\}/g) ?? [];
          const rawKeys = bodyText.match(/\b(?:auth|acct|priv|nav|review|learn)\.[a-z0-9.]+\b/g) ?? [];
          return { vw, sw, overflow: sw > vw + 1, chromeOverlap, inputs, clippedButtons, rawPlaceholders, rawKeys };
        });
      },
    };
    return wrap;
  }

  try {
    return await fn({ app, openContext });
  } finally {
    await Promise.all(contexts.map((c) => c.close().catch(() => {})));
    await app.close();
  }
}

/** Signs up through the real UI on #/signup, returns the shown recovery code, and completes the code step. */
export async function uiSignUp(client, { email, password, name = '' }) {
  await client.go('signup', 450);
  await client.fill('#auth-email', email);
  await client.fill('#auth-password', password);
  if (name) await client.fill('#auth-name', name);
  await client.click('#auth-submit');
  await client.page.waitForSelector('#code-value', { visible: true, timeout: 10_000 });
  const code = await client.text('#code-value');
  await client.click('#code-check');
  await client.click('#code-done');
  await until(async () => !(await client.exists('#code-value')), { timeout: 8000, every: 40, what: 'leaving code step' });
  return code;
}
