/**
 * Builds per-display data models from the shared cache. Profile isolation
 * happens here: a display only ever receives its own calendars, sensors and
 * alerts. Description/location fields never exist in the model.
 *
 * @module services/snapshots
 */
import { buildDayMap, eventsInRange, nextEvent, toEventDto, upcoming } from '../domain/calendar.js';
import { evaluateAlerts } from '../domain/alerts.js';
import { createAlertTracker } from './alert-tracker.js';
import { targetState, toggleState } from '../domain/actions.js';
import { normalizeForecast, normalizeWeather } from '../domain/weather.js';
import { readSensor } from '../domain/sensors.js';
import { fallbackCalendarMode, isNight, visibleCalendars } from '../domain/profiles.js';
import { shortHash, stableStringify } from '../lib/hash.js';
import {
  addDays, addMonths, dayKeyAt, diffMonths, isoWeekOf, isoWeekStart, monthGridRange, monthKey,
  offsetMinutes, parseDayKey, parseMonthKey, parseWeekKey, weekKey,
} from '../lib/time.js';

export const SNAPSHOT_SCHEMA_VERSION = 1;
export const UPCOMING_HORIZON_DAYS = 14;

/**
 * @typedef {import('../config/schema.js').Settings} Settings
 * @typedef {import('../config/schema.js').DisplayConfig} DisplayConfig
 * @typedef {import('../config/schema.js').CalendarConfig} CalendarConfig
 * @typedef {import('../domain/calendar.js').CalendarEvent} CalendarEvent
 * @typedef {'fresh' | 'stale' | 'unavailable'} FreshnessStatus
 */

/**
 * @typedef {object} ActionView
 * @property {string} id
 * @property {'trigger' | 'toggle' | 'navigation'} type
 * @property {string} label
 * @property {string} icon
 * @property {boolean} confirm
 * @property {Array<'month' | 'week'>} modes
 * @property {string | null} target navigation target
 * @property {boolean | null} state toggles: current on/off from HA
 * @property {boolean} available target available and fresh
 */

/**
 * @typedef {object} NavigationRequest
 * @property {string} [month] YYYY-MM
 * @property {string} [week] YYYY-Www
 * @property {string} [day] YYYY-MM-DD
 * @property {string[]} [hidden] calendar IDs hidden by the client filter
 */

/**
 * @typedef {object} DisplayModel
 * @property {DisplayConfig} profile
 * @property {number} now
 * @property {string} today
 * @property {string} timeZone
 * @property {number} tzOffset minutes
 * @property {boolean} night
 * @property {'month' | 'week' | null} calendarFallback
 * @property {{year: number, month: number, key: string, start: string, end: string, weeks: number, prev: string | null, next: string | null, current: string}} month
 * @property {{key: string, start: string, end: string, prev: string | null, next: string | null, current: string}} week
 * @property {string | null} day
 * @property {Array<CalendarConfig & {index: number, hidden: boolean}>} calendars all profile calendars
 * @property {string[]} hidden
 * @property {Map<string, import('../domain/calendar.js').DayItem[]>} dayMap
 * @property {import('../domain/calendar.js').UpcomingGroup[]} upcoming
 * @property {CalendarEvent | null} next
 * @property {import('../domain/weather.js').Weather} weather
 * @property {import('../domain/sensors.js').SensorReading[]} sensors
 * @property {import('../domain/alerts.js').AlertCard[]} alerts
 * @property {{status: FreshnessStatus, partial: boolean, calendars: FreshnessStatus, sensors: FreshnessStatus, weather: FreshnessStatus, since: number | null}} freshness
 * @property {Map<string, string>} colorOf calendar id → color
 * @property {Map<string, number>} indexOf calendar id → profile index
 * @property {Map<string, string>} labelOf calendar id → label
 * @property {ActionView[]} actions buttons assigned to the profile
 */

export class NavigationError extends Error {}

const ORDER = /** @type {Record<FreshnessStatus, number>} */ ({ fresh: 0, stale: 1, unavailable: 2 });

/**
 * @param {FreshnessStatus[]} list
 * @returns {FreshnessStatus}
 */
function worst(list) {
  return list.reduce((acc, s) => (ORDER[s] > ORDER[acc] ? s : acc), /** @type {FreshnessStatus} */ ('fresh'));
}

/**
 * @param {object} deps
 * @param {Settings} deps.settings
 * @param {import('./cache.js').Cache} deps.cache
 * @param {import('./poller.js').Poller} deps.poller
 * @param {{now: () => number}} deps.clock
 * @param {import('../i18n.js').I18n} deps.i18n
 */
export function createSnapshotService({ settings, cache, poller, clock, i18n }) {
  const tz = settings.server.timezone;
  const horizon = settings.homeAssistant.horizonMonths;
  const calendarById = new Map(settings.calendars.map((c) => [c.id, c]));
  const sensorById = new Map(settings.sensors.map((s) => [s.id, s]));
  const alertById = new Map(settings.alerts.map((a) => [a.id, a]));
  const actionById = new Map(settings.actions.map((a) => [a.id, a]));
  const tracker = createAlertTracker({ alerts: settings.alerts, states: cache.states, clock });

  /**
   * @param {number | null} lastSuccessAt
   * @param {string | null} error
   * @param {number} intervalSeconds
   * @param {number} now
   * @returns {FreshnessStatus}
   */
  function freshnessOf(lastSuccessAt, error, intervalSeconds, now) {
    if (lastSuccessAt === null) return 'unavailable';
    if (error || now - lastSuccessAt > intervalSeconds * 3000 + 5000) return 'stale';
    return 'fresh';
  }

  /**
   * Validates and resolves navigation keys within the configured horizon.
   * @param {NavigationRequest} req
   * @param {string} today
   */
  function resolveNavigation(req, today) {
    const current = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
    const minMonth = addMonths(current, -horizon);
    const maxMonth = addMonths(current, horizon);
    /** @param {{year: number, month: number}} m */
    const inHorizon = (m) => diffMonths(minMonth, m) >= 0 && diffMonths(m, maxMonth) >= 0;

    let month = current;
    if (req.month !== undefined) {
      const parsed = parseMonthKey(req.month);
      if (!parsed || !inHorizon(parsed)) throw new NavigationError('month out of range');
      month = parsed;
    }
    const todayWeek = isoWeekOf(today);
    let weekStart = isoWeekStart(todayWeek.year, todayWeek.week);
    if (req.week !== undefined) {
      const parsed = parseWeekKey(req.week);
      if (!parsed) throw new NavigationError('invalid week');
      weekStart = isoWeekStart(parsed.year, parsed.week);
      const m = { year: Number(weekStart.slice(0, 4)), month: Number(weekStart.slice(5, 7)) };
      if (!inHorizon(m)) throw new NavigationError('week out of range');
    }
    let day = null;
    if (req.day !== undefined) {
      const parsed = parseDayKey(req.day);
      if (!parsed || !inHorizon(parsed)) throw new NavigationError('day out of range');
      day = req.day;
    }
    const prevMonth = addMonths(month, -1);
    const nextMonth = addMonths(month, 1);
    const prevWeek = addDays(weekStart, -7);
    const nextWeek = addDays(weekStart, 7);
    const monthOf = (/** @type {string} */ key) => ({ year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)) });
    return {
      month,
      monthNav: {
        prev: inHorizon(prevMonth) ? monthKey(prevMonth) : null,
        next: inHorizon(nextMonth) ? monthKey(nextMonth) : null,
        current: monthKey(current),
      },
      weekStart,
      weekNav: {
        prev: inHorizon(monthOf(prevWeek)) ? weekKey(isoWeekOf(prevWeek)) : null,
        next: inHorizon(monthOf(nextWeek)) ? weekKey(isoWeekOf(nextWeek)) : null,
        current: weekKey(todayWeek),
      },
      day,
    };
  }

  /**
   * @param {string} displayId
   * @param {NavigationRequest} req
   * @returns {Promise<DisplayModel | null>} null if the display does not exist
   */
  async function build(displayId, req = {}) {
    if (!Object.hasOwn(settings.displays, displayId)) return null;
    const profile = settings.displays[displayId];
    const now = clock.now();
    const today = dayKeyAt(now, tz);
    const nav = resolveNavigation(req, today);
    const grid = monthGridRange(nav.month.year, nav.month.month);
    const weekEnd = addDays(nav.weekStart, 7);
    const hidden = (req.hidden ?? []).filter((id) => profile.calendars.includes(id));
    const visible = visibleCalendars(profile, hidden);

    // Fetch on demand when navigating outside the rolling poll window.
    await poller.ensureCalendarRange(grid.start, grid.endExclusive);
    await poller.ensureCalendarRange(nav.weekStart, weekEnd);
    if (nav.day) await poller.ensureCalendarRange(nav.day, addDays(nav.day, 1));

    const keys = [grid.start, nav.weekStart, today, nav.day ?? today];
    const from = keys.reduce((a, b) => (a < b ? a : b));
    const ends = [grid.endExclusive, weekEnd, addDays(today, UPCOMING_HORIZON_DAYS + 1), addDays(nav.day ?? today, 1)];
    const to = ends.reduce((a, b) => (a > b ? a : b));

    /** @type {CalendarEvent[]} */
    const events = [];
    let partial = false;
    /** @type {FreshnessStatus[]} */
    const calendarStates = [];
    let since = null;
    for (const id of visible) {
      const result = cache.calendarEvents(id, from, to);
      events.push(...result.events);
      partial = partial || !result.complete || result.truncated;
      const status = cache.calendarStatus(id);
      const fresh = freshnessOf(status?.lastSuccessAt ?? null, status?.lastError ?? null, settings.homeAssistant.polling.calendarsSeconds, now);
      calendarStates.push(fresh);
      if (fresh !== 'fresh' && status?.lastSuccessAt) since = since === null ? status.lastSuccessAt : Math.min(since, status.lastSuccessAt);
    }

    // Alerts see all calendars they reference, independent of the visual filter.
    /** @type {Map<string, CalendarEvent[]>} */
    const eventsByCalendar = new Map();
    const alertConfigs = profile.alerts.map((id) => /** @type {import('../config/schema.js').AlertConfig} */ (alertById.get(id)));
    for (const id of profile.calendars) {
      eventsByCalendar.set(id, cache.calendarEvents(id, addDays(today, -1), addDays(today, 3)).events);
    }
    const alerts = evaluateAlerts(alertConfigs, {
      nowMs: now,
      timeZone: tz,
      eventsByCalendar,
      calendarFetchedAt: (id) => cache.calendarStatus(id)?.lastSuccessAt ?? null,
      states: cache.states,
      t: i18n.t,
      tracked: (id) => tracker.get(id),
    });

    const sensorStates = profile.sensors.map((id) => {
      const cfg = /** @type {import('../config/schema.js').SensorConfig} */ (sensorById.get(id));
      const cached = cache.states.get(cfg.entity);
      return {
        reading: readSensor(cfg, cached?.value),
        fresh: freshnessOf(cached?.fetchedAt ?? null, cached?.error ?? null, settings.homeAssistant.polling.sensorsSeconds, now),
      };
    });
    const weatherCached = settings.weather ? cache.states.get(settings.weather.entity) : undefined;
    const weatherFresh = settings.weather
      ? freshnessOf(weatherCached?.fetchedAt ?? null, weatherCached?.error ?? null, settings.homeAssistant.polling.weatherSeconds, now)
      : 'fresh';

    const calendars = profile.calendars.map((id, index) => ({
      .../** @type {CalendarConfig} */ (calendarById.get(id)),
      index,
      hidden: hidden.includes(id),
    }));
    const freshness = {
      calendars: worst(calendarStates),
      sensors: worst(sensorStates.map((s) => s.fresh)),
      weather: weatherFresh,
      partial,
      since,
      status: worst([worst(calendarStates), ...sensorStates.map((s) => s.fresh), weatherFresh]),
    };

    return {
      profile,
      now,
      today,
      timeZone: tz,
      tzOffset: offsetMinutes(now, tz),
      night: isNight(profile, now, tz),
      calendarFallback: fallbackCalendarMode(profile),
      month: {
        year: nav.month.year,
        month: nav.month.month,
        key: monthKey(nav.month),
        start: grid.start,
        end: grid.endExclusive,
        weeks: grid.weeks,
        ...nav.monthNav,
      },
      week: { key: weekKey(isoWeekOf(nav.weekStart)), start: nav.weekStart, end: weekEnd, ...nav.weekNav },
      day: nav.day,
      calendars,
      hidden,
      dayMap: buildDayMap(events, from, to, tz),
      upcoming: upcoming(events, now, tz, profile.upcomingLimit, UPCOMING_HORIZON_DAYS),
      next: nextEvent(events, now),
      weather: {
        ...normalizeWeather(weatherCached?.value),
        forecast: settings.weather
          ? normalizeForecast(cache.forecasts.get(settings.weather.entity)?.raw, tz, today, settings.weather.forecastDays)
          : [],
      },
      sensors: sensorStates.map((s) => s.reading),
      alerts,
      freshness,
      colorOf: new Map(calendars.map((c) => [c.id, c.color])),
      indexOf: new Map(calendars.map((c) => [c.id, c.index])),
      labelOf: new Map(calendars.map((c) => [c.id, c.label])),
      actions: profile.actions.map((id) => {
        const a = /** @type {import('../config/schema.js').ActionConfig} */ (actionById.get(id));
        const cached = a.entity ? cache.states.get(a.entity) : undefined;
        return {
          id: a.id,
          type: a.type,
          label: a.label,
          icon: a.icon,
          confirm: a.confirm,
          modes: a.modes,
          target: a.target,
          state: a.type === 'toggle' ? toggleState(cached) : null,
          available: a.type === 'navigation' || targetState(cached, now, a.maxAgeSeconds) === 'ok',
        };
      }),
    };
  }

  /**
   * Public JSON snapshot (API v1). Revision excludes volatile timestamps.
   * @param {DisplayModel} model
   * @returns {{revision: string, body: Record<string, unknown>}}
   */
  function toSnapshot(model) {
    const events = [];
    const seen = new Set();
    for (const items of model.dayMap.values()) {
      for (const item of items) {
        if (seen.has(item.event.id)) continue;
        seen.add(item.event.id);
        events.push(item.event);
      }
    }
    const inRange = eventsInRange(events, model.month.start, model.month.end)
      .sort((a, b) => a.startMs - b.startMs || (a.id < b.id ? -1 : 1))
      .map((e) => toEventDto(e, model.colorOf.get(e.calendarId) ?? '#a2afbf'));
    const stable = {
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      locale: settings.server.locale,
      timezone: tz,
      profile: {
        id: model.profile.id,
        orientation: model.profile.orientation,
        defaultMode: model.profile.defaultMode,
        allowedModes: model.profile.allowedModes,
        idleSeconds: model.profile.idleSeconds,
        theme: model.profile.theme,
        night: model.profile.night ? { ...model.profile.night, active: model.night } : null,
      },
      range: { month: model.month.key, start: model.month.start, end: model.month.end },
      calendars: model.calendars.map((c) => ({ id: c.id, label: c.label, color: c.color, role: c.role, hidden: c.hidden })),
      events: inRange,
      weather: model.weather,
      sensors: model.sensors,
      alerts: model.alerts.slice(0, model.profile.maxAlerts.other).map((a) => ({
        id: a.id, title: a.title, text: a.text, icon: a.icon, priority: a.priority,
        timestamp: new Date(a.timestamp).toISOString(),
        expiresAt: a.expiresAt === null ? null : new Date(a.expiresAt).toISOString(),
      })),
      freshness: {
        status: model.freshness.status,
        calendars: model.freshness.calendars,
        sensors: model.freshness.sensors,
        weather: model.freshness.weather,
        partial: model.freshness.partial,
        staleSince: model.freshness.since === null ? null : new Date(model.freshness.since).toISOString(),
      },
      today: model.today,
      actions: model.actions.map((a) => ({ id: a.id, type: a.type, label: a.label, state: a.state, available: a.available })),
    };
    const revision = shortHash(stableStringify(stable), 20);
    return {
      revision,
      body: { ...stable, revision, generatedAt: new Date(model.now).toISOString(), serverTime: new Date(model.now).toISOString() },
    };
  }

  return { build, toSnapshot, trackAlerts: () => tracker.update() };
}

/** @typedef {ReturnType<typeof createSnapshotService>} SnapshotService */
