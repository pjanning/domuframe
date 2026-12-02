/**
 * Ingress admin listener. Accepts connections only from the Supervisor
 * ingress proxy (172.30.32.2) in the app runtime, loopback in development.
 * Client-supplied headers (X-Ingress-Path, X-Forwarded-For, …) are never
 * used for access decisions.
 * @module http/admin-server
 */
import { createHttpServer, normalizeAddress } from './server.js';
import { createRouter } from './router.js';
import { HttpError } from './errors.js';
import { ADMIN_SECURITY_HEADERS } from './respond.js';
import { createRateLimiter } from './rate-limit.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerPreviewRoutes } from './routes/preview.js';
import { SUPERVISOR_INGRESS_SOURCE } from '../runtime/env.js';

const LOOPBACK = new Set(['127.0.0.1', '::1']);
const LOOPBACK_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

/**
 * @param {'supervisor' | 'loopback' | 'any'} allow
 * @returns {(req: import('node:http').IncomingMessage) => void}
 */
export function createAdminAccessCheck(allow) {
  return (req) => {
    if (allow === 'any') return;
    const source = normalizeAddress(req.socket.remoteAddress);
    const ok = allow === 'supervisor' ? source === SUPERVISOR_INGRESS_SOURCE : LOOPBACK.has(source);
    if (!ok) throw new HttpError(403, 'forbidden');
    // Development: reject DNS-rebinding requests that reach loopback under a
    // foreign host name.
    if (allow === 'loopback' && !LOOPBACK_HOST_RE.test(req.headers.host ?? '')) throw new HttpError(403, 'forbidden');
  };
}

/**
 * @param {object} deps
 * @param {'supervisor' | 'loopback' | 'any'} deps.allow
 * @param {import('../lib/log.js').Logger} deps.logger
 * @param {import('./routes/health.js').HealthState} deps.health
 * @param {import('./routes/admin.js').AdminRouteDeps & import('./routes/preview.js').PreviewDeps} deps.routes
 */
export function createAdminServer(deps) {
  const router = createRouter();
  registerHealthRoutes(router, deps.health);
  registerAdminRoutes(router, deps.routes);
  registerPreviewRoutes(router, deps.routes);
  return createHttpServer({
    name: 'admin',
    router,
    logger: deps.logger,
    securityHeaders: ADMIN_SECURITY_HEADERS,
    accessCheck: createAdminAccessCheck(deps.allow),
    rateLimiter: createRateLimiter({ perMinute: 300, burst: 60 }),
    methods: ['GET', 'HEAD', 'POST', 'PUT'],
  });
}
