/**
 * Display profile rules: mode resolution, night window, calendar filters.
 * @module domain/profiles
 */
import { inDailyWindow, minuteOfDay, parseHhmm } from '../lib/time.js';

/**
 * @typedef {import('../config/schema.js').DisplayConfig} DisplayConfig
 */

/**
 * Whether the night window is active at `nowMs` (window may cross midnight).
 * @param {DisplayConfig} profile
 * @param {number} nowMs
 * @param {string} timeZone
 * @returns {boolean}
 */
export function isNight(profile, nowMs, timeZone) {
  if (!profile.night) return false;
  const start = parseHhmm(profile.night.start);
  const end = parseHhmm(profile.night.end);
  if (start === null || end === null) return false;
  return inDailyWindow(minuteOfDay(nowMs, timeZone), start, end);
}

/**
 * A requested mode if allowed, otherwise the profile default.
 * @param {DisplayConfig} profile
 * @param {unknown} requested
 * @returns {DisplayConfig['defaultMode']}
 */
export function resolveMode(profile, requested) {
  return typeof requested === 'string' && /** @type {string[]} */ (profile.allowedModes).includes(requested)
    ? /** @type {DisplayConfig['defaultMode']} */ (requested)
    : profile.defaultMode;
}

/**
 * Calendar mode a touch in standby returns to when there is no history.
 * @param {DisplayConfig} profile
 * @returns {'month' | 'week' | null}
 */
export function fallbackCalendarMode(profile) {
  if (profile.defaultMode !== 'standby') return profile.defaultMode;
  const found = profile.allowedModes.find((m) => m !== 'standby');
  return found === 'month' || found === 'week' ? found : null;
}

/**
 * Profile calendars minus the client-side filter (unknown IDs ignored).
 * @param {DisplayConfig} profile
 * @param {string[]} hidden
 * @returns {string[]}
 */
export function visibleCalendars(profile, hidden) {
  return profile.calendars.filter((id) => !hidden.includes(id));
}
