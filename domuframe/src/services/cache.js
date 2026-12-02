/**
 * In-memory cache of normalized Home Assistant data. Holds no credentials.
 * On HA failure the last good data is kept and reported as stale.
 *
 * Calendar data is stored per configured calendar as segments: one rolling
 * poll window plus a bounded LRU of on-demand segments for navigation.
 *
 * @module services/cache
 */

/**
 * @typedef {import('../domain/calendar.js').CalendarEvent} CalendarEvent
 * @typedef {import('../domain/entity-state.js').CachedState} CachedState
 */

/**
 * @typedef {object} Segment
 * @property {string} from inclusive day key
 * @property {string} to exclusive day key
 * @property {CalendarEvent[]} events
 * @property {number} fetchedAt
 * @property {boolean} truncated
 */

/**
 * @typedef {object} CalendarEntry
 * @property {Segment | null} window
 * @property {Segment[]} onDemand most recently used last
 * @property {number | null} lastSuccessAt
 * @property {string | null} lastError
 * @property {number | null} lastErrorAt
 */

export const MAX_ON_DEMAND_SEGMENTS = 12;

/**
 * @param {Segment} a
 * @param {Segment} b
 * @returns {boolean}
 */
function sameEvents(a, b) {
  if (a.events.length !== b.events.length || a.from !== b.from || a.to !== b.to) return false;
  for (let i = 0; i < a.events.length; i += 1) {
    const x = a.events[i];
    const y = b.events[i];
    if (x.id !== y.id || x.title !== y.title || x.startMs !== y.startMs || x.endMs !== y.endMs || x.allDay !== y.allDay) return false;
  }
  return true;
}

export function createCache() {
  /** @type {Map<string, CalendarEntry>} */
  const calendars = new Map();
  /** @type {Map<string, CachedState>} */
  const states = new Map();
  /** @type {Map<string, {raw: unknown[] | null, fetchedAt: number | null, error: string | null}>} */
  const forecasts = new Map();
  let version = 0;

  /**
   * @param {string} calendarId
   * @returns {CalendarEntry}
   */
  function entry(calendarId) {
    let e = calendars.get(calendarId);
    if (!e) {
      e = { window: null, onDemand: [], lastSuccessAt: null, lastError: null, lastErrorAt: null };
      calendars.set(calendarId, e);
    }
    return e;
  }

  return {
    /** Monotonic counter, bumped only when visible data changes. */
    get version() {
      return version;
    },
    states,
    forecasts,

    /**
     * @param {string} calendarId
     * @param {Segment} segment
     * @param {'window' | 'onDemand'} kind
     */
    putCalendarSegment(calendarId, segment, kind) {
      const e = entry(calendarId);
      e.lastSuccessAt = segment.fetchedAt;
      e.lastError = null;
      if (kind === 'window') {
        if (!e.window || !sameEvents(e.window, segment)) version += 1;
        e.window = segment;
        return;
      }
      const index = e.onDemand.findIndex((s) => s.from === segment.from && s.to === segment.to);
      if (index >= 0) {
        if (!sameEvents(e.onDemand[index], segment)) version += 1;
        e.onDemand.splice(index, 1);
      } else {
        version += 1;
      }
      e.onDemand.push(segment);
      while (e.onDemand.length > MAX_ON_DEMAND_SEGMENTS) e.onDemand.shift();
    },

    /**
     * @param {string} calendarId
     * @param {string} code
     * @param {number} at
     */
    putCalendarError(calendarId, code, at) {
      const e = entry(calendarId);
      if (e.lastError !== code) version += 1;
      e.lastError = code;
      e.lastErrorAt = at;
    },

    /**
     * Whether [from, to) is covered by cached segments fetched after `minFetchedAt`.
     * @param {string} calendarId
     * @param {string} from
     * @param {string} to
     * @param {number} minFetchedAt
     * @returns {boolean}
     */
    covers(calendarId, from, to, minFetchedAt) {
      const e = calendars.get(calendarId);
      if (!e) return false;
      const ok = (/** @type {Segment | null} */ s) => Boolean(s && s.from <= from && s.to >= to && s.fetchedAt >= minFetchedAt);
      return ok(e.window) || e.onDemand.some(ok);
    },

    /**
     * Events intersecting [from, to) from all segments, deduplicated by id.
     * @param {string} calendarId
     * @param {string} from
     * @param {string} to
     * @returns {{events: CalendarEvent[], complete: boolean, truncated: boolean}}
     */
    calendarEvents(calendarId, from, to) {
      const e = calendars.get(calendarId);
      if (!e) return { events: [], complete: false, truncated: false };
      const segments = [e.window, ...e.onDemand].filter((s) => s !== null && s.from < to && s.to > from);
      /** @type {Map<string, CalendarEvent>} */
      const byId = new Map();
      let truncated = false;
      for (const s of /** @type {Segment[]} */ (segments)) {
        truncated = truncated || s.truncated;
        for (const ev of s.events) {
          if (ev.lastDay >= from && ev.firstDay < to) byId.set(ev.id, ev);
        }
      }
      // Coverage check: every day in range must be inside some segment.
      let cursor = from;
      const sorted = /** @type {Segment[]} */ (segments).slice().sort((a, b) => (a.from < b.from ? -1 : 1));
      for (const s of sorted) {
        if (s.from <= cursor && s.to > cursor) cursor = s.to;
      }
      return { events: [...byId.values()], complete: cursor >= to, truncated };
    },

    /**
     * @param {string} calendarId
     * @returns {CalendarEntry | undefined}
     */
    calendarStatus(calendarId) {
      return calendars.get(calendarId);
    },

    /**
     * @param {string} entityId
     * @param {import('../domain/entity-state.js').EntityState} value
     * @param {number} at
     */
    putState(entityId, value, at) {
      const prev = states.get(entityId);
      if (!prev?.value || prev.value.state !== value.state || JSON.stringify(prev.value.attributes) !== JSON.stringify(value.attributes) || prev.error) {
        version += 1;
      }
      states.set(entityId, { value, fetchedAt: at, error: null });
    },

    /**
     * Keeps the last good value, records the error.
     * @param {string} entityId
     * @param {string} code
     */
    putStateError(entityId, code) {
      const prev = states.get(entityId);
      if (prev?.error !== code) version += 1;
      states.set(entityId, { value: prev?.value ?? null, fetchedAt: prev?.fetchedAt ?? null, error: code });
    },

    /**
     * @param {string} entityId
     * @param {unknown[]} raw
     * @param {number} at
     */
    putForecast(entityId, raw, at) {
      const prev = forecasts.get(entityId);
      if (!prev || prev.error || JSON.stringify(prev.raw) !== JSON.stringify(raw)) version += 1;
      forecasts.set(entityId, { raw, fetchedAt: at, error: null });
    },

    /**
     * Keeps the last good forecast, records the error.
     * @param {string} entityId
     * @param {string} code
     */
    putForecastError(entityId, code) {
      const prev = forecasts.get(entityId);
      if (prev?.error !== code) version += 1;
      forecasts.set(entityId, { raw: prev?.raw ?? null, fetchedAt: prev?.fetchedAt ?? null, error: code });
    },

    /** Bumps the version, e.g. when time-dependent output must refresh. */
    touch() {
      version += 1;
    },
  };
}

/** @typedef {ReturnType<typeof createCache>} Cache */
