/**
 * Action endpoints on the display listener (ACTIONS.md, ADR 0012):
 * - POST /api/v1/displays/:id/actions/:actionId/challenge
 * - POST /api/v1/displays/:id/actions/:actionId
 *
 * Requests must carry the display device credential (same access policy as
 * all display data), the custom header `X-DomuFrame-Request: 1` (cross-site
 * pages cannot send it without a CORS preflight, which is never granted), a
 * same-origin `Origin` when the browser sends one, and a small JSON body.
 * @module http/routes/actions
 */
import { HttpError } from '../errors.js';
import { sendJson } from '../respond.js';
import { readJson } from '../body.js';
import { readDeviceCookie } from '../../services/enrolment.js';
import { normalizeAddress } from '../server.js';

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const NO_STORE = 'no-store';

/**
 * @typedef {object} ActionRouteDeps
 * @property {import('../../services/display-auth.js').DisplayAccessPolicy} access current (mutable)
 * @property {import('../../services/action-executor.js').ActionExecutor | null} actions current (mutable)
 * @property {{take: (key: string) => {ok: boolean, retryAfterSeconds: number}}} actionLimiter
 * @property {import('../../services/audit.js').AuditLog} audit
 */

/**
 * @param {import('node:http').IncomingMessage} req
 */
function checkRequestOrigin(req) {
  if (req.headers['x-domuframe-request'] !== '1') throw new HttpError(403, 'missing request header', { code: 'csrf' });
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== 'null') {
    let host = '';
    try {
      host = new URL(origin).host;
    } catch {
      host = '';
    }
    if (host !== req.headers.host) throw new HttpError(403, 'cross-origin request', { code: 'csrf' });
  }
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') throw new HttpError(403, 'cross-site request', { code: 'csrf' });
}

/**
 * @param {import('../router.js').Router} router
 * @param {ActionRouteDeps} deps
 */
export function registerActionRoutes(router, deps) {
  /**
   * Shared gate: IDs, CSRF defences, device access, rate limit.
   * @param {import('../router.js').RequestContext} ctx
   */
  function gate(ctx) {
    const { req, params } = ctx;
    if (!ID_RE.test(params.id) || !ID_RE.test(params.actionId)) throw new HttpError(404, 'not found');
    if (!deps.actions) throw new HttpError(503, 'not configured', { code: 'not_configured' });
    const executor = deps.actions;
    // The cookie is only used to attribute the audit entry; access is decided below.
    const claimedDevice = readDeviceCookie(req.headers.cookie)?.deviceId ?? null;
    try {
      checkRequestOrigin(req);
      const verdict = deps.access.check(req, params.id);
      if (!verdict.ok) throw new HttpError(verdict.status, 'display access denied', { code: verdict.code });
      const limit = deps.actionLimiter.take(`${params.id}|${claimedDevice ?? req.socket.remoteAddress ?? ''}`);
      if (!limit.ok) throw new HttpError(429, 'too many actions', { code: 'rate_limited', headers: { 'Retry-After': String(limit.retryAfterSeconds) } });
    } catch (err) {
      // Every attempt is audited, including rejections before execution (ADR 0012).
      if (err instanceof HttpError) {
        void deps.audit.record({ display: params.id, device: claimedDevice, action: params.actionId, outcome: `rejected_${err.code}`, desired: null });
      }
      throw err;
    }
    const transportSecure = executor.secureTransport(normalizeAddress(req.socket.remoteAddress), req.headers['x-forwarded-proto']);
    return { executor, deviceId: claimedDevice, transportSecure };
  }

  router.add('POST', '/api/v1/displays/:id/actions/:actionId/challenge', async (ctx) => {
    const { executor, deviceId, transportSecure } = gate(ctx);
    await readJson(ctx.req, 512);
    const result = executor.challenge({ displayId: ctx.params.id, actionId: ctx.params.actionId, deviceId, transportSecure });
    if (!result.ok) throw new HttpError(result.status, 'unknown action', { code: result.code });
    sendJson(ctx.req, ctx.res, 200, { challenge: result.challenge, expiresAt: new Date(result.expiresAt).toISOString() }, { cacheControl: NO_STORE });
  });

  router.add('POST', '/api/v1/displays/:id/actions/:actionId', async (ctx) => {
    const { executor, deviceId, transportSecure } = gate(ctx);
    const body = await readJson(ctx.req, 512);
    const result = await executor.execute({
      displayId: ctx.params.id,
      actionId: ctx.params.actionId,
      requestId: body.requestId,
      desired: body.desired,
      challenge: body.challenge,
      deviceId,
      transportSecure,
    });
    const headers = result.retryAfterSeconds ? { 'Retry-After': String(result.retryAfterSeconds) } : undefined;
    // 202 = accepted by Home Assistant; it does not claim physical success.
    sendJson(ctx.req, ctx.res, result.status, { status: result.code }, { cacheControl: NO_STORE, headers });
  });
}
