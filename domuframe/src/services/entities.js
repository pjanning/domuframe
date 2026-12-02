/**
 * Entity directory for the admin UI: discovers calendars and searches
 * entities. Results are filtered and reduced server-side (ID, name, domain,
 * unit) and never sent to displays. The HA state list is cached briefly so
 * typing in a search box does not hammer Home Assistant.
 * @module services/entities
 */
import { errorCode } from '../adapters/errors.js';
import { withTimeout } from './poller.js';

export const ENTITY_CACHE_MS = 30000;
export const MAX_RESULTS = 50;
const DOMAIN_RE = /^[a-z_]{1,32}$/;

/**
 * @typedef {{entity_id: string, name: string, domain: string, unit: string | null}} EntityInfo
 */

/**
 * @param {{adapter: import('../adapters/mock-ha.js').HaAdapter, clock: {now: () => number}, timeoutMs: number}} deps
 */
export function createEntityDirectory(deps) {
  /** @type {{at: number, list: EntityInfo[]} | null} */
  let cached = null;
  /** @type {Promise<EntityInfo[]> | null} */
  let inFlight = null;

  /** @returns {Promise<EntityInfo[]>} */
  async function load() {
    if (cached && deps.clock.now() - cached.at < ENTITY_CACHE_MS) return cached.list;
    if (!inFlight) {
      inFlight = (async () => {
        const [states, calendars] = await Promise.all([
          deps.adapter.listStates ? withTimeout((signal) => /** @type {any} */ (deps.adapter).listStates({ signal }), deps.timeoutMs) : [],
          withTimeout((signal) => deps.adapter.listCalendars({ signal }), deps.timeoutMs),
        ]);
        /** @type {Map<string, EntityInfo>} */
        const byId = new Map();
        for (const s of /** @type {any[]} */ (states)) {
          if (typeof s.entity_id !== 'string') continue;
          const attrs = s.attributes ?? {};
          byId.set(s.entity_id, {
            entity_id: s.entity_id,
            name: typeof attrs.friendly_name === 'string' ? attrs.friendly_name.slice(0, 100) : s.entity_id,
            domain: s.entity_id.split('.')[0],
            unit: typeof attrs.unit_of_measurement === 'string' ? attrs.unit_of_measurement.slice(0, 12) : null,
          });
        }
        for (const c of calendars) {
          if (!byId.has(c.entity_id)) byId.set(c.entity_id, { entity_id: c.entity_id, name: c.name, domain: 'calendar', unit: null });
        }
        const list = [...byId.values()].sort((a, b) => (a.entity_id < b.entity_id ? -1 : 1));
        cached = { at: deps.clock.now(), list };
        return list;
      })().finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  }

  return {
    /**
     * @param {{domain?: string, q?: string}} query
     * @returns {Promise<{ok: true, results: EntityInfo[], truncated: boolean} | {ok: false, error: string}>}
     */
    async search(query) {
      if (query.domain !== undefined && !DOMAIN_RE.test(query.domain)) return { ok: false, error: 'invalid_domain' };
      const needle = (query.q ?? '').trim().toLowerCase().slice(0, 64);
      // Words may be separated by spaces, underscores, dots or hyphens.
      const words = needle.split(/[\s_.-]+/).filter(Boolean);
      let list;
      try {
        list = await load();
      } catch (err) {
        return { ok: false, error: errorCode(err) };
      }
      const haystack = (/** @type {EntityInfo} */ e) => `${e.entity_id} ${e.name.toLowerCase()}`.replace(/[_.-]+/g, ' ');
      const rank = (/** @type {EntityInfo} */ e) => (e.entity_id === needle || e.entity_id.endsWith(`.${needle}`) ? 0 : e.entity_id.includes(needle) ? 1 : 2);
      const matches = list
        .filter((e) => (!query.domain || e.domain === query.domain) && words.every((w) => haystack(e).includes(w)))
        .sort((a, b) => rank(a) - rank(b) || (a.entity_id < b.entity_id ? -1 : 1));
      return { ok: true, results: matches.slice(0, MAX_RESULTS), truncated: matches.length > MAX_RESULTS };
    },
  };
}
