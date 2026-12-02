/**
 * Display listener (LAN-facing, optional port mapping by the Supervisor).
 * Serves only display assets, display pages and the scoped display API.
 * @module http/display-server
 */
import { createHttpServer } from './server.js';
import { createRouter } from './router.js';
import { DISPLAY_SECURITY_HEADERS } from './respond.js';
import { createRateLimiter } from './rate-limit.js';
import { registerDisplayRoutes } from './routes/display.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerActionRoutes } from './routes/actions.js';

/**
 * @param {object} deps
 * @param {import('../lib/log.js').Logger} deps.logger
 * @param {import('./routes/health.js').HealthState} deps.health
 * @param {import('./routes/display.js').DisplayRouteDeps & import('./routes/actions.js').ActionRouteDeps} deps.routes
 * @param {{perMinute: number, burst: number}} [deps.rateLimit]
 * @param {() => number} deps.now
 */
export function createDisplayServer(deps) {
  const router = createRouter();
  registerHealthRoutes(router, deps.health);
  registerDisplayRoutes(router, deps.routes);
  registerActionRoutes(router, deps.routes);
  const server = createHttpServer({
    name: 'display',
    router,
    now: deps.now,
    logger: deps.logger,
    securityHeaders: DISPLAY_SECURITY_HEADERS,
    rateLimiter: createRateLimiter(deps.rateLimit ?? { perMinute: 600, burst: 120 }),
    // POST is routed only for /enrol and the action endpoints.
    methods: ['GET', 'HEAD', 'POST'],
  });
  // Bound concurrent connections from the LAN (tablets keep only a few).
  server.maxConnections = 256;
  return server;
}
