/**
 * Executes action buttons (ACTIONS.md, ADR 0012, ADR 0014).
 *
 * Order of checks for every request:
 * 1. action assigned to the display profile (deny by default)
 * 2. executable type and valid request ID
 * 3. transport: with live data, writes need a secure transport (TLS via a
 *    trusted proxy) or an explicit per-display opt-in (`actionsOverHttp`)
 * 4. replay suppression: a seen or in-flight request ID never executes
 *    again (concurrent duplicates wait for the first result)
 * 5. confirmation: one-time server challenge bound to display, action and
 *    device
 * 6. allowlisted service call resolved from configuration only
 * 7. target entity available and fresh
 * 8. cooldown per action
 * Then exactly one service call without retry. Ambiguous failures
 * (timeouts) are reported as "outcome unknown", never repeated.
 *
 * Replay, cooldown and challenge state lives in an ActionState object that
 * survives configuration changes (created once per process).
 *
 * @module services/action-executor
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { errorCode } from '../adapters/errors.js';
import { resolveServiceCall, targetState } from '../domain/actions.js';
import { withTimeout } from './poller.js';

export const CHALLENGE_TTL_MS = 30000;
export const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const REPLAY_TTL_MS = 10 * 60 * 1000;
const MAX_REMEMBERED = 500;

/**
 * @typedef {object} ActionResult
 * @property {number} status HTTP status
 * @property {string} code outcome code (also used in the audit log)
 * @property {number} [retryAfterSeconds]
 */

/**
 * Process-wide action state (not rebuilt when settings are applied).
 */
export function createActionState() {
  return {
    /** @type {Map<string, {challenge: Buffer, expiresAt: number}>} display|action|device → challenge */
    challenges: new Map(),
    /** @type {Map<string, {result: Promise<ActionResult>, at: number}>} display|requestId → (pending) result */
    seen: new Map(),
    /** @type {Map<string, number>} action id → last attempt */
    lastRun: new Map(),
  };
}

/** @typedef {ReturnType<typeof createActionState>} ActionState */

/**
 * @param {object} deps
 * @param {import('../config/schema.js').Settings} deps.settings
 * @param {import('../adapters/mock-ha.js').HaAdapter} deps.adapter
 * @param {import('./cache.js').Cache} deps.cache
 * @param {{now: () => number}} deps.clock
 * @param {import('./audit.js').AuditLog} deps.audit
 * @param {number} deps.timeoutMs
 * @param {() => void} deps.refresh re-poll states after an accepted call
 * @param {ActionState} [deps.state] shared state; a fresh one if omitted (tests)
 */
export function createActionExecutor(deps) {
  const actionById = new Map(deps.settings.actions.map((a) => [a.id, a]));
  const state = deps.state ?? createActionState();
  const { challenges, seen, lastRun } = state;
  const live = deps.settings.homeAssistant.mode !== 'mock';
  const trustedProxies = new Set(deps.settings.server.trustedProxies);

  /**
   * @param {string} displayId
   * @param {string} actionId
   */
  function assigned(displayId, actionId) {
    const profile = Object.hasOwn(deps.settings.displays, displayId) ? deps.settings.displays[displayId] : null;
    if (!profile || !profile.actions.includes(actionId)) return null;
    const action = actionById.get(actionId);
    return action ? { profile, action } : null;
  }

  /**
   * Writes over plain HTTP are refused with live data unless the profile
   * opts in explicitly (ACTIONS.md: legacy HTTP is read-only by default).
   * @param {import('../config/schema.js').DisplayConfig} profile
   * @param {boolean} transportSecure
   */
  const transportAllowed = (profile, transportSecure) => !live || transportSecure || profile.actionsOverHttp;

  function prune() {
    const now = deps.clock.now();
    for (const [key, value] of seen) if (now - value.at > REPLAY_TTL_MS) seen.delete(key);
    while (seen.size > MAX_REMEMBERED) seen.delete(/** @type {string} */ (seen.keys().next().value));
    for (const [key, value] of challenges) if (value.expiresAt <= now) challenges.delete(key);
  }

  return {
    /**
     * Whether a request reached DomuFrame over TLS through a configured
     * reverse proxy (`server.trustedProxies`). Plain HTTP otherwise.
     * @param {string} remoteAddress normalized socket address
     * @param {string | string[] | undefined} forwardedProto
     * @returns {boolean}
     */
    secureTransport(remoteAddress, forwardedProto) {
      return trustedProxies.has(remoteAddress) && forwardedProto === 'https';
    },

    /**
     * Issues a one-time confirmation challenge for one device.
     * @param {{displayId: string, actionId: string, deviceId: string | null, transportSecure: boolean}} req
     * @returns {{ok: true, challenge: string, expiresAt: number} | {ok: false, status: number, code: string}}
     */
    challenge(req) {
      const found = assigned(req.displayId, req.actionId);
      if (!found || found.action.type === 'navigation') return { ok: false, status: 404, code: 'unknown_action' };
      if (!transportAllowed(found.profile, req.transportSecure)) return { ok: false, status: 403, code: 'insecure_transport' };
      prune();
      const challenge = randomBytes(18);
      const expiresAt = deps.clock.now() + CHALLENGE_TTL_MS;
      challenges.set(`${req.displayId}|${req.actionId}|${req.deviceId ?? '-'}`, { challenge, expiresAt });
      return { ok: true, challenge: challenge.toString('base64url'), expiresAt };
    },

    /**
     * @param {{displayId: string, actionId: string, requestId: unknown, desired: unknown, challenge: unknown, deviceId: string | null, transportSecure: boolean}} req
     * @returns {Promise<ActionResult>}
     */
    async execute(req) {
      const desired = typeof req.desired === 'boolean' ? req.desired : null;
      /** @param {ActionResult} result */
      const finish = async (result) => {
        await deps.audit.record({ display: req.displayId, device: req.deviceId, action: req.actionId, outcome: result.code, desired });
        return result;
      };
      const found = assigned(req.displayId, req.actionId);
      if (!found) return finish({ status: 404, code: 'unknown_action' });
      const { profile, action } = found;
      if (action.type === 'navigation') return finish({ status: 400, code: 'not_executable' });
      if (typeof req.requestId !== 'string' || !REQUEST_ID_RE.test(req.requestId)) return finish({ status: 400, code: 'invalid_request_id' });
      if (!transportAllowed(profile, req.transportSecure)) return finish({ status: 403, code: 'insecure_transport' });

      prune();
      const replayKey = `${req.displayId}|${req.requestId}`;
      const previous = seen.get(replayKey);
      if (previous) {
        // Also covers a concurrent duplicate: wait for the first execution.
        const first = await previous.result;
        return finish({ ...first, code: 'duplicate', status: first.status === 202 ? 200 : first.status });
      }
      // Register synchronously (no await before this line) so parallel
      // duplicates find the placeholder.
      /** @type {(r: ActionResult) => void} */
      let settle = () => {};
      const pending = /** @type {Promise<ActionResult>} */ (new Promise((resolve) => { settle = resolve; }));
      seen.set(replayKey, { result: pending, at: deps.clock.now() });
      /** @param {ActionResult} result */
      const remember = (result) => {
        settle(result);
        return finish(result);
      };
      /** @param {ActionResult} result */
      const forget = (result) => {
        // Rejections that allow a corrected retry with the same ID.
        seen.delete(replayKey);
        settle(result);
        return finish(result);
      };

      if (action.confirm) {
        const key = `${req.displayId}|${req.actionId}|${req.deviceId ?? '-'}`;
        const challengeEntry = challenges.get(key);
        const presented = typeof req.challenge === 'string' && req.challenge.length <= 64 ? Buffer.from(req.challenge, 'base64url') : Buffer.alloc(0);
        const valid = challengeEntry && challengeEntry.expiresAt > deps.clock.now() && presented.length === challengeEntry.challenge.length
          && timingSafeEqual(presented, challengeEntry.challenge);
        if (!valid) return forget({ status: 428, code: 'confirmation_required' });
        challenges.delete(key); // single use
      }

      const call = resolveServiceCall(action, desired);
      if (!call.ok) return remember({ status: call.reason === 'desired_required' ? 400 : 403, code: call.reason });

      const target = targetState(deps.cache.states.get(call.entityId), deps.clock.now(), action.maxAgeSeconds);
      if (target !== 'ok') return remember({ status: 409, code: `target_${target}` });

      const now = deps.clock.now();
      const last = lastRun.get(action.id);
      if (last !== undefined && now - last < action.cooldownSeconds * 1000) {
        return forget({ status: 429, code: 'cooldown', retryAfterSeconds: Math.ceil((action.cooldownSeconds * 1000 - (now - last)) / 1000) });
      }
      lastRun.set(action.id, now);

      const callService = deps.adapter.callService;
      if (!callService) return remember({ status: 503, code: 'not_supported' });
      try {
        await withTimeout((signal) => callService(call.domain, call.service, call.entityId, { signal }), deps.timeoutMs);
      } catch (err) {
        const code = errorCode(err);
        // A timeout may have executed in HA: report, never retry.
        return remember(code === 'timeout' ? { status: 504, code: 'outcome_unknown' } : { status: 502, code: `ha_${code}` });
      }
      deps.refresh();
      return remember({ status: 202, code: 'accepted' });
    },
  };
}

/** @typedef {ReturnType<typeof createActionExecutor>} ActionExecutor */
