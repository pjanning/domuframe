/**
 * Mock Home Assistant adapter for development, tests and the M1 vertical
 * slice. It returns the same response shapes as the HA REST API
 * (`/api/calendars/{entity}` and `/api/states/{entity}`) so the domain
 * normalization is exercised exactly as with live data.
 *
 * All data is synthetic and derived deterministically from the calendar
 * date, so repeated polls yield identical results (stable revisions) and
 * the fixture always contains full days, empty days, long titles,
 * multi-day events, events crossing midnight and HTML special characters.
 *
 * @module adapters/mock-ha
 */
import { AdapterError } from './errors.js';
import { assertAllowedCall } from './ha-client.js';
import { addDays, dayKeyAt, dayNumber, weekdayIndex } from '../lib/time.js';

/**
 * @typedef {object} HaAdapter
 * @property {string} kind
 * @property {(opts?: {signal?: AbortSignal}) => Promise<Array<{entity_id: string, name: string}>>} listCalendars
 * @property {(entityId: string, startIso: string, endIso: string, opts?: {signal?: AbortSignal}) => Promise<unknown[]>} getCalendarEvents
 * @property {(entityId: string, opts?: {signal?: AbortSignal}) => Promise<import('../domain/entity-state.js').EntityState>} getState
 * @property {(opts?: {signal?: AbortSignal}) => Promise<Array<import('../domain/entity-state.js').EntityState & {entity_id?: string}>>} [listStates]
 * @property {(entityId: string, opts?: {signal?: AbortSignal}) => Promise<unknown[]>} [getDailyForecast]
 * @property {(domain: string, service: string, entityId: string, opts?: {signal?: AbortSignal}) => Promise<void>} [callService]
 */

/**
 * @typedef {object} MockEvent
 * @property {string} title
 * @property {string} [time] HH:MM local start; omitted = all-day
 * @property {number} [minutes] duration for timed events
 * @property {number} [days] duration in days for all-day events
 * @property {string} uid
 */

/** @type {Record<string, (n: number, w: number) => MockEvent[]>} */
const CALENDARS = {
  'calendar.person_a': (n, w) => [
    ...(w === 0 || w === 2 ? [{ title: 'Training', time: '17:30', minutes: 90, uid: 'a-training' }] : []),
    ...(n % 11 === 9 ? [{ title: 'Zahnarzt', time: '09:15', minutes: 45, uid: `a-dent-${n}` }] : []),
    ...(n % 13 === 2 ? [{ title: 'Elternsprechtag in der Grundschule mit ausführlicher Besprechung', time: '16:00', minutes: 90, uid: `a-school-${n}` }] : []),
    ...(n % 17 === 0 ? [{ title: 'Dienstreise', days: 3, uid: `a-trip-${n}` }] : []),
  ],
  'calendar.person_b': (n, w) => [
    ...(w === 1 || w === 3 ? [{ title: 'Musikschule', time: '15:00', minutes: 45, uid: 'b-music' }] : []),
    ...(n % 9 === 4 ? [{ title: 'Spätdienst', time: '22:00', minutes: 480, uid: `b-shift-${n}` }] : []),
    ...(n % 14 === 6 ? [{ title: 'Arzttermin', time: '11:00', minutes: 30, uid: `b-doc-${n}` }] : []),
  ],
  'calendar.familie': (n, w) => [
    ...(w === 5 ? [{ title: 'Wocheneinkauf', time: '10:00', minutes: 60, uid: 'f-shop' }] : []),
    ...(n % 19 === 2 ? [{ title: 'Geburtstag Oma', days: 1, uid: `f-bday-${n}` }] : []),
    ...(n % 31 === 10 ? [{ title: 'Urlaub', days: 5, uid: `f-holiday-${n}` }] : []),
    ...(n % 10 === 7
      ? [
        { title: 'Frühstück & Besuch', time: '08:00', minutes: 90, uid: `f-busy1-${n}` },
        { title: 'Kinderarzt', time: '10:30', minutes: 30, uid: `f-busy2-${n}` },
        { title: 'Fußball <Turnier> "Finale"', time: '13:00', minutes: 180, uid: `f-busy3-${n}` },
        { title: 'Abendessen bei Freunden', time: '18:30', minutes: 150, uid: `f-busy4-${n}` },
      ]
      : []),
  ],
  'calendar.abfall': (n) => [
    ...(n % 14 === 13 ? [{ title: 'Restmüll', days: 1, uid: `w-rest-${n}` }] : []),
    ...(n % 14 === 6 ? [{ title: 'Papier', days: 1, uid: `w-paper-${n}` }] : []),
    ...(n % 28 === 20 ? [{ title: 'Gelbe Tonne', days: 1, uid: `w-yellow-${n}` }] : []),
  ],
};

/**
 * @param {number} n
 * @returns {MockEvent[]}
 */
const genericCalendar = (n) => (n % 5 === 0 ? [{ title: 'Termin', time: '12:00', minutes: 60, uid: `g-${n}` }] : []);

const FIXED_CHANGED = '2026-01-01T00:00:00+00:00';

/** @type {Record<string, import('../domain/entity-state.js').EntityState>} */
const STATES = {
  'weather.home': { state: 'partlycloudy', attributes: { temperature: 6, temperature_unit: '°C' }, last_changed: FIXED_CHANGED },
  'sensor.wohnzimmer_temperatur': { state: '21.4', attributes: { unit_of_measurement: '°C' }, last_changed: FIXED_CHANGED },
  'sensor.pv_leistung': { state: '1.84', attributes: { unit_of_measurement: 'kW' }, last_changed: FIXED_CHANGED },
  'sensor.batterie_soc': { state: '76', attributes: { unit_of_measurement: '%' }, last_changed: FIXED_CHANGED },
  'sensor.netzeinspeisung': { state: '2350', attributes: { unit_of_measurement: 'W' }, last_changed: FIXED_CHANGED },
  'sensor.waschmaschine_status': { state: 'finished', attributes: {}, last_changed: FIXED_CHANGED },
  'sensor.aussen_temperatur': { state: 'unavailable', attributes: {}, last_changed: FIXED_CHANGED },
  'input_boolean.domuframe_test': { state: 'off', attributes: { friendly_name: 'DomuFrame Test' }, last_changed: FIXED_CHANGED },
  'script.gute_nacht': { state: 'off', attributes: { friendly_name: 'Gute Nacht' }, last_changed: FIXED_CHANGED },
  'light.kueche': { state: 'on', attributes: { friendly_name: 'Küche' }, last_changed: FIXED_CHANGED },
};

const NAMES = /** @type {Record<string, string>} */ ({
  'calendar.person_a': 'Person A',
  'calendar.person_b': 'Person B',
  'calendar.familie': 'Familie',
  'calendar.abfall': 'Abfall',
});

/**
 * Formats a local wall time as an ISO string without offset; the domain
 * interprets it in the configured zone. Offset-qualified values are covered
 * by unit tests of the calendar domain.
 * @param {string} day
 * @param {string} hhmm
 * @param {number} plusMinutes
 * @returns {string}
 */
function localIso(day, hhmm, plusMinutes) {
  const [h, m] = hhmm.split(':').map(Number);
  const total = h * 60 + m + plusMinutes;
  const dayOffset = Math.floor(total / 1440);
  const minutes = total % 1440;
  const date = addDays(day, dayOffset);
  return `${date}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`;
}

/**
 * @param {AbortSignal | undefined} signal
 * @param {number} latencyMs
 * @returns {Promise<void>}
 */
function delay(signal, latencyMs) {
  if (signal?.aborted) return Promise.reject(new AdapterError('aborted'));
  if (latencyMs <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, latencyMs);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new AdapterError('aborted'));
    }, { once: true });
  });
}

/**
 * @param {{timeZone: string, latencyMs?: number, now?: () => number}} options
 * @returns {HaAdapter & {calls: {events: number, states: number}}}
 */
export function createMockHa(options) {
  const { timeZone } = options;
  const latencyMs = options.latencyMs ?? 0;
  const now = options.now ?? Date.now;
  const calls = { events: 0, states: 0, services: /** @type {string[]} */ ([]) };
  // Per-instance copy: service calls change state without leaking between tests.
  const states = structuredClone(STATES);
  return {
    kind: 'mock',
    calls,
    async listCalendars(opts = {}) {
      await delay(opts.signal, latencyMs);
      return Object.keys(NAMES).map((entity_id) => ({ entity_id, name: NAMES[entity_id] }));
    },
    async getCalendarEvents(entityId, startIso, endIso, opts = {}) {
      calls.events += 1;
      await delay(opts.signal, latencyMs);
      const startMs = Date.parse(startIso);
      const endMs = Date.parse(endIso);
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) throw new AdapterError('bad_response', 'invalid range');
      const generator = CALENDARS[entityId] ?? genericCalendar;
      const firstDay = addDays(dayKeyAt(startMs, timeZone), -6);
      const lastDay = dayKeyAt(endMs, timeZone);
      /** @type {unknown[]} */
      const out = [];
      for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
        const n = dayNumber(day);
        for (const ev of generator(n, weekdayIndex(day))) {
          const recurring = !ev.uid.includes(String(n));
          const base = {
            summary: ev.title,
            description: 'Synthetic description that must never reach a display',
            location: 'Synthetic location',
            uid: `mock-${ev.uid}`,
            recurrence_id: recurring ? day.replaceAll('-', '') : null,
          };
          let event;
          if (ev.time) {
            const start = localIso(day, ev.time, 0);
            const end = localIso(day, ev.time, ev.minutes ?? 60);
            event = { ...base, start: { dateTime: start }, end: { dateTime: end } };
          } else {
            event = { ...base, start: { date: day }, end: { date: addDays(day, ev.days ?? 1) } };
          }
          out.push(event);
        }
      }
      // Keep only events overlapping the requested range, as HA does.
      return out.filter((e) => {
        const ev = /** @type {{start: {date?: string, dateTime?: string}, end: {date?: string, dateTime?: string}}} */ (e);
        const s = ev.start.date ?? ev.start.dateTime ?? '';
        const en = ev.end.date ?? ev.end.dateTime ?? '';
        return s.slice(0, 10) <= dayKeyAt(endMs - 1, timeZone) && en.slice(0, 10) >= dayKeyAt(startMs, timeZone);
      });
    },
    async getDailyForecast(entityId, opts = {}) {
      await delay(opts.signal, latencyMs);
      if (!states[entityId] || !entityId.startsWith('weather.')) throw new AdapterError('not_found', 'entity not found');
      const conditions = ['partlycloudy', 'rainy', 'cloudy', 'sunny', 'snowy', 'fog', 'sunny'];
      const today = dayKeyAt(now(), timeZone);
      return [0, 1, 2, 3, 4, 5, 6].map((i) => {
        const day = addDays(today, i);
        const n = dayNumber(day);
        return { datetime: `${day}T11:00:00+00:00`, condition: conditions[n % 7], temperature: 4 + (n % 6), templow: -1 + (n % 4), precipitation_probability: (n * 17) % 100 };
      });
    },
    async listStates(opts = {}) {
      await delay(opts.signal, latencyMs);
      return Object.keys(states).map((entityId) => structuredClone({ entity_id: entityId, ...states[entityId] }));
    },
    async callService(domain, service, entityId, opts = {}) {
      await delay(opts.signal, latencyMs);
      assertAllowedCall(domain, service, entityId);
      if (!states[entityId]) throw new AdapterError('not_found', 'entity not found');
      calls.services.push(`${domain}.${service}:${entityId}`);
      if (service === 'turn_on' && domain !== 'script' && domain !== 'scene') states[entityId].state = 'on';
      if (service === 'turn_off') states[entityId].state = 'off';
    },
    async getState(entityId, opts = {}) {
      calls.states += 1;
      await delay(opts.signal, latencyMs);
      const state = states[entityId];
      if (!state) throw new AdapterError('not_found', 'entity not found');
      return structuredClone({ entity_id: entityId, ...state });
    },
  };
}
