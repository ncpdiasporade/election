import { createElectionDeliveries } from './mail.mjs';
import { ElectionError } from './store.mjs';

const MAX_BODY_BYTES = 16 * 1024;
const MAX_ROSTER_BYTES = 1536 * 1024;
const TTL_LOGIN = 60_000;

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function securityHeaders(secure) {
  const headers = {
    'Content-Security-Policy': "default-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; worker-src 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
  if (secure) headers['Strict-Transport-Security'] = 'max-age=31536000';
  return headers;
}

export function nativeConfig(store) {
  const phase = store.summary().status;
  return `export const officialElection = ${JSON.stringify({ status: phase === 'draft' ? 'upcoming' : phase, native: true })};`;
}

async function readJson(request, maxBytes) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'json_required');
  }
  if (Number(request.headers.get('Content-Length')) > maxBytes) throw new HttpError(413, 'request_too_large');
  if (!request.body) throw new HttpError(400, 'invalid_json');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new HttpError(413, 'request_too_large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}

function readCookie(req, name) {
  const values = (req.headers.get('Cookie') ?? '').split(';').map(pair => pair.trim())
    .filter(pair => pair.startsWith(`${name}=`));
  const token = values.length === 1 ? values[0].slice(name.length + 1) : '';
  return /^[\w-]{32,140}$/.test(token) ? token : null;
}

function sessionCookie(name, token, lifetime, secure) {
  const attrs = [`${name}=${token}`, `Path=${secure ? '/' : '/api'}`, 'HttpOnly', 'SameSite=Strict', `Max-Age=${lifetime}`];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

function limiter() {
  const failures = new Map();
  let lastCleanup = 0;
  function current(key, time) {
    const existing = failures.get(key);
    return existing?.expiresAt > time ? existing : { count: 0, expiresAt: time + TTL_LOGIN };
  }
  return {
    check(keys) {
      const time = Date.now();
      if (time - lastCleanup > TTL_LOGIN) {
        for (const [key, record] of failures) if (record.expiresAt <= time) failures.delete(key);
        lastCleanup = time;
      }
      if (keys.some(([key, limit]) => current(key, time).count >= limit)) throw new HttpError(429, 'try_again_later');
    },
    failed(keys) {
      const time = Date.now();
      for (const [key] of keys) {
        const record = current(key, time);
        record.count++;
        if (failures.size < 12_000 || failures.has(key)) failures.set(key, record);
      }
    },
  };
}

const statusByError = {
  invalid_credentials: 401, unauthorized: 401, not_found: 404,
  voting_closed: 409, invitation_closed: 409, election_state: 409, election_missing: 409,
  draft_locked: 409, not_ready: 409, reissue_unavailable: 409, results_unavailable: 409,
  invalid_results: 409, reports_pending: 409,
};

export function createElectionApi({ store, mailer, origin, log = console }) {
  const deliveries = createElectionDeliveries({ store, mailer, origin });
  const secure = origin.startsWith('https://');
  const cookie = secure ? '__Host-election_session' : 'election_local_session';
  const failedAttempts = limiter();
  let deliveryInProgress = false;
  let publicSummary;
  let publicResults;

  function summary() {
    const time = Date.now();
    if (publicSummary?.expiresAt > time) return publicSummary.value;
    const value = store.summary();
    const expiresAt = Math.min(time + 5000, value.status === 'open' ? value.closesAt : Infinity);
    publicSummary = { value, expiresAt };
    return value;
  }

  async function deliver(task) {
    if (deliveryInProgress) throw new HttpError(409, 'delivery_in_progress');
    deliveryInProgress = true;
    try { return await task(); } finally { deliveryInProgress = false; }
  }

  function requireRole(context, ...roles) {
    const session = store.authenticate(context.token);
    if (!session) throw new HttpError(401, 'unauthenticated');
    if (!roles.includes(session.role)) throw new HttpError(403, 'forbidden');
  }

  function writeSession(context, token, expiresAt) {
    const maxAge = Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000));
    context.cookie = sessionCookie(cookie, token, maxAge, secure);
  }

  async function login(context, role) {
    const { email, username, password } = context.data;
    const address = context.address;
    const identifier = String(role === 'voter' ? username ?? '' : email ?? '').trim().toLowerCase().slice(0, 256);
    const keys = [[`ip:${role}:${address}`, role === 'admin' ? 16 : 100], [`account:${role}:${address}:${identifier}`, 12]];
    failedAttempts.check(keys);
    let session;
    try {
      session = await store.login({ role, email, username, password });
    } catch (error) {
      if (error instanceof ElectionError && error.code === 'invalid_credentials') failedAttempts.failed(keys);
      throw error;
    }
    if (context.token) store.logout(context.token);
    writeSession(context, session.token, session.expiresAt);
    return { role: session.role, expiresAt: session.expiresAt };
  }

  const routes = new Map([
    ['GET /api/election', summary],
    ['GET /api/session', context => ({ role: store.authenticate(context.token)?.role ?? null })],
    ['POST /api/auth/admin', context => login(context, 'admin')],
    ['POST /api/auth/observer', context => login(context, 'observer')],
    ['POST /api/auth/voter', context => login(context, 'voter')],
    ['POST /api/auth/logout', context => {
      if (context.token) store.logout(context.token);
      context.cookie = sessionCookie(cookie, '', 0, secure);
      return { role: null };
    }],
    ['GET /api/ballot', context => {
      requireRole(context, 'voter');
      return store.ballot();
    }],
    ['POST /api/ballot', context => {
      requireRole(context, 'voter', 'receipt');
      const result = store.castVote(context.token, context.data.selections);
      writeSession(context, context.token, store.authenticate(context.token).expiresAt);
      publicSummary = undefined;
      return result;
    }],
    ['GET /api/ballot/receipt', context => {
      requireRole(context, 'receipt');
      return store.castVote(context.token);
    }],
    ['POST /api/receipts/verify', context => store.verifyReceipt(context.data.receipt)],
    ['GET /api/results', () => (publicResults ??= store.results('public'))],
    ['GET /api/observer', context => {
      requireRole(context, 'observer');
      return store.observerDashboard();
    }],
    ['GET /api/observer/results', context => {
      requireRole(context, 'observer');
      return store.results('observer');
    }],
  ]);

  const adminRoutes = [
    ['GET', '', () => store.adminDashboard()],
    ['GET', '/results', () => store.results('admin')],
    ['POST', '/election', data => deliver(() => store.createElection(data))],
    ['POST', '/voters', data => store.replaceVoters(data.voters)],
    ['POST', '/candidates', data => store.replaceCandidates(data.candidates)],
    ['POST', '/observers', data => store.setObservers(data.emails)],
    ['POST', '/invitations', data => deliver(() => deliveries.invitations(data.role))],
    ['POST', '/reissue', data => deliver(() => deliveries.reissue(data.voterId))],
    ['POST', '/reset-draft', () => deliver(() => store.resetDraft())],
    ['POST', '/start', () => deliver(() => store.startElection())],
    ['POST', '/close', () => store.closeElection()],
    ['POST', '/certify', () => store.certifyElection()],
    ['POST', '/reports', () => deliver(() => deliveries.reports())],
  ];
  for (const [method, suffix, action] of adminRoutes) {
    routes.set(`${method} /api/admin${suffix}`, async context => {
      requireRole(context, 'admin');
      const result = await action(context.data);
      if (method === 'POST') {
        publicSummary = undefined;
        publicResults = undefined;
      }
      return result;
    });
  }

  return async function handle(request, address = '') {
    const headers = { ...securityHeaders(secure), 'Cache-Control': 'no-store' };
    function json(data, status = 200) { return Response.json(data, { headers, status }); }
    try {
      const url = new URL(request.url);
      if (url.origin !== origin) throw new HttpError(403, 'invalid_origin');
      const path = url.pathname;
      if (path === '/healthz' && request.method === 'GET') {
        store.summary();
        return json({ status: 'ok' });
      }
      if (path === '/official-election.mjs' && ['GET', 'HEAD'].includes(request.method)) {
        return new Response(request.method === 'HEAD' ? null : nativeConfig(store), {
          headers: { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' },
        });
      }
      const action = routes.get(`${request.method} ${path}`);
      if (!action) throw new HttpError(404, 'not_found');
      const context = { token: readCookie(request, cookie), address };
      if (request.method === 'POST') {
        if (request.headers.get('Origin') !== origin) throw new HttpError(403, 'invalid_origin');
        const upload = path === '/api/admin/voters' || path === '/api/admin/candidates';
        if (upload) requireRole(context, 'admin');
        context.data = await readJson(request, upload ? MAX_ROSTER_BYTES : MAX_BODY_BYTES);
      }
      const result = await action(context);
      if (context.cookie) headers['Set-Cookie'] = context.cookie;
      return json(result ?? { ok: true });
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.code }, error.status);
      if (error instanceof ElectionError) return json({ error: error.code }, statusByError[error.code] ?? 400);
      log.error('Election server request failed.');
      return json({ error: 'server_error' }, 500);
    }
  };
}
