import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createElectionApi, securityHeaders } from './api.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const official = join(root, 'official', 'public');
const portalFiles = new Set(['/index.html', '/portal.css', '/portal.mjs', '/hub.mjs', '/live/index.html']);
const types = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'], ['.png', 'image/png'], ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'], ['.pdf', 'application/pdf'], ['.woff2', 'font/woff2'], ['.wasm', 'application/wasm'],
]);

function clientAddress(req, trustProxy) {
  const immediate = req.socket.remoteAddress ?? '';
  const forwarded = req.headers['x-election-client-ip'];
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(immediate);
  if (trustProxy && loopback && typeof forwarded === 'string' && isIP(forwarded)) return forwarded;
  return immediate;
}

function staticFile(pathname) {
  const pathnameWithIndex = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
  if (portalFiles.has(pathnameWithIndex)) return join(root, pathnameWithIndex);
  if (!/^\/(?:practice|official)\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(pathnameWithIndex)) return null;
  if (pathnameWithIndex.startsWith('/official/')) {
    const filename = pathnameWithIndex.slice('/official/'.length);
    if (filename.includes('/')) return null;
    return join(official, filename);
  }
  return join(root, pathnameWithIndex);
}

async function sendStatic(req, res, pathname) {
  if (['/official', '/practice', '/practice/live', '/live'].includes(pathname)) {
    res.writeHead(308, { Location: `${pathname}/` });
    return res.end();
  }
  const filename = staticFile(pathname);
  const contentType = filename && types.get(extname(filename));
  const file = contentType && await stat(filename).catch(() => null);
  if (!file?.isFile()) return sendError(res, 404, 'not_found');
  res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': file.size, 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(filename);
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

function sendError(response, status, code) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify({ error: code }));
}

export function createElectionServer({ store, mailer, origin, trustProxy = false, log = console }) {
  const api = createElectionApi({ store, mailer, origin, log });
  const headers = securityHeaders(origin.startsWith('https://'));
  return createServer({ headersTimeout: 10_000, requestTimeout: 30_000, keepAliveTimeout: 5000 }, async (req, res) => {
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    try {
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) return sendError(res, 400, 'invalid_request');
      const url = new URL(req.url, origin);
      if (url.origin !== origin) return sendError(res, 400, 'invalid_request');
      const path = url.pathname;
      if (!path.startsWith('/api/') && path !== '/healthz' && path !== '/official-election.mjs') {
        if (!['GET', 'HEAD'].includes(req.method)) return sendError(res, 405, 'method_not_allowed');
        return await sendStatic(req, res, path);
      }
      const hasBody = !['GET', 'HEAD'].includes(req.method);
      const request = new Request(url, {
        method: req.method, headers: req.headers,
        ...(hasBody && { body: Readable.toWeb(req), duplex: 'half' }),
      });
      const result = await api(request, clientAddress(req, trustProxy));
      for (const [name, value] of result.headers) res.setHeader(name, value);
      res.statusCode = result.status;
      return res.end(Buffer.from(await result.arrayBuffer()));
    } catch {
      if (res.destroyed || res.headersSent) return res.destroy();
      log.error('Election server request failed.');
      return sendError(res, 500, 'server_error');
    }
  });
}
