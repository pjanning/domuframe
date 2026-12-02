/**
 * Action button rules (ACTIONS.md, ADR 0012). Pure functions only.
 *
 * The display sends nothing but an action ID (plus, for toggles, the
 * desired boolean state). Everything else — domain, service, entity — is
 * resolved here from validated configuration and an explicit allowlist.
 * There is no generic service call and no client-provided service data.
 *
 * @module domain/actions
 */

/**
 * Allowed trigger services, keyed by entity domain. Created without a
 * prototype so inherited keys (constructor, __proto__, …) never match.
 */
export const TRIGGER_SERVICES = Object.freeze(/** @type {Record<string, string>} */ (Object.assign(Object.create(null), {
  script: 'turn_on',
  scene: 'turn_on',
  input_button: 'press',
  automation: 'trigger',
})));

/**
 * The trigger service for a domain, or null. Own keys only.
 * @param {string} domain
 * @returns {string | null}
 */
export function triggerService(domain) {
  return Object.hasOwn(TRIGGER_SERVICES, domain) ? TRIGGER_SERVICES[domain] : null;
}

/** Domains that may be switched with explicit turn_on / turn_off. */
export const TOGGLE_DOMAINS = Object.freeze(['light', 'switch', 'input_boolean']);

/**
 * Never allowed, even if someone extends the lists above by mistake
 * (ACTIONS.md: locks, garage doors, alarms, security systems, purchases).
 */
export const FORBIDDEN_DOMAINS = Object.freeze(['lock', 'cover', 'alarm_control_panel', 'siren', 'valve', 'camera', 'button', 'shell_command', 'rest_command', 'notify']);

/**
 * @typedef {import('../config/schema.js').ActionConfig} ActionConfig
 */

/**
 * @param {string} entityId
 * @returns {string}
 */
export const domainOf = (entityId) => entityId.split('.')[0];

/**
 * Resolves the single allowed Home Assistant service call for an action.
 * @param {ActionConfig} action
 * @param {boolean | null} desired toggles only: target state
 * @returns {{ok: true, domain: string, service: string, entityId: string} | {ok: false, reason: 'not_executable' | 'desired_required' | 'forbidden'}}
 */
export function resolveServiceCall(action, desired) {
  if (action.type === 'navigation' || !action.entity) return { ok: false, reason: 'not_executable' };
  const domain = domainOf(action.entity);
  if (FORBIDDEN_DOMAINS.includes(domain)) return { ok: false, reason: 'forbidden' };
  if (action.type === 'trigger') {
    const service = triggerService(domain);
    return service ? { ok: true, domain, service, entityId: action.entity } : { ok: false, reason: 'forbidden' };
  }
  if (!TOGGLE_DOMAINS.includes(domain)) return { ok: false, reason: 'forbidden' };
  if (typeof desired !== 'boolean') return { ok: false, reason: 'desired_required' };
  return { ok: true, domain, service: desired ? 'turn_on' : 'turn_off', entityId: action.entity };
}

/**
 * Whether the state of the target allows execution: available and fresh.
 * Triggers for scripts/scenes/buttons accept any available state.
 * @param {{value: {state: string} | null, fetchedAt: number | null, error: string | null} | undefined} cached
 * @param {number} nowMs
 * @param {number} maxAgeSeconds
 * @returns {'ok' | 'unavailable' | 'stale'}
 */
export function targetState(cached, nowMs, maxAgeSeconds) {
  if (!cached?.value || cached.fetchedAt === null) return 'unavailable';
  const state = cached.value.state.trim().toLowerCase();
  if (state === 'unavailable' || state === 'unknown' || state === '') return 'unavailable';
  if (cached.error || nowMs - cached.fetchedAt > maxAgeSeconds * 1000) return 'stale';
  return 'ok';
}

/**
 * Current on/off state of a toggle target, or null if not determinable.
 * @param {{value: {state: string} | null} | undefined} cached
 * @returns {boolean | null}
 */
export function toggleState(cached) {
  const state = cached?.value?.state;
  if (state === 'on') return true;
  if (state === 'off') return false;
  return null;
}

/**
 * @param {ActionConfig} action
 * @param {string} mode current display mode
 * @returns {boolean}
 */
export function visibleInMode(action, mode) {
  // Standby hides actions unless explicitly listed (default modes: month, week).
  return action.modes.includes(/** @type {any} */ (mode));
}
