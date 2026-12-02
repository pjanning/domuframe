/**
 * HTTP listener factory shared by the display and admin servers. Only the
 * mechanics are shared (parsing, limits, errors, logging); routers, access
 * checks and security headers are passed in per listener.
 * @module http/server
 */
import http from 'node:http';
import { HttpError, errorResponse } from './errors.js';

const MAX_URL_LENGTH = 2048;

/**
 * Normalizes IPv4-mapped IPv6 addresses (`::ffff:172.30.32.2`).
 * @param {string | undefined} address
 * @returns {string}
 */
export function normalizeAddress(address) {
  if (!address) return '';
  return address.startsWith('::ffff:') ? address.slice(7) : address;
}

/**
 * @typedef {object} ServerOptions
 * @property {string} name listener name for logs
 * @property {import('./router.js').Router} router
 * @property {Readonly<Record<string, string>>} securityHeaders
 * @property {import('../lib/log.js').Logger} logger
 * @property {(req: import('node:http').IncomingMessage) => void} [accessCheck] throws HttpError to reject
 * @property {{take: (key: string) => {ok: boolean, retryAfterSeconds: number}}} [rateLimiter]
 * @property {string[]} [methods] accepted methods; others get 405 before routing
 * @property {() => number} [now] app clock; drives the Date header used for client clock sync
 */

/**
 * @param {ServerOptions} opts
 * @returns {http.Server}
 */
export function createHttpServer(opts) {
  const methods = new Set(opts.methods ?? ['GET', 'HEAD']);
  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    for (const [key, value] of Object.entries(opts.securityHeaders)) res.setHeader(key, value);
    if (opts.now) res.setHeader('Date', new Date(opts.now()).toUTCString());
    try {
      const source = normalizeAddress(req.socket.remoteAddress);
      opts.accessCheck?.(req);
      if (opts.rateLimiter) {
        const verdict = opts.rateLimiter.take(source);
        if (!verdict.ok) throw new HttpError(429, 'too many requests', { headers: { 'Retry-After': String(verdict.retryAfterSeconds) } });
      }
      const rawUrl = req.url ?? '/';
      if (rawUrl.length > MAX_URL_LENGTH) throw new HttpError(414, 'URI too long');
      if (!methods.has(req.method ?? '')) throw new HttpError(405, 'method not allowed', { headers: { Allow: [...methods].join(', ') } });
      // GET/HEAD bodies are ignored; mutating routes read theirs with limits (http/body.js).
      if (req.method === 'GET' || req.method === 'HEAD') req.resume();
      const url = new URL(rawUrl, 'http://localhost');
      const match = opts.router.match(req.method ?? 'GET', url.pathname);
      if (!match) throw new HttpError(404, 'not found');
      if ('allow' in match) throw new HttpError(405, 'method not allowed', { headers: { Allow: match.allow.join(', ') } });
      await match.handler({ req, res, url, params: match.params });
      if (!req.complete) req.resume();
    } catch (err) {
      if (!(err instanceof HttpError)) opts.logger.error('request failed', { listener: opts.name, error: err instanceof Error ? err.message : 'unknown' });
      if (!res.headersSent) {
        const { status, body, headers } = errorResponse(err);
        res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : body);
      } else {
        res.destroy();
      }
    } finally {
      // Path only: query strings may carry enrolment codes in later milestones.
      opts.logger.debug('request', { listener: opts.name, method: req.method, path: (req.url ?? '').split('?')[0].slice(0, 200), status: res.statusCode, ms: Date.now() - started });
    }
  });
  server.headersTimeout = 10000;
  server.requestTimeout = 15000;
  server.keepAliveTimeout = 5000;
  server.maxHeadersCount = 64;
  return server;
}
