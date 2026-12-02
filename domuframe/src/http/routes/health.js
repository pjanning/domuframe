/**
 * Liveness and readiness. Responses contain no private data or secrets.
 * @module http/routes/health
 */
import { sendJson } from '../respond.js';

/**
 * @typedef {object} HealthState
 * @property {() => 'starting' | 'ready' | 'misconfigured'} phase
 * @property {() => boolean} degraded true when the data source reports errors
 */

/**
 * @param {import('../router.js').Router} router
 * @param {HealthState} health
 */
export function registerHealthRoutes(router, health) {
  router.add('GET', '/healthz', ({ req, res }) => {
    sendJson(req, res, 200, { status: 'ok' }, { cacheControl: 'no-store' });
  });
  router.add('GET', '/readyz', ({ req, res }) => {
    const phase = health.phase();
    if (phase !== 'ready') {
      sendJson(req, res, 503, { status: phase }, { cacheControl: 'no-store' });
      return;
    }
    sendJson(req, res, 200, { status: health.degraded() ? 'degraded' : 'ok' }, { cacheControl: 'no-store' });
  });
}
