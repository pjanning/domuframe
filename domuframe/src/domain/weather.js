/**
 * Weather from a HA weather entity: current condition and temperature, plus
 * an optional daily forecast from `weather.get_forecasts` (ADR 0009). The
 * deprecated `forecast` entity attribute is never read.
 * @module domain/weather
 */
import { isAvailable, stringAttribute } from './entity-state.js';
import { dayKeyAt, parseDateTime } from '../lib/time.js';

export const CONDITIONS = /** @type {const} */ ([
  'clear-night', 'cloudy', 'exceptional', 'fog', 'hail', 'lightning', 'lightning-rainy', 'partlycloudy',
  'pouring', 'rainy', 'snowy', 'snowy-rainy', 'sunny', 'windy', 'windy-variant',
]);

/**
 * @typedef {object} Weather
 * @property {boolean} available
 * @property {string | null} condition one of CONDITIONS or null
 * @property {number | null} temperature
 * @property {string | null} unit
 * @property {ForecastDay[]} forecast
 */

/**
 * @typedef {object} ForecastDay
 * @property {string} day local YYYY-MM-DD
 * @property {string} condition
 * @property {number | null} high
 * @property {number | null} low
 * @property {number | null} precipitation probability in %
 */

/**
 * @param {unknown} v
 * @returns {number | null}
 */
const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Validates and reduces raw `weather.get_forecasts` daily entries.
 * @param {unknown} raw
 * @param {string} timeZone
 * @param {string} fromDay first day to keep (local today)
 * @param {number} maxDays
 * @returns {ForecastDay[]}
 */
export function normalizeForecast(raw, timeZone, fromDay, maxDays) {
  if (!Array.isArray(raw) || maxDays <= 0) return [];
  /** @type {Map<string, ForecastDay>} */
  const byDay = new Map();
  for (const entry of raw.slice(0, 31)) {
    if (!entry || typeof entry !== 'object') continue;
    const e = /** @type {Record<string, unknown>} */ (entry);
    const ms = typeof e.datetime === 'string' ? parseDateTime(e.datetime.length === 10 ? `${e.datetime}T12:00:00` : e.datetime, timeZone) : null;
    if (ms === null) continue;
    const day = dayKeyAt(ms, timeZone);
    if (day < fromDay || byDay.has(day)) continue;
    const condition = typeof e.condition === 'string' && /** @type {readonly string[]} */ (CONDITIONS).includes(e.condition) ? e.condition : 'exceptional';
    const precipitation = finite(e.precipitation_probability);
    byDay.set(day, {
      day,
      condition,
      high: finite(e.temperature),
      low: finite(e.templow),
      precipitation: precipitation === null ? null : Math.max(0, Math.min(100, Math.round(precipitation))),
    });
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(0, maxDays);
}

/**
 * @param {import('./entity-state.js').EntityState | null | undefined} state
 * @returns {Weather}
 */
export function normalizeWeather(state) {
  if (!state || !isAvailable(state)) return { available: false, condition: null, temperature: null, unit: null, forecast: [] };
  const condition = /** @type {readonly string[]} */ (CONDITIONS).includes(state.state) ? state.state : 'exceptional';
  const t = state.attributes?.temperature;
  const temperature = typeof t === 'number' && Number.isFinite(t) ? t : null;
  return { available: true, condition, temperature, unit: stringAttribute(state, 'temperature_unit'), forecast: [] };
}

/**
 * Icon ID for a condition (icons live in views/icons.js).
 * @param {string | null} condition
 * @returns {string}
 */
export function weatherIcon(condition) {
  switch (condition) {
    case 'sunny': return 'sun';
    case 'clear-night': return 'moon';
    case 'partlycloudy': return 'partly';
    case 'cloudy': return 'cloud';
    case 'fog': return 'fog';
    case 'rainy': case 'pouring': return 'rain';
    case 'snowy': case 'snowy-rainy': case 'hail': return 'snow';
    case 'lightning': case 'lightning-rainy': return 'storm';
    case 'windy': case 'windy-variant': return 'wind';
    default: return 'unknown';
  }
}
