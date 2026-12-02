/**
 * Application wiring: builds services and both listeners from a loaded
 * configuration. Pure composition; process lifecycle lives in main.js.
 * Tests create apps through this module with injected adapter and clock.
 *
 * Configuration-dependent services (poller, cache, snapshots, entity
 * directory, access policy, language) live in a context that can be swapped
 * at runtime when a new valid configuration is applied (ADR 0010). The
 * listeners, the enrolment store and the CSRF secret stay for the lifetime
 * of the process.
 *
 * @module app
 */
import { createI18n } from './i18n.js';
import { createMockHa } from './adapters/mock-ha.js';
import { createHaClient } from './adapters/ha-client.js';
import { createCache } from './services/cache.js';
import { createPoller } from './services/poller.js';
import { createSnapshotService } from './services/snapshots.js';
import { createDisplayAccessPolicy } from './services/display-auth.js';
import { buildStatus } from './services/status.js';
import { createEntityDirectory } from './services/entities.js';
import { createEnrolment } from './services/enrolment.js';
import { createConfigEditor } from './services/config-editor.js';
import { createAuditLog } from './services/audit.js';
import { createActionExecutor, createActionState } from './services/action-executor.js';
import { createRateLimiter } from './http/rate-limit.js';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { loadAssets } from './http/assets.js';
import { createDisplayServer } from './http/display-server.js';
import { createAdminServer } from './http/admin-server.js';

/**
 * @typedef {object} AppOptions
 * @property {import('./config/loader.js').LoadResult} config
 * @property {import('./runtime/env.js').Runtime} runtime
 * @property {import('./lib/log.js').Logger} logger
 * @property {{now: () => number}} clock
 * @property {string} version
 * @property {import('./adapters/mock-ha.js').HaAdapter} [adapter] injected for tests
 * @property {{kind: 'supervisor' | 'standalone', baseUrl: string, token: string} | null} [ha] trusted credentials (runtime/env.js)
 * @property {{perMinute: number, burst: number}} [displayRateLimit]
 * @property {{perMinute: number, burst: number}} [actionRateLimit] per display device
 */

/**
 * Checks that the configured data source can run in this runtime:
 * `supervisor` needs the app runtime (SUPERVISOR_TOKEN), `standalone`
 * needs DOMUFRAME_HA_URL/DOMUFRAME_HA_TOKEN in the development runtime.
 * @param {import('./config/loader.js').LoadResult} config
 * @param {AppOptions['ha']} ha
 * @param {boolean} injected an adapter was injected (tests)
 * @returns {import('./config/loader.js').LoadResult}
 */
function gateDataSource(config, ha, injected) {
  if (!config.ok || injected) return config;
  const mode = config.settings.homeAssistant.mode;
  if (mode === 'mock' || ha?.kind === mode) return config;
  const hint = mode === 'supervisor'
    ? 'requires running as Home Assistant app (Supervisor token missing)'
    : 'requires DOMUFRAME_HA_URL and DOMUFRAME_HA_TOKEN in the development runtime';
  return { ok: false, errors: [{ path: 'homeAssistant.mode', message: `"${mode}" ${hint}` }] };
}

/**
 * @typedef {object} AppContext
 * @property {import('./config/loader.js').LoadResult} config
 * @property {import('./i18n.js').I18n} i18n
 * @property {import('./services/poller.js').Poller | null} poller
 * @property {import('./services/snapshots.js').SnapshotService | null} snapshots
 * @property {ReturnType<typeof createEntityDirectory> | null} entities
 * @property {import('./services/display-auth.js').DisplayAccessPolicy} access
 * @property {import('./services/action-executor.js').ActionExecutor | null} actions
 */

/**
 * @param {AppOptions} opts
 */
export function createApp(opts) {
  const { runtime, logger, clock } = opts;
  const startedAt = clock.now();
  const assets = loadAssets();
  const csrfToken = randomBytes(24).toString('base64url');
  /** @type {AppContext} */
  let ctx;
  let started = false;

  // Replay/cooldown/challenge state survives configuration changes.
  const actionState = createActionState();
  const audit = createAuditLog({ file: runtime.dataDir ? path.join(runtime.dataDir, 'audit.log') : null, clock, logger });
  const enrolment = createEnrolment({
    file: runtime.dataDir ? path.join(runtime.dataDir, 'displays.json') : null,
    clock,
    logger,
    displayIds: () => (ctx.config.ok ? Object.keys(ctx.config.settings.displays) : []),
  });

  /**
   * @param {import('./config/loader.js').LoadResult} config already gated
   * @returns {AppContext}
   */
  function buildContext(config) {
    const i18n = createI18n(config.ok ? config.settings.server.language : 'de');
    if (!config.ok) {
      return { config, i18n, poller: null, snapshots: null, entities: null, actions: null, access: createDisplayAccessPolicy({ dataSource: 'none' }) };
    }
    const settings = config.settings;
    const adapter = opts.adapter ?? (settings.homeAssistant.mode === 'mock' || !opts.ha
      ? createMockHa({ timeZone: settings.server.timezone, now: clock.now })
      : createHaClient({ baseUrl: opts.ha.baseUrl, token: opts.ha.token }));
    const cache = createCache();
    /** @type {() => void} */
    let onSensors = () => {};
    const poller = createPoller({ settings, adapter, cache, clock, logger, onSensors: () => onSensors() });
    const snapshots = createSnapshotService({ settings, cache, poller, clock, i18n });
    onSensors = snapshots.trackAlerts;
    return {
      config,
      i18n,
      poller,
      snapshots,
      entities: createEntityDirectory({ adapter, clock, timeoutMs: settings.homeAssistant.requestTimeoutSeconds * 1000 }),
      access: createDisplayAccessPolicy({ dataSource: settings.homeAssistant.mode, enrolment }),
      actions: createActionExecutor({
        settings, adapter, cache, clock, audit, state: actionState,
        timeoutMs: settings.homeAssistant.requestTimeoutSeconds * 1000,
        refresh: () => {
          poller.runNow('sensors').catch(() => {});
        },
      }),
    };
  }

  ctx = buildContext(gateDataSource(opts.config, opts.ha, Boolean(opts.adapter)));
  /** @type {'starting' | 'ready' | 'misconfigured'} */
  let phase = ctx.config.ok ? 'starting' : 'misconfigured';
  /** @type {Promise<void>} */
  let firstCycle = Promise.resolve();

  // Routes hold these objects; swapping the context mutates their fields.
  // The i18n proxy always delegates to the current language.
  const i18n = /** @type {import('./i18n.js').I18n} */ (new Proxy({}, { get: (_t, key) => /** @type {any} */ (ctx.i18n)[key] }));
  const displayPort = runtime.displayPort ?? (ctx.config.ok ? ctx.config.settings.server.displayPort : 8090);
  const adminPort = runtime.adminPort ?? (ctx.config.ok ? ctx.config.settings.server.adminPort : 8099);

  /** @param {AppContext} c */
  function startPolling(c) {
    if (!c.poller) return;
    if (phase === 'misconfigured') phase = 'starting';
    firstCycle = c.poller.start().then(() => {
      phase = 'ready';
    });
  }

  /**
   * Validates (data-source gate) and activates a configuration without
   * restarting the listeners. Never activates an invalid configuration.
   * @param {import('./config/loader.js').LoadResult} result
   * @returns {Promise<{ok: true} | {ok: false, errors: import('./config/schema.js').ConfigError[]}>}
   */
  async function applyConfig(result) {
    const gated = gateDataSource(result, opts.ha, Boolean(opts.adapter));
    if (!gated.ok) return { ok: false, errors: gated.errors };
    const previous = ctx;
    const next = buildContext(gated);
    ctx = next;
    displayRoutes.snapshots = next.snapshots;
    displayRoutes.access = next.access;
    displayRoutes.actions = next.actions;
    adminRoutes.config = next.config;
    adminRoutes.snapshots = next.snapshots;
    adminRoutes.entities = next.entities;
    previous.poller?.stop();
    if (started) {
      startPolling(next);
      await firstCycle;
    }
    const s = gated.settings.server;
    if (s.displayPort !== displayPort || s.adminPort !== adminPort) {
      logger.warn('port changes take effect after a restart (development runtime only)');
    }
    logger.info('configuration applied', { displays: Object.keys(gated.settings.displays).length });
    return { ok: true };
  }

  const editor = createConfigEditor({
    file: runtime.settingsFile,
    validate: (result) => gateDataSource(result, opts.ha, Boolean(opts.adapter)),
    apply: applyConfig,
  });

  const health = {
    phase: () => phase,
    degraded: () => Boolean(ctx.poller?.status().some((j) => j.lastError !== null)),
  };
  const status = () => buildStatus({
    version: opts.version,
    runtime: runtime.runtime,
    settingsFile: runtime.settingsFile,
    config: ctx.config,
    poller: ctx.poller,
    accessMode: ctx.access.mode,
    displayPort,
    startedAt,
    now: clock.now,
  });

  /** @type {import('./http/routes/display.js').DisplayRouteDeps & import('./http/routes/actions.js').ActionRouteDeps} */
  const displayRoutes = {
    assets,
    i18n,
    snapshots: ctx.snapshots,
    access: ctx.access,
    enrolment,
    firstCycle: () => firstCycle,
    pollSeconds: 30,
    enrolLimiter: createRateLimiter({ perMinute: 10, burst: 5 }),
    actions: ctx.actions,
    actionLimiter: createRateLimiter(opts.actionRateLimit ?? { perMinute: 30, burst: 6 }),
    audit,
  };
  /** @type {import('./http/routes/admin.js').AdminRouteDeps & import('./http/routes/preview.js').PreviewDeps} */
  const adminRoutes = {
    assets, i18n, status, config: ctx.config, entities: ctx.entities, enrolment, csrfToken, editor,
    snapshots: ctx.snapshots, firstCycle: () => firstCycle, audit,
  };

  const displayServer = createDisplayServer({ logger, now: clock.now, health, rateLimit: opts.displayRateLimit, routes: displayRoutes });
  const adminServer = createAdminServer({ allow: runtime.adminAllow, logger, health, routes: adminRoutes });

  /**
   * @param {import('node:http').Server} server
   * @param {number} port
   * @param {string} host
   * @returns {Promise<number>} bound port
   */
  const listen = (server, port, host) => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      const address = server.address();
      resolve(typeof address === 'object' && address ? address.port : port);
    });
  });

  return {
    get config() {
      return ctx.config;
    },
    assets,
    displayServer,
    adminServer,
    get poller() {
      return ctx.poller;
    },
    applyConfig,
    editor,

    /**
     * Binds both listeners, then starts polling. Port 0 picks a free port.
     * @param {{displayPort?: number, adminPort?: number}} [override]
     * @returns {Promise<{displayPort: number, adminPort: number}>}
     */
    async start(override = {}) {
      await enrolment.load();
      const ports = {
        displayPort: await listen(displayServer, override.displayPort ?? displayPort, runtime.displayHost),
        adminPort: await listen(adminServer, override.adminPort ?? adminPort, runtime.adminHost),
      };
      started = true;
      startPolling(ctx);
      return ports;
    },

    /** Resolves after the initial poll cycle. */
    ready() {
      return firstCycle;
    },

    async stop() {
      ctx.poller?.stop();
      const close = (/** @type {import('node:http').Server} */ s) => new Promise((resolve) => {
        if (!s.listening) {
          resolve(undefined);
          return;
        }
        s.close(() => resolve(undefined));
        s.closeIdleConnections?.();
      });
      await Promise.all([close(displayServer), close(adminServer)]);
    },
  };
}

/** @typedef {ReturnType<typeof createApp>} App */
