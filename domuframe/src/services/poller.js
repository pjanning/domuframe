/**
 * Server-side polling of Home Assistant, deduplicated across all displays.
 *
 * - One request per calendar entity and window, regardless of display count.
 * - Bounded concurrency (default 4), per-request timeout (default 10 s).
 * - No overlapping cycles per job; exponential backoff up to 5 min with jitter.
 * - On-demand calendar ranges for navigation are deduplicated in flight,
 *   rate limited and kept in a bounded LRU (see cache.js).
 *
 * @module services/poller
 */
import { AdapterError, errorCode } from '../adapters/errors.js';
import { normalizeEvents } from '../domain/calendar.js';
import { addMonths, dayKeyAt, monthKey, startOfDay, toDayKey, toZonedIso } from '../lib/time.js';

export const MAX_BACKOFF_MS = 5 * 60 * 1000;
export const ON_DEMAND_TTL_MS = 10 * 60 * 1000;
export const ON_DEMAND_PER_MINUTE = 30;

/**
 * @param {number} max
 * @returns {<T>(fn: () => Promise<T>) => Promise<T>}
 */
export function createLimiter(max) {
  let active = 0;
  /** @type {Array<() => void>} */
  const queue = [];
  const next = () => {
    if (active >= max || queue.length === 0) return;
    active += 1;
    /** @type {() => void} */ (queue.shift())();
  };
  return (fn) => new Promise((resolve, reject) => {
    queue.push(() => {
      fn().then(resolve, reject).finally(() => {
        active -= 1;
        next();
      });
    });
    next();
  });
}

/**
 * Runs `fn` with an AbortSignal that fires after `timeoutMs` or when the
 * parent aborts. Rejects with AdapterError('timeout') even if `fn` ignores
 * the signal.
 * @template T
 * @param {(signal: AbortSignal) => Promise<T>} fn
 * @param {number} timeoutMs
 * @param {AbortSignal} [parent]
 * @returns {Promise<T>}
 */
export function withTimeout(fn, timeoutMs, parent) {
  const controller = new AbortController();
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  const onParentAbort = () => controller.abort();
  parent?.addEventListener('abort', onParentAbort, { once: true });
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new AdapterError('timeout'));
    }, timeoutMs);
  });
  return /** @type {Promise<T>} */ (Promise.race([fn(controller.signal), timeout])).finally(() => {
    clearTimeout(timer);
    parent?.removeEventListener('abort', onParentAbort);
  });
}

/**
 * @typedef {object} JobStatus
 * @property {string} name
 * @property {number} intervalSeconds
 * @property {boolean} running
 * @property {number | null} lastRunAt
 * @property {number | null} lastSuccessAt
 * @property {string | null} lastError
 * @property {number} consecutiveFailures
 * @property {number | null} nextRunAt
 */

/**
 * @param {object} deps
 * @param {import('../config/schema.js').Settings} deps.settings
 * @param {import('../adapters/mock-ha.js').HaAdapter} deps.adapter
 * @param {import('./cache.js').Cache} deps.cache
 * @param {{now: () => number}} deps.clock
 * @param {import('../lib/log.js').Logger} deps.logger
 * @param {() => number} [deps.random]
 * @param {() => void} [deps.onSensors] called after every sensor poll (alert tracking)
 */
export function createPoller({ settings, adapter, cache, clock, logger, random = Math.random, onSensors }) {
  const tz = settings.server.timezone;
  const ha = settings.homeAssistant;
  const timeoutMs = ha.requestTimeoutSeconds * 1000;
  const limit = createLimiter(ha.maxConcurrency);
  const stopController = new AbortController();
  let stopped = false;

  /** @type {Map<string, import('../config/schema.js').CalendarConfig[]>} entity → calendars */
  const calendarGroups = new Map();
  for (const c of settings.calendars) {
    calendarGroups.set(c.entity, [...(calendarGroups.get(c.entity) ?? []), c]);
  }
  const stateEntities = [...new Set([
    ...settings.sensors.map((s) => s.entity),
    ...settings.alerts.filter((a) => a.entity).map((a) => /** @type {string} */ (a.entity)),
    ...settings.alerts.flatMap((a) => (a.conditions ?? []).map((c) => c.entity)),
    ...settings.actions.filter((a) => a.entity).map((a) => /** @type {string} */ (a.entity)),
  ])];

  /** @type {Map<string, Promise<void>>} */
  const inFlight = new Map();
  /** @type {number[]} */
  let onDemandStamps = [];

  /**
   * @param {string} entity
   * @param {string} from
   * @param {string} to
   * @param {'window' | 'onDemand'} kind
   * @returns {Promise<void>}
   */
  async function fetchCalendar(entity, from, to, kind) {
    const group = calendarGroups.get(entity) ?? [];
    try {
      const raw = await limit(() => withTimeout(
        (signal) => adapter.getCalendarEvents(entity, toZonedIso(startOfDay(from, tz), tz), toZonedIso(startOfDay(to, tz), tz), { signal }),
        timeoutMs,
        stopController.signal,
      ));
      const at = clock.now();
      for (const cal of group) {
        const { events, truncated, invalid } = normalizeEvents(raw, cal.id, tz);
        if (invalid > 0) logger.warn('calendar returned unusable events', { calendar: cal.id, count: invalid });
        cache.putCalendarSegment(cal.id, { from, to, events, fetchedAt: at, truncated }, kind);
      }
    } catch (err) {
      const code = errorCode(err);
      for (const cal of group) cache.putCalendarError(cal.id, code, clock.now());
      throw err;
    }
  }

  /**
   * Rolling window: previous, current and next month.
   * @returns {{from: string, to: string}}
   */
  function pollWindow() {
    const today = dayKeyAt(clock.now(), tz);
    const current = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
    const first = addMonths(current, -1);
    const end = addMonths(current, 2);
    return { from: toDayKey(first.year, first.month, 1), to: toDayKey(end.year, end.month, 1) };
  }

  /**
   * @param {string[]} entities
   * @param {(entity: string) => Promise<void>} task
   * @returns {Promise<void>}
   */
  async function all(entities, task) {
    const results = await Promise.allSettled(entities.map(task));
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw /** @type {PromiseRejectedResult} */ (failed).reason;
  }

  /** @type {Record<string, () => Promise<void>>} */
  const tasks = {
    calendars: async () => {
      const { from, to } = pollWindow();
      await all([...calendarGroups.keys()], (entity) => fetchCalendar(entity, from, to, 'window'));
    },
    sensors: async () => {
      await all(stateEntities, async (entity) => {
        try {
          const value = await limit(() => withTimeout((signal) => adapter.getState(entity, { signal }), timeoutMs, stopController.signal));
          cache.putState(entity, value, clock.now());
        } catch (err) {
          cache.putStateError(entity, errorCode(err));
          throw err;
        }
      });
    },
    weather: async () => {
      const entity = settings.weather?.entity;
      if (!entity) return;
      try {
        const value = await limit(() => withTimeout((signal) => adapter.getState(entity, { signal }), timeoutMs, stopController.signal));
        cache.putState(entity, value, clock.now());
      } catch (err) {
        cache.putStateError(entity, errorCode(err));
        throw err;
      }
      // Forecast failures never invalidate the current weather (ADR 0009).
      if ((settings.weather?.forecastDays ?? 0) > 0 && adapter.getDailyForecast) {
        const getForecast = adapter.getDailyForecast;
        try {
          const raw = await limit(() => withTimeout((signal) => getForecast(entity, { signal }), timeoutMs, stopController.signal));
          cache.putForecast(entity, raw, clock.now());
        } catch (err) {
          cache.putForecastError(entity, errorCode(err));
          logger.warn('weather forecast failed', { error: errorCode(err) });
        }
      }
    },
  };

  const intervals = {
    calendars: ha.polling.calendarsSeconds,
    sensors: ha.polling.sensorsSeconds,
    weather: ha.polling.weatherSeconds,
  };

  /**
   * @typedef {JobStatus & {timer: NodeJS.Timeout | null}} Job
   */
  /** @type {Job[]} */
  const jobs = Object.keys(tasks).map((name) => ({
    name,
    intervalSeconds: intervals[/** @type {keyof typeof intervals} */ (name)],
    running: false,
    lastRunAt: null,
    lastSuccessAt: null,
    lastError: null,
    consecutiveFailures: 0,
    nextRunAt: null,
    timer: null,
  }));

  /**
   * @param {Job} job
   * @returns {number}
   */
  function nextDelay(job) {
    const base = job.intervalSeconds * 1000;
    const delay = job.consecutiveFailures > 0 ? Math.min(base * 2 ** job.consecutiveFailures, MAX_BACKOFF_MS) : base;
    return Math.round(delay * (0.9 + 0.2 * random()));
  }

  /**
   * Runs a job once unless it is already running (no overlap).
   * @param {Job} job
   * @returns {Promise<void>}
   */
  async function runJob(job) {
    if (job.running || stopped) return;
    job.running = true;
    job.lastRunAt = clock.now();
    try {
      try {
        await tasks[job.name]();
      } finally {
        if (job.name === 'sensors') onSensors?.();
      }
      job.lastSuccessAt = clock.now();
      if (job.consecutiveFailures > 0) logger.info('poll recovered', { job: job.name });
      job.consecutiveFailures = 0;
      job.lastError = null;
    } catch (err) {
      job.consecutiveFailures += 1;
      job.lastError = errorCode(err);
      logger.warn('poll failed', { job: job.name, error: job.lastError, failures: job.consecutiveFailures });
    } finally {
      job.running = false;
    }
  }

  /**
   * @param {Job} job
   */
  function schedule(job) {
    if (stopped) return;
    const delay = nextDelay(job);
    job.nextRunAt = clock.now() + delay;
    job.timer = setTimeout(async () => {
      await runJob(job);
      schedule(job);
    }, delay);
    job.timer.unref?.();
  }

  return {
    /**
     * Runs every job once, then schedules periodic runs.
     * @returns {Promise<void>} resolves after the first cycle (success or not)
     */
    async start() {
      await Promise.all(jobs.map((job) => runJob(job)));
      for (const job of jobs) schedule(job);
    },

    /** Stops timers and aborts in-flight requests. */
    stop() {
      stopped = true;
      stopController.abort();
      for (const job of jobs) if (job.timer) clearTimeout(job.timer);
    },

    /**
     * @param {string} name
     * @returns {Promise<void>}
     */
    async runNow(name) {
      const job = jobs.find((j) => j.name === name);
      if (job) await runJob(job);
    },

    /**
     * Ensures calendar data for [from, to) is cached, fetching on demand.
     * Never throws; missing data is reported as incomplete by the cache.
     * @param {string} from
     * @param {string} to
     * @returns {Promise<void>}
     */
    async ensureCalendarRange(from, to) {
      const minFetchedAt = clock.now() - ON_DEMAND_TTL_MS;
      const pending = [];
      for (const [entity, group] of calendarGroups) {
        if (group.every((cal) => cache.covers(cal.id, from, to, minFetchedAt))) continue;
        const key = `${entity}|${from}|${to}`;
        let promise = inFlight.get(key);
        if (!promise) {
          const now = clock.now();
          onDemandStamps = onDemandStamps.filter((t) => now - t < 60000);
          if (onDemandStamps.length >= ON_DEMAND_PER_MINUTE) {
            logger.warn('on-demand calendar fetch rate limited');
            continue;
          }
          onDemandStamps.push(now);
          promise = fetchCalendar(entity, from, to, 'onDemand')
            .catch((err) => logger.warn('on-demand calendar fetch failed', { error: errorCode(err) }))
            .finally(() => inFlight.delete(key));
          inFlight.set(key, promise);
        }
        pending.push(promise);
      }
      await Promise.all(pending);
    },

    /**
     * @returns {JobStatus[]}
     */
    status() {
      return jobs.map(({ timer, ...rest }) => ({ ...rest }));
    },

    /** Months covered by the rolling window, for diagnostics. */
    windowMonths() {
      const { from } = pollWindow();
      const first = { year: Number(from.slice(0, 4)), month: Number(from.slice(5, 7)) };
      return [0, 1, 2].map((i) => monthKey(addMonths(first, i)));
    },
  };
}

/** @typedef {ReturnType<typeof createPoller>} Poller */
