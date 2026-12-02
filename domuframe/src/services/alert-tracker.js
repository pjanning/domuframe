/**
 * Tracks how long the raw condition of each state-based alert rule has
 * held. Updated after every sensor poll, so minimum durations (`forSeconds`)
 * are measured even when no display is open. Memory only: after a restart
 * durations start again (documented; no stale "since" survives).
 * @module services/alert-tracker
 */
import { STATE_RULES, advance, ruleHolds } from '../domain/alerts.js';

/**
 * @param {{alerts: import('../config/schema.js').AlertConfig[], states: import('../domain/alerts.js').StateMap, clock: {now: () => number}}} deps
 */
export function createAlertTracker(deps) {
  const rules = deps.alerts.filter((a) => /** @type {readonly string[]} */ (STATE_RULES).includes(a.type));
  /** @type {Map<string, {since: number | null}>} */
  const tracked = new Map(rules.map((a) => [a.id, { since: null }]));

  return {
    /** Re-evaluates all state rules against the current cache. */
    update() {
      const now = deps.clock.now();
      for (const rule of rules) {
        const previous = tracked.get(rule.id) ?? { since: null };
        tracked.set(rule.id, advance(previous, ruleHolds(rule, deps.states, now, previous.since !== null), now));
      }
    },

    /**
     * @param {string} alertId
     * @returns {{since: number | null}}
     */
    get(alertId) {
      return tracked.get(alertId) ?? { since: null };
    },
  };
}
