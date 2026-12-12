/**
 * The web server: a few JSON endpoints in front of the tutor, the accounts, and the built app.
 *
 *   GET  /api/health    which mode the tutor is in (demo or live), whose key it uses, which providers a browser may name,
 *                       and whether this server has accounts
 *   POST /api/turn      one step of a role-play
 *   POST /api/scenario  write a new situation (needs a model)
 *   POST /api/ask       answer a question about the language (needs a model)
 *   POST /api/say       how to say something in the language being learned (needs a model)
 *   POST /api/recap     coaching notes after a role-play
 *   POST /api/ai/check  one very small model call that shows whether the key works
 *   POST /api/speak     a phrase as audio (only when a voice model is configured)
 *   GET  /api/trace     for developers: recent tutor calls with time, tokens, repairs
 *
 *   POST   /api/auth/signup   a new account                       -> { user, token, recoveryCode }
 *   POST   /api/auth/login    email and password                  -> { user, token }
 *   POST   /api/auth/reset    email, recovery code, new password  -> { user, token, recoveryCode }
 *   POST   /api/auth/logout   ends the session of the token sent
 *   GET    /api/me            who is signed in                    -> { user }
 *   PATCH  /api/me            a new name                          -> { user }
 *   POST   /api/me/password   a new password; other devices are signed out
 *   POST   /api/me/recovery   a new recovery code                 -> { recoveryCode }
 *   POST   /api/me/delete     deletes the account and what it holds
 *   GET    /api/me/state      the learner's progress in the account           -> { state, rev, now }
 *   PUT    /api/me/state      joins the browser's copy with the account's     -> { state, rev, now }
 *
 * A request may carry a model key of the learner's own (see providers.js). It
 * is then answered with that key, whatever the server itself is set up with.
 *
 * A signed-in browser sends "Authorization: Bearer <token>". The token is kept
 * by the browser's own storage and not in a cookie: the app also has to work
 * inside a frame on another site, where cookies are not sent, and a request
 * that needs a header cannot be forged from another site the way a cookie can.
 *
 * On disk the server keeps accounts and nothing else (accounts.js). In memory
 * it holds a short call log (trace.js), answers worth keeping for an hour
 * (cache.js), the tutors built for the last few keys that browsers sent, and
 * the counters that slow down guessing (throttle.js).
 */
import express from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { STATE_BYTES } from '../shared/state.js';
import { createAccounts, idOf } from './accounts.js';
import { createCache } from './cache.js';
import { readConfig } from './config.js';
import { HttpError } from './errors.js';
import { createClient } from './llm.js';
import { weakness } from './passwords.js';
import { PROMPT_VERSION } from './prompts.js';
import { fingerprint, providerList, readCredentials } from './providers.js';
import {
  AskRequest,
  CoachRequest,
  ConfirmRequest,
  LoginRequest,
  PasswordRequest,
  RecapRequest,
  RenameRequest,
  ResetRequest,
  SayRequest,
  ScenarioRequest,
  SignupRequest,
  SpeakRequest,
  StateRequest,
  TurnRequest,
} from './schemas.js';
import { serveStatic } from './static.js';
import { createBackoff, createLimiter } from './throttle.js';
import { recent, totals } from './trace.js';
import { createSpeaker } from './tts.js';
import { createTutor } from './tutor.js';

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

/** How many tutors built for keys sent by browsers are kept ready. */
const TUTORS_KEPT = 20;

/** The account routes. They have limits of their own (see createApp), so the general one below leaves them alone. */
const isAccountRoute = (pathname) => pathname.startsWith('/auth/') || pathname === '/me' || pathname.startsWith('/me/');

/** A small per-address limit, so a bug or a stuck loop cannot burn through an API key. */
function rateLimit(perMinute) {
  let hits = new Map();
  setInterval(() => (hits = new Map()), 60_000).unref();
  return (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || isAccountRoute(req.path)) return next();
    const count = (hits.get(req.ip) ?? 0) + 1;
    hits.set(req.ip, count);
    if (count > perMinute) return res.status(429).set('Retry-After', '60').json({ error: 'Too many requests. Give it a minute.' });
    next();
  };
}

/**
 * Chooses the tutor that answers a request. A request that carries a key
 * (providers.js) gets a tutor built for that key. The most recently used ones
 * are kept, found again by a hash of the credentials, so that a new client is
 * not built for every request. Any other request gets the server's own tutor.
 */
function tutorChooser({ config, own, connect, cache }) {
  const kept = createCache({ limit: TUTORS_KEPT, maxAgeMs: Infinity });
  return (headers) => {
    const sent = readCredentials(headers);
    if (!sent) return own;
    const id = fingerprint(sent);
    let tutor = kept.get(id);
    if (!tutor) {
      const { apiKey, model, provider } = sent;
      // borrowedKey: the key is the learner's, so what the model API says about it stays out of this server's log (llm.js).
      const client = connect({ apiKey, baseUrl: provider.baseUrl, model, timeoutMs: config.llm.timeoutMs, borrowedKey: true });
      tutor = createTutor(config, client, { source: 'browser', cache });
      kept.set(id, tutor);
    }
    return tutor;
  };
}

/** Checks the request body against a schema before the handler sees it. A refusal names the field, so a form can point at it. */
const withBody = (schema, handler) => async (req, res) => {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new HttpError(400, `Invalid request: ${issue.path.join('.') || 'body'} ${issue.message}.`, '', '', { field: String(issue.path[0] ?? '') });
  }
  await handler(parsed.data, res, req);
};

/** Reads the body of a request with one of the JSON readers below, for the one route that reads its body itself. */
const readBody = (reader, req, res) => new Promise((resolve, reject) => reader(req, res, (err) => (err ? reject(err) : resolve())));

const squeeze = promisify(gzip);

/**
 * Sends a learner's state. It is mostly the same field names over and over, so it is sent
 * compressed to a browser that reads that; a short answer is not worth the work.
 */
async function sendState(req, res, value) {
  const body = JSON.stringify(value);
  res.type('json');
  if (body.length < 2048 || !/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) return res.send(body);
  return res.set({ 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }).send(await squeeze(body));
}

/** The token of a signed-in browser, or '' when the request carries none. */
const bearerOf = (req) => /^Bearer ([A-Za-z0-9._-]{20,200})$/.exec(String(req.headers.authorization ?? ''))?.[1] ?? '';

/**
 * What every response says about how the page may be used. The app loads
 * nothing from other sites, so the policy can name this origin alone; styles
 * set from scripts (React's style attributes) need 'unsafe-inline', scripts do not.
 * The build writes its smallest font files into the stylesheet as data: addresses,
 * and the grain and the pictures drawn in the browser are data: or blob: images.
 */
function securityHeaders(config) {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(config.frameAncestors ? [`frame-ancestors ${config.frameAncestors}`] : []),
  ].join('; ');
  return (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', policy);
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(), usb=(), microphone=(self)');
    if (config.https) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  };
}

/** How fast the account routes may be used. Tests pass other numbers. */
export const ACCOUNT_LIMITS = {
  attempts: { max: 30, windowMs: 10 * 60_000 }, // sign-in, sign-up and reset together, for one address
  signups: { max: 10, windowMs: 60 * 60_000 }, // new accounts from one address
  sync: { max: 300, windowMs: 10 * 60_000 }, // reads and writes of one account's progress, from all its devices together
  backoff: {}, // the defaults of createBackoff(): five free failures, then a wait that doubles
};

/**
 * `connect` builds a model client from the settings createClient() takes
 * (llm.js), and `cache` holds answers worth keeping. Tests replace them, and
 * the tutor, with their own. `accounts` is the account store (accounts.js);
 * without one the server has no sign-in and the account routes answer 503.
 */
export function createApp(
  config = readConfig(),
  {
    connect = createClient,
    cache = createCache(),
    tutor = createTutor(config, config.live ? connect(config.llm) : null, { cache }),
    speak = createSpeaker(config.tts),
    accounts = null,
    limits = ACCOUNT_LIMITS,
    now = Date.now,
  } = {},
) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);
  app.use(securityHeaders(config));

  // Every body is small except a learner's whole progress. That one is read by its own route, and only
  // after the sender has shown a session, so that nobody else can make the server read megabytes.
  const small = express.json({ limit: '32kb' });
  const large = express.json({ limit: STATE_BYTES });
  app.use((req, res, next) => (req.method === 'PUT' && req.path === '/api/me/state' ? next() : small(req, res, next)));
  app.use('/api', rateLimit(config.rateLimitPerMinute));

  const tutorFor = tutorChooser({ config, own: tutor, connect, cache });
  const about = (which) => ({ mode: which.mode, model: which.model, voice: speak ? 'neural' : 'browser', promptVersion: PROMPT_VERSION });
  const providers = providerList();

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store'); // an answer depends on the key the request carried, so nothing in between may keep it
    next();
  });

  // Health always answers, so that the app can start and offer to put right a key that does not fit
  // (a provider this server no longer knows, for instance). It then describes the server's own tutor
  // and says what is wrong with the key. Every other route refuses such a request.
  app.get('/api/health', (req, res) => {
    let mine = tutor;
    let keyProblem;
    try {
      mine = tutorFor(req.headers);
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      keyProblem = err.message;
    }
    res.json({ ...about(mine), source: mine.mode === 'live' ? mine.source : 'none', providers, accounts: Boolean(accounts), ...(keyProblem && { keyProblem }) });
  });

  /* ---------- Accounts ---------- */

  const attempts = createLimiter({ ...limits.attempts, now });
  const signups = createLimiter({ ...limits.signups, now });
  const syncs = createLimiter({ ...limits.sync, now });
  // Two brakes on guessing a secret: one address trying one account, and everyone trying that account together.
  // The second allows four times as many misses, so a stranger cannot lock the owner out with a handful of tries.
  const guesses = createBackoff({ ...limits.backoff, now });
  const crowd = createBackoff({ ...limits.backoff, free: (limits.backoff.free ?? 5) * 4, now });

  const slowDown = (seconds) => new HttpError(429, `Too many tries. Wait ${seconds} seconds and try again.`, '', 'slow_down', { retryAfter: seconds });
  const weak = (reason) => new HttpError(400, 'That password cannot be used.', '', `weak_${reason}`);

  /** Refuses when accounts are off, and when one address is trying too often. */
  const guarded = (handler) => async (input, res, req) => {
    if (!accounts) throw new HttpError(503, 'This server has no accounts.', '', 'accounts_off');
    const wait = attempts.take(req.ip);
    if (wait) throw slowDown(wait);
    await handler(input, res, req);
  };

  /**
   * Makes one attempt at a secret with `tries`, unless too many have missed already; a miss makes the next
   * wait longer. One address gets one attempt at one account at a time: a burst sent at the same moment
   * would otherwise all be let through before the first miss is counted.
   */
  const inFlight = new Set();
  async function guess(kind, id, ip, tries) {
    const [mine, everyone] = [`${kind}:${id}:${ip}`, `${kind}:${id}`];
    const wait = Math.max(guesses.wait(mine), crowd.wait(everyone), inFlight.has(mine) ? 1 : 0);
    if (wait) throw slowDown(wait);
    inFlight.add(mine);
    try {
      const result = await tries();
      guesses.clear(mine);
      return result;
    } catch (err) {
      if (['wrong_login', 'wrong_code', 'wrong_password'].includes(err.code)) {
        guesses.fail(mine);
        crowd.fail(everyone);
      }
      throw err;
    } finally {
      inFlight.delete(mine);
    }
  }

  /** Runs a handler for a signed-in request: handler(auth, input, res, req) with auth = { user, id, session }. */
  const signedIn = (schema, handler) => async (req, res) => {
    if (!accounts) throw new HttpError(503, 'This server has no accounts.', '', 'accounts_off');
    const auth = await accounts.authenticate(bearerOf(req));
    if (!auth) throw new HttpError(401, 'You are signed out. Sign in again.', '', 'signed_out');
    if (!schema) return handler(auth, null, res, req);
    return withBody(schema, (input) => handler(auth, input, res, req))(req, res);
  };

  app.post(
    '/api/auth/signup',
    withBody(
      SignupRequest,
      guarded(async ({ email, password, name }, res, req) => {
        const reason = weakness(password, email);
        if (reason) throw weak(reason);
        const wait = signups.take(req.ip);
        if (wait) throw slowDown(wait);
        res.status(201).json(await accounts.create({ email, password, name }));
      }),
    ),
  );

  app.post(
    '/api/auth/login',
    withBody(
      LoginRequest,
      guarded(async ({ email, password }, res, req) => res.json(await guess('login', idOf(email), req.ip, () => accounts.login({ email, password })))),
    ),
  );

  app.post(
    '/api/auth/reset',
    withBody(
      ResetRequest,
      guarded(async ({ email, code, password }, res, req) => {
        const reason = weakness(password, email);
        if (reason) throw weak(reason);
        res.json(await guess('reset', idOf(email), req.ip, () => accounts.reset({ email, code, password })));
      }),
    ),
  );

  app.post('/api/auth/logout', async (req, res) => {
    if (!accounts) throw new HttpError(503, 'This server has no accounts.', '', 'accounts_off');
    await accounts.logout(bearerOf(req));
    res.status(204).end();
  });

  app.get(
    '/api/me',
    signedIn(null, (auth, _input, res) => res.json({ user: auth.user })),
  );

  app.patch(
    '/api/me',
    signedIn(RenameRequest, async (auth, { name }, res) => res.json({ user: await accounts.rename(auth.id, name) })),
  );

  app.post(
    '/api/me/password',
    signedIn(PasswordRequest, async (auth, { current, password }, res, req) => {
      const reason = weakness(password, auth.user.email);
      if (reason) throw weak(reason);
      await guess('password', auth.id, req.ip, () => accounts.changePassword(auth.id, auth.session, current, password));
      res.status(204).end();
    }),
  );

  app.post(
    '/api/me/recovery',
    signedIn(ConfirmRequest, async (auth, { password }, res, req) =>
      res.json({ recoveryCode: await guess('password', auth.id, req.ip, () => accounts.newRecoveryCode(auth.id, password)) }),
    ),
  );

  // A POST, not a DELETE: the password that confirms it travels in the body, and some proxies drop the body of a DELETE.
  app.post(
    '/api/me/delete',
    signedIn(ConfirmRequest, async (auth, { password }, res, req) => {
      await guess('password', auth.id, req.ip, () => accounts.remove(auth.id, password));
      res.status(204).end();
    }),
  );

  app.get(
    '/api/me/state',
    signedIn(null, async (auth, _input, res, req) => {
      const wait = syncs.take(auth.id);
      if (wait) throw slowDown(wait);
      await sendState(req, res, await accounts.readState(auth.id));
    }),
  );

  app.put(
    '/api/me/state',
    signedIn(null, async (auth, _input, res, req) => {
      const wait = syncs.take(auth.id);
      if (wait) throw slowDown(wait);
      await readBody(large, req, res);
      await withBody(StateRequest, async ({ state }) => sendState(req, res, await accounts.joinState(auth.id, state)))(req, res);
    }),
  );

  /** Requires a signed-in session on app/tutor routes whenever accounts are enabled, then resolves the tutor. */
  const member = async (req, res, next) => {
    if (accounts) {
      const auth = await accounts.authenticate(bearerOf(req));
      if (!auth) throw new HttpError(401, 'You are signed out. Sign in again.', '', 'signed_out');
      res.locals.auth = auth;
    }
    res.locals.tutor = tutorFor(req.headers);
    next();
  };

  app.post('/api/turn', member, withBody(TurnRequest, async (input, res) => res.json(await res.locals.tutor.turn(input))));

  app.post('/api/scenario', member, withBody(ScenarioRequest, async (input, res) => res.json(await res.locals.tutor.buildScenario(input))));

  app.post('/api/ask', member, withBody(AskRequest, async (input, res) => res.json(await res.locals.tutor.ask(input))));

  app.post('/api/coach', member, withBody(CoachRequest, async (input, res) => res.json(await res.locals.tutor.coach(input))));

  app.post('/api/say', member, withBody(SayRequest, async (input, res) => res.json(await res.locals.tutor.say(input))));

  app.post('/api/recap', member, withBody(RecapRequest, async (input, res) => res.json(await res.locals.tutor.recap(input))));

  app.post('/api/ai/check', member, async (_req, res) => res.json(await res.locals.tutor.check()));

  app.post(
    '/api/speak',
    member,
    withBody(SpeakRequest, async ({ text }, res) => {
      if (!speak) throw new HttpError(404, 'No voice model is configured; the browser voice is used instead.');
      res.set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=86400' }).send(await speak(text));
    }),
  );

  // The log covers every key that was used, so it describes the server's own tutor and not the caller's.
  app.get('/api/trace', member, (_req, res) => res.json({ ...about(tutor), totals: totals(), calls: recent() }));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  if (existsSync(dist)) app.use(serveStatic(dist));

  // Every failure ends here: a readable message for the browser, the detail for the log.
  app.use((err, req, res, _next) => {
    const known = err instanceof HttpError;
    // What Express or the body parser refused carries a 4xx status of its own: a body in an encoding
    // they do not read, an address that cannot be decoded. Those are the sender's mistakes, not the server's.
    const refused = !known && Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 0;
    const status = known ? err.status : err.type === 'entity.parse.failed' ? 400 : err.type === 'entity.too.large' ? 413 : refused || 500;
    const message = known
      ? err.message
      : err.type === 'entity.parse.failed'
        ? 'Invalid request: the body is not valid JSON.'
        : status === 413
          ? 'Request body is too large.'
          : status < 500
            ? 'Invalid request.'
            : 'Something went wrong on the server.';
    if (status >= 500) console.error(`[${req.method} ${req.path}] ${err.message}${err.detail ? ` | ${err.detail}` : ''}`);
    if (res.headersSent) return res.end();
    const extra = known && err.extra ? err.extra : {};
    if (extra.retryAfter) res.setHeader('Retry-After', String(extra.retryAfter));
    res.status(status).json({ error: message, ...(known && err.code ? { code: err.code } : {}), ...extra });
  });

  return app;
}

// Start listening only when this file is run directly (tests import createApp instead).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = readConfig();

  // Accounts need a folder that can be written. Without one the app still runs: nobody can sign in, and everything else works.
  let accounts = null;
  if (config.accounts) {
    const folder = path.resolve(config.dataDir);
    try {
      const store = createAccounts({ dir: folder });
      console.log(`Accounts: ${await store.count()} in ${folder}`);
      accounts = store;
    } catch (err) {
      console.error(`Accounts are off: ${folder} cannot be used (${err.message})`);
    }
  } else {
    console.log('Accounts are off (ACCOUNTS=off)');
  }

  const server = createApp(config, { accounts }).listen(config.port, '0.0.0.0', () => {
    console.log(`Parlance is running on http://localhost:${config.port}`);
    console.log(
      config.live
        ? `Tutor: ${config.llm.model} via ${new URL(config.llm.baseUrl).host}`
        : 'Tutor: demo mode until a learner adds a key in the app (no API key in the environment, see .env.example)',
    );
  });
  // Outlive the idle timeout of proxies in front of the server, so pooled connections are not reset.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  // Asked to stop (a deploy, Ctrl-C): take no new requests, let the ones under way finish and the
  // account files being written reach the disk, then leave. After ten seconds it leaves anyway.
  let stopping = false;
  const stop = (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal}: stopping`);
    setTimeout(() => process.exit(0), 10_000).unref();
    server.close(async () => {
      await accounts?.flush().catch(() => {});
      process.exit(0);
    });
    server.closeIdleConnections();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));

  // Log instead of exiting, so one unexpected error or terminal hangup does not take the app down.
  process.on('SIGHUP', () => {});
  process.on('uncaughtException', (err) => console.error('[uncaughtException]', err?.message ?? err));
  process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err?.message ?? err));
}
