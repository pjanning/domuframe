/**
 * Home Assistant REST adapter (read-only).
 *
 * Only these endpoints are used (PRODUCT.md §5):
 * - GET /api/calendars
 * - GET /api/calendars/{calendar_entity_id}?start=…&end=…
 * - GET /api/states/{entity_id}
 * - GET /api/states (admin entity search only; filtered server-side)
 * - POST /api/services/weather/get_forecasts?return_response with a fixed
 *   body for the configured weather entity (read-only, ADR 0009)
 * - POST /api/services/<domain>/<service> with body {entity_id} for
 *   allowlisted action buttons only (ADR 0012)
 *
 * Security properties:
 * - Base URL and token come from trusted server configuration only; entity
 *   IDs are validated before they become part of a path.
 * - Redirects are never followed (no Bearer token to another host).
 * - Response bodies are size-limited and must be JSON.
 * - Errors map to a closed set of codes; messages never contain the token,
 *   URLs with query strings or response bodies.
 *
 * In the app runtime the base URL is `http://supervisor/core/api` with the
 * `SUPERVISOR_TOKEN`; TLS verification is never disabled.
 *
 * @module adapters/ha-client
 */
import { AdapterError } from './errors.js';
import { FORBIDDEN_DOMAINS, TOGGLE_DOMAINS, triggerService } from '../domain/actions.js';

/**
 * Last line of defence for service calls: only allowlisted domain/service
 * pairs on an entity of the same domain (ACTIONS.md, ADR 0012).
 * @param {string} domain
 * @param {string} service
 * @param {string} entityId
 */
export function assertAllowedCall(domain, service, entityId) {
  const ok = typeof entityId === 'string' && /^[a-z_]{1,32}\.[a-z0-9_]{1,128}$/.test(entityId) && entityId.split('.')[0] === domain
    && !FORBIDDEN_DOMAINS.includes(domain)
    && ((triggerService(domain) !== null && triggerService(domain) === service) || (TOGGLE_DOMAINS.includes(domain) && (service === 'turn_on' || service === 'turn_off')));
  if (!ok) throw new AdapterError('forbidden', 'service call not allowed');
}

export const SUPERVISOR_CORE_API = 'http://supervisor/core/api';
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
export const MAX_STATES_BYTES = 32 * 1024 * 1024;
const ENTITY_RE = /^[a-z_]{1,32}\.[a-z0-9_]{1,128}$/;

/**
 * @param {number} status
 * @returns {import('./errors.js').ADAPTER_ERROR_CODES[number]}
 */
function codeForStatus(status) {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server_error';
  return 'bad_response';
}

/**
 * Reads a response body up to `limit` bytes.
 * @param {Response} res
 * @param {number} limit
 * @returns {Promise<string>}
 */
async function readLimited(res, limit) {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) throw new AdapterError('bad_response', 'response too large');
  if (!res.body) return '';
  const reader = res.body.getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new AdapterError('bad_response', 'response too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * @typedef {object} HaClientOptions
 * @property {string} baseUrl e.g. http://supervisor/core/api (no trailing slash)
 * @property {string} token Bearer token (never logged)
 * @property {typeof fetch} [fetchImpl] injected for tests
 * @property {number} [maxResponseBytes]
 */

/**
 * @param {HaClientOptions} opts
 * @returns {import('./mock-ha.js').HaAdapter & {listStates: (opts?: {signal?: AbortSignal}) => Promise<import('../domain/entity-state.js').EntityState[]>}}
 */
export function createHaClient(opts) {
  const base = opts.baseUrl.replace(/\/+$/, '');
  const parsed = new URL(base);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Home Assistant URL must use http or https');
  if (parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('Home Assistant URL must not contain credentials, query or fragment');
  if (typeof opts.token !== 'string' || opts.token.length < 10) throw new Error('Home Assistant token missing');
  const fetchImpl = opts.fetchImpl ?? fetch;
  const limit = opts.maxResponseBytes ?? MAX_RESPONSE_BYTES;
  const authorization = `Bearer ${opts.token}`;

  /**
   * @param {string} path already validated/encoded path starting with "/"
   * @param {AbortSignal | undefined} signal
   * @param {string} [jsonBody] only for the fixed forecast request
   * @param {number} [maxBytes] response size cap (default `limit`)
   * @returns {Promise<unknown>}
   */
  async function getJson(path, signal, jsonBody, maxBytes = limit) {
    let res;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method: jsonBody === undefined ? 'GET' : 'POST',
        headers: jsonBody === undefined
          ? { Authorization: authorization, Accept: 'application/json' }
          : { Authorization: authorization, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: jsonBody,
        redirect: 'manual',
        signal,
      });
    } catch (err) {
      if (signal?.aborted) throw new AdapterError('aborted');
      throw new AdapterError('network', err instanceof Error && 'cause' in err && err.cause instanceof Error ? err.cause.message.slice(0, 80) : 'network error');
    }
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      throw new AdapterError('bad_response', 'unexpected redirect');
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new AdapterError(codeForStatus(res.status), `HTTP ${res.status}`);
    }
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('json')) {
      await res.body?.cancel();
      throw new AdapterError('bad_response', 'not JSON');
    }
    const text = await readLimited(res, maxBytes);
    try {
      return JSON.parse(text);
    } catch {
      throw new AdapterError('bad_response', 'invalid JSON');
    }
  }

  /**
   * @param {string} entityId
   * @returns {string}
   */
  function entityPath(entityId) {
    if (!ENTITY_RE.test(entityId)) throw new AdapterError('bad_response', 'invalid entity id');
    return encodeURIComponent(entityId);
  }

  /**
   * @param {unknown} value
   * @returns {value is import('../domain/entity-state.js').EntityState}
   */
  const isState = (value) => Boolean(value && typeof value === 'object' && typeof (/** @type {any} */ (value).state) === 'string');

  return {
    kind: 'home-assistant',

    async listCalendars(o = {}) {
      const data = await getJson('/calendars', o.signal);
      if (!Array.isArray(data)) throw new AdapterError('bad_response', 'calendar list is not an array');
      return data
        .filter((c) => c && typeof c.entity_id === 'string' && ENTITY_RE.test(c.entity_id))
        .map((c) => ({ entity_id: c.entity_id, name: typeof c.name === 'string' ? c.name.slice(0, 100) : c.entity_id }));
    },

    async getCalendarEvents(entityId, startIso, endIso, o = {}) {
      if (!entityId.startsWith('calendar.')) throw new AdapterError('bad_response', 'not a calendar entity');
      const query = new URLSearchParams({ start: startIso, end: endIso });
      const data = await getJson(`/calendars/${entityPath(entityId)}?${query}`, o.signal);
      if (!Array.isArray(data)) throw new AdapterError('bad_response', 'event list is not an array');
      return data;
    },

    async getState(entityId, o = {}) {
      const data = await getJson(`/states/${entityPath(entityId)}`, o.signal);
      if (!isState(data)) throw new AdapterError('bad_response', 'invalid state object');
      return data;
    },

    /**
     * The only service call DomuFrame makes: read-only daily forecast.
     * @param {string} entityId weather.* entity from trusted configuration
     * @param {{signal?: AbortSignal}} [o]
     * @returns {Promise<unknown[]>} raw forecast entries
     */
    async getDailyForecast(entityId, o = {}) {
      if (!/^weather.[a-z0-9_]{1,128}$/.test(entityId)) throw new AdapterError('bad_response', 'not a weather entity');
      const body = JSON.stringify({ entity_id: entityId, type: 'daily' });
      const data = /** @type {any} */ (await getJson('/services/weather/get_forecasts?return_response', o.signal, body));
      const forecast = data?.service_response?.[entityId]?.forecast;
      if (!Array.isArray(forecast)) throw new AdapterError('bad_response', 'forecast missing');
      return forecast;
    },

    /**
     * Executes one allowlisted service for one entity. Never retried here;
     * ambiguous outcomes are the caller's to report, not to repeat.
     * @param {string} domain
     * @param {string} service
     * @param {string} entityId
     * @param {{signal?: AbortSignal}} [o]
     */
    async callService(domain, service, entityId, o = {}) {
      assertAllowedCall(domain, service, entityId);
      await getJson(`/services/${domain}/${service}`, o.signal, JSON.stringify({ entity_id: entityId }));
    },

    async listStates(o = {}) {
      // Large installations exceed the default cap; this call is admin-only and cached.
      const data = await getJson('/states', o.signal, undefined, MAX_STATES_BYTES);
      if (!Array.isArray(data)) throw new AdapterError('bad_response', 'state list is not an array');
      return data.filter(isState);
    },
  };
}
