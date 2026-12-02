/**
 * Runtime detection and environment parsing.
 *
 * - `app`: running as a Home Assistant app (Supervisor provides
 *   SUPERVISOR_TOKEN). Paths and ports are fixed by the manifest; every
 *   development override is rejected so a misconfigured container fails
 *   loudly instead of silently weakening security.
 * - `dev`: local development / Docker Compose with mock data. Listeners bind
 *   to localhost unless explicitly overridden.
 *
 * The Supervisor token itself is never copied into the runtime object.
 *
 * @module runtime/env
 */
import path from 'node:path';

export const APP_DATA_DIR = '/data';
/** Per-app config folder mapped by the Supervisor (`map: addon_config`), user-editable via Samba/SSH. */
export const APP_CONFIG_DIR = '/config';
export const APP_DISPLAY_PORT = 8090;
export const APP_INGRESS_PORT = 8099;
export const SUPERVISOR_INGRESS_SOURCE = '172.30.32.2';

const DEV_ONLY = [
  'DOMUFRAME_RUNTIME', 'DOMUFRAME_DATA_DIR', 'DOMUFRAME_SETTINGS', 'DOMUFRAME_BIND_HOST', 'DOMUFRAME_DISPLAY_PORT',
  'DOMUFRAME_ADMIN_PORT', 'DOMUFRAME_ADMIN_ALLOW', 'DOMUFRAME_FAKE_NOW', 'DOMUFRAME_HA_URL', 'DOMUFRAME_HA_TOKEN',
];

/**
 * Home Assistant credentials from the trusted environment. Kept separate
 * from the runtime object so the token is never logged or serialized with it.
 * - app runtime: Supervisor proxy + SUPERVISOR_TOKEN (`homeassistant_api: true`)
 * - dev runtime: DOMUFRAME_HA_URL + DOMUFRAME_HA_TOKEN (standalone development)
 * @param {NodeJS.ProcessEnv} env
 * @param {Runtime} runtime
 * @returns {{kind: 'supervisor' | 'standalone', baseUrl: string, token: string} | null}
 */
export function haCredentials(env, runtime) {
  if (runtime.runtime === 'app') {
    return env.SUPERVISOR_TOKEN ? { kind: 'supervisor', baseUrl: 'http://supervisor/core/api', token: env.SUPERVISOR_TOKEN } : null;
  }
  if (env.DOMUFRAME_HA_URL && env.DOMUFRAME_HA_TOKEN) {
    const url = env.DOMUFRAME_HA_URL.replace(/\/+$/, '');
    return { kind: 'standalone', baseUrl: url.endsWith('/api') ? url : `${url}/api`, token: env.DOMUFRAME_HA_TOKEN };
  }
  return null;
}

/**
 * @typedef {object} Runtime
 * @property {'app' | 'dev'} runtime
 * @property {string} dataDir
 * @property {string} settingsFile
 * @property {boolean} settingsExplicit settings path given via env (never seeded)
 * @property {string} [legacySettingsFile] pre-0.2 location, migrated once (ADR 0008)
 * @property {string} displayHost
 * @property {string} adminHost
 * @property {number | null} displayPort null = from settings
 * @property {number | null} adminPort null = from settings
 * @property {'supervisor' | 'loopback' | 'any'} adminAllow
 * @property {number | null} fakeNow epoch ms the clock starts at (dev only)
 * @property {string} logLevel
 */

/**
 * @param {string | undefined} value
 * @param {string} name
 * @returns {number | null}
 */
function port(value, name) {
  if (value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`${name} must be a TCP port`);
  return n;
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {{cwd: string}} opts
 * @returns {Runtime}
 */
export function resolveRuntime(env, opts) {
  const logLevel = env.DOMUFRAME_LOG_LEVEL || 'info';
  if (!['debug', 'info', 'warn', 'error'].includes(logLevel)) throw new Error('DOMUFRAME_LOG_LEVEL must be debug, info, warn or error');

  if (typeof env.SUPERVISOR_TOKEN === 'string' && env.SUPERVISOR_TOKEN.length > 0) {
    const offending = DEV_ONLY.filter((key) => env[key] !== undefined && env[key] !== '');
    if (offending.length) throw new Error(`development variables are not allowed in the Home Assistant app runtime: ${offending.join(', ')}`);
    return {
      runtime: 'app',
      dataDir: APP_DATA_DIR,
      settingsFile: path.posix.join(APP_CONFIG_DIR, 'settings.yaml'),
      legacySettingsFile: path.posix.join(APP_DATA_DIR, 'settings.yaml'),
      settingsExplicit: false,
      displayHost: '0.0.0.0',
      adminHost: '0.0.0.0',
      displayPort: APP_DISPLAY_PORT,
      adminPort: APP_INGRESS_PORT,
      adminAllow: 'supervisor',
      fakeNow: null,
      logLevel,
    };
  }

  if (env.DOMUFRAME_RUNTIME && env.DOMUFRAME_RUNTIME !== 'dev') {
    throw new Error('DOMUFRAME_RUNTIME=app requires SUPERVISOR_TOKEN (run inside Home Assistant)');
  }
  const adminAllowRaw = env.DOMUFRAME_ADMIN_ALLOW || 'loopback';
  if (adminAllowRaw !== 'loopback' && adminAllowRaw !== 'any') throw new Error('DOMUFRAME_ADMIN_ALLOW must be "loopback" or "any"');
  let fakeNow = null;
  if (env.DOMUFRAME_FAKE_NOW) {
    fakeNow = Date.parse(env.DOMUFRAME_FAKE_NOW);
    if (!Number.isFinite(fakeNow)) throw new Error('DOMUFRAME_FAKE_NOW must be an ISO-8601 timestamp');
  }
  const dataDir = path.resolve(opts.cwd, env.DOMUFRAME_DATA_DIR || '.dev-data');
  return {
    runtime: 'dev',
    dataDir,
    settingsFile: env.DOMUFRAME_SETTINGS ? path.resolve(opts.cwd, env.DOMUFRAME_SETTINGS) : path.join(dataDir, 'settings.yaml'),
    settingsExplicit: Boolean(env.DOMUFRAME_SETTINGS),
    displayHost: env.DOMUFRAME_BIND_HOST || '127.0.0.1',
    // The admin listener stays on loopback unless explicitly opened for Compose.
    adminHost: adminAllowRaw === 'any' ? '0.0.0.0' : '127.0.0.1',
    displayPort: port(env.DOMUFRAME_DISPLAY_PORT, 'DOMUFRAME_DISPLAY_PORT'),
    adminPort: port(env.DOMUFRAME_ADMIN_PORT, 'DOMUFRAME_ADMIN_PORT'),
    adminAllow: adminAllowRaw,
    fakeNow,
    logLevel,
  };
}

/**
 * Clock with an optional fixed starting point that keeps running.
 * @param {number | null} fakeNow
 * @returns {{now: () => number}}
 */
export function createClock(fakeNow) {
  if (fakeNow === null) return { now: () => Date.now() };
  const startedAt = Date.now();
  return { now: () => fakeNow + (Date.now() - startedAt) };
}
