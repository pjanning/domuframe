/**
 * Declarative, rule-based alert cards (PRODUCT.md §6). No eval, no
 * templates, no code expressions. Rules never fire on missing, unavailable
 * or stale source data.
 *
 * Rule types:
 * - waste_tomorrow, upcoming_event: calendar based, evaluated directly.
 * - entity_equals, numeric_threshold, combined: state based. Their raw
 *   condition is tracked over time (services/alert-tracker.js) so that
 *   `forSeconds` (minimum duration) and `hysteresis` work independently of
 *   when a display asks.
 *
 * @module domain/alerts
 */
import { isFresh, numericState, stringAttribute } from './entity-state.js';
import { addDays, dayKeyAt, formatHhmm, minuteOfDay, parseHhmm, startOfDay } from '../lib/time.js';

/**
 * @typedef {object} AlertCard
 * @property {string} id stable card id
 * @property {string} alertId configured rule id
 * @property {string} type
 * @property {string} title
 * @property {string} text
 * @property {string} icon
 * @property {number} priority
 * @property {number} timestamp epoch ms of the triggering fact
 * @property {number | null} expiresAt
 */

/**
 * @typedef {import('../config/schema.js').AlertConfig} AlertConfig
 * @typedef {import('../config/schema.js').AlertCondition} AlertCondition
 * @typedef {Map<string, import('./entity-state.js').CachedState>} StateMap
 */

/**
 * @typedef {object} AlertContext
 * @property {number} nowMs
 * @property {string} timeZone
 * @property {Map<string, import('./calendar.js').CalendarEvent[]>} eventsByCalendar
 * @property {(calendarId: string) => number | null} calendarFetchedAt
 * @property {StateMap} states
 * @property {(key: string, params?: Record<string, string>) => string} t
 * @property {(alertId: string) => {since: number | null}} tracked condition history
 */

export const STATE_RULES = /** @type {const} */ (['entity_equals', 'numeric_threshold', 'combined']);

/**
 * Evaluates one simple condition. Returns null when the data is missing,
 * unavailable, stale or has an unexpected unit (never a guess).
 * @param {AlertCondition} c
 * @param {StateMap} states
 * @param {number} nowMs
 * @param {number} maxAgeSeconds
 * @param {boolean} latched the condition held at the previous evaluation
 * @param {number} hysteresis
 * @returns {boolean | null}
 */
export function conditionHolds(c, states, nowMs, maxAgeSeconds, latched, hysteresis) {
  const cached = states.get(c.entity);
  if (!cached?.value || cached.error || !isFresh(cached, nowMs, maxAgeSeconds)) return null;
  if (c.value !== null) return cached.value.state === c.value;
  const value = numericState(cached.value);
  if (value === null) return null;
  // Explicit unit check: a sensor reporting kW must not trigger a W threshold.
  if (c.unit !== null && stringAttribute(cached.value, 'unit_of_measurement') !== c.unit) return null;
  const h = latched ? hysteresis : 0;
  const aboveOk = c.above === null || value > c.above - h;
  const belowOk = c.below === null || value < c.below + h;
  return aboveOk && belowOk;
}

/**
 * Conditions of a state rule in a uniform shape.
 * @param {AlertConfig} alert
 * @returns {AlertCondition[]}
 */
export function ruleConditions(alert) {
  if (alert.type === 'combined') return alert.conditions ?? [];
  return [{
    entity: /** @type {string} */ (alert.entity),
    value: alert.type === 'entity_equals' ? alert.value : null,
    above: alert.above,
    below: alert.below,
    unit: alert.unit,
  }];
}

/**
 * Raw condition of a state rule (before minimum duration).
 * @param {AlertConfig} alert
 * @param {StateMap} states
 * @param {number} nowMs
 * @param {boolean} latched previous raw result (hysteresis)
 * @returns {boolean}
 */
export function ruleHolds(alert, states, nowMs, latched) {
  const results = ruleConditions(alert).map((c) => conditionHolds(c, states, nowMs, alert.maxAgeSeconds, latched, alert.hysteresis));
  if (results.length === 0) return false;
  if (alert.type === 'combined' && alert.match === 'any') return results.some((r) => r === true);
  return results.every((r) => r === true);
}

/**
 * Advances the tracked state of a rule: `since` is when the raw condition
 * started to hold continuously, null when it does not hold.
 * @param {{since: number | null}} previous
 * @param {boolean} holds
 * @param {number} nowMs
 * @returns {{since: number | null}}
 */
export function advance(previous, holds, nowMs) {
  if (!holds) return { since: null };
  return { since: previous.since ?? nowMs };
}

/**
 * @param {AlertConfig} alert
 * @param {AlertContext} ctx
 * @returns {AlertCard[]}
 */
function wasteTomorrow(alert, ctx) {
  const showAfter = parseHhmm(alert.showAfter ?? '17:00') ?? 1020;
  if (minuteOfDay(ctx.nowMs, ctx.timeZone) < showAfter || !alert.calendar) return [];
  const fetchedAt = ctx.calendarFetchedAt(alert.calendar);
  if (fetchedAt === null || ctx.nowMs - fetchedAt > alert.maxAgeSeconds * 1000) return [];
  const tomorrow = addDays(dayKeyAt(ctx.nowMs, ctx.timeZone), 1);
  const events = (ctx.eventsByCalendar.get(alert.calendar) ?? [])
    .filter((e) => e.firstDay <= tomorrow && e.lastDay >= tomorrow)
    .sort((a, b) => a.startMs - b.startMs || (a.id < b.id ? -1 : 1));
  if (events.length === 0) return [];
  const names = events.map((e) => e.title || ctx.t('event.untitled')).join(', ');
  return [{
    id: `${alert.id}:${tomorrow}`,
    alertId: alert.id,
    type: alert.type,
    title: alert.title ?? ctx.t('alert.wasteTomorrow'),
    text: alert.text ?? names,
    icon: alert.icon,
    priority: alert.priority,
    timestamp: startOfDay(tomorrow, ctx.timeZone),
    expiresAt: startOfDay(tomorrow, ctx.timeZone),
  }];
}

/**
 * @param {AlertConfig} alert
 * @param {AlertContext} ctx
 * @returns {AlertCard[]}
 */
function upcomingEvent(alert, ctx) {
  const until = ctx.nowMs + alert.withinMinutes * 60000;
  /** @type {AlertCard[]} */
  const cards = [];
  for (const [calendarId, events] of ctx.eventsByCalendar) {
    if (alert.calendars && !alert.calendars.includes(calendarId)) continue;
    const fetchedAt = ctx.calendarFetchedAt(calendarId);
    if (fetchedAt === null || ctx.nowMs - fetchedAt > alert.maxAgeSeconds * 1000) continue;
    for (const e of events) {
      if (e.allDay || e.startMs <= ctx.nowMs || e.startMs > until) continue;
      cards.push({
        id: `${alert.id}:${e.id}`,
        alertId: alert.id,
        type: alert.type,
        title: e.title || ctx.t('event.untitled'),
        text: alert.text ?? ctx.t('alert.startsAt', { time: formatHhmm(e.startMs, ctx.timeZone) }),
        icon: alert.icon,
        priority: alert.priority,
        timestamp: e.startMs,
        expiresAt: e.startMs,
      });
    }
  }
  return cards;
}

/**
 * State rules: shown once the tracked condition has held for `forSeconds`
 * and the source data is still fresh right now.
 * @param {AlertConfig} alert
 * @param {AlertContext} ctx
 * @returns {AlertCard[]}
 */
function stateRule(alert, ctx) {
  const { since } = ctx.tracked(alert.id);
  if (since === null || ctx.nowMs - since < alert.forSeconds * 1000) return [];
  if (!ruleHolds(alert, ctx.states, ctx.nowMs, true)) return [];
  return [{
    id: alert.id,
    alertId: alert.id,
    type: alert.type,
    title: alert.title ?? alert.id,
    text: alert.text ?? '',
    icon: alert.icon,
    priority: alert.priority,
    timestamp: since,
    expiresAt: null,
  }];
}

const RULES = {
  waste_tomorrow: wasteTomorrow,
  upcoming_event: upcomingEvent,
  entity_equals: stateRule,
  numeric_threshold: stateRule,
  combined: stateRule,
};

/**
 * Stable order: priority desc, newer first, then id.
 * @param {AlertCard} a
 * @param {AlertCard} b
 * @returns {number}
 */
export function compareCards(a, b) {
  if (a.priority !== b.priority) return b.priority - a.priority;
  if (a.timestamp !== b.timestamp) return b.timestamp - a.timestamp;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * @param {AlertConfig[]} alerts rules assigned to the profile
 * @param {AlertContext} ctx
 * @returns {AlertCard[]}
 */
export function evaluateAlerts(alerts, ctx) {
  return alerts.flatMap((alert) => RULES[alert.type](alert, ctx)).sort(compareCards);
}
