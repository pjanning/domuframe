/**
 * Operational status for the admin UI. Contains configuration structure
 * and health metadata only: no calendar content, no tokens.
 * @module services/status
 */

/**
 * @typedef {object} StatusDeps
 * @property {string} version
 * @property {'app' | 'dev'} runtime
 * @property {string} settingsFile
 * @property {import('../config/loader.js').LoadResult} config
 * @property {import('./poller.js').Poller | null} poller
 * @property {string} accessMode
 * @property {number} displayPort
 * @property {number} startedAt
 * @property {() => number} now
 */

/**
 * @param {number | null} ms
 * @returns {string | null}
 */
const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());

/**
 * @param {StatusDeps} deps
 */
export function buildStatus(deps) {
  const settings = deps.config.ok ? deps.config.settings : null;
  return {
    version: deps.version,
    runtime: deps.runtime,
    dataSource: settings?.homeAssistant.mode ?? null,
    displayAccess: deps.accessMode,
    settingsFile: deps.settingsFile,
    displayPort: deps.displayPort,
    displayBaseUrl: settings?.server.displayBaseUrl ?? null,
    config: deps.config.ok
      ? { ok: true, migratedFrom: deps.config.migratedFrom }
      : { ok: false, errors: deps.config.errors.slice(0, 50) },
    displays: settings
      ? Object.values(settings.displays).map((d) => ({
        id: d.id,
        path: `/display/${d.id}`,
        orientation: d.orientation,
        defaultMode: d.defaultMode,
        allowedModes: d.allowedModes,
        calendars: d.calendars.length,
        sensors: d.sensors.length,
        alerts: d.alerts.length,
        night: d.night,
        cast: d.cast.enabled,
      }))
      : [],
    polling: deps.poller
      ? deps.poller.status().map((j) => ({
        name: j.name,
        intervalSeconds: j.intervalSeconds,
        running: j.running,
        lastRunAt: iso(j.lastRunAt),
        lastSuccessAt: iso(j.lastSuccessAt),
        lastError: j.lastError,
        consecutiveFailures: j.consecutiveFailures,
        nextRunAt: iso(j.nextRunAt),
      }))
      : [],
    process: {
      rssBytes: process.memoryUsage().rss,
      uptimeSeconds: Math.round((deps.now() - deps.startedAt) / 1000),
      node: process.version,
    },
  };
}

/** @typedef {ReturnType<typeof buildStatus>} Status */
