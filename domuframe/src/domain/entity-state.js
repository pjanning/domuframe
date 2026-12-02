/**
 * Shared helpers for Home Assistant entity states.
 * @module domain/entity-state
 */

/**
 * @typedef {object} EntityState raw HA state object (subset)
 * @property {string} state
 * @property {Record<string, unknown>} [attributes]
 * @property {string} [last_changed]
 * @property {string} [last_updated]
 */

/**
 * @typedef {object} CachedState
 * @property {EntityState | null} value
 * @property {number | null} fetchedAt epoch ms of last successful fetch
 * @property {string | null} error last error code, if any
 */

const UNAVAILABLE = new Set(['unknown', 'unavailable', 'none', '']);

/**
 * @param {EntityState | null | undefined} state
 * @returns {boolean}
 */
export function isAvailable(state) {
  return Boolean(state && typeof state.state === 'string' && !UNAVAILABLE.has(state.state.trim().toLowerCase()));
}

/**
 * Parses a numeric state strictly ("12.5" yes, "12 W" or "" no).
 * @param {EntityState | null | undefined} state
 * @returns {number | null}
 */
export function numericState(state) {
  if (!state || !isAvailable(state)) return null;
  const text = state.state.trim();
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/**
 * @param {EntityState | null | undefined} state
 * @param {string} key
 * @returns {string | null}
 */
export function stringAttribute(state, key) {
  const v = state?.attributes?.[key];
  return typeof v === 'string' && v.length <= 32 ? v : null;
}

/**
 * Whether cached data is usable for decisions at `nowMs`.
 * @param {{fetchedAt: number | null} | undefined} cached
 * @param {number} nowMs
 * @param {number} maxAgeSeconds
 * @returns {boolean}
 */
export function isFresh(cached, nowMs, maxAgeSeconds) {
  return Boolean(cached && cached.fetchedAt !== null && nowMs - cached.fetchedAt <= maxAgeSeconds * 1000);
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
export function parseTimestamp(value) {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}
