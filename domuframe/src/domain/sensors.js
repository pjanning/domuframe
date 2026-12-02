/**
 * Sensor values for the sensor bar. Unknown/unavailable values are shown as
 * "not available"; no value is ever invented.
 * @module domain/sensors
 */
import { isAvailable, numericState, stringAttribute } from './entity-state.js';

/**
 * @typedef {object} SensorReading
 * @property {string} id
 * @property {string} label
 * @property {boolean} available
 * @property {number | null} value numeric value if numeric
 * @property {string | null} text non-numeric state (e.g. "finished")
 * @property {string | null} unit
 * @property {number} decimals
 * @property {string | null} icon
 */

/**
 * @param {import('../config/schema.js').SensorConfig} config
 * @param {import('./entity-state.js').EntityState | null | undefined} state
 * @returns {SensorReading}
 */
export function readSensor(config, state) {
  const base = { id: config.id, label: config.label, decimals: config.decimals, icon: config.icon };
  if (!state || !isAvailable(state)) return { ...base, available: false, value: null, text: null, unit: config.unit };
  const value = numericState(state);
  const unit = config.unit ?? stringAttribute(state, 'unit_of_measurement');
  if (value !== null) return { ...base, available: true, value, text: null, unit };
  return { ...base, available: true, value: null, text: state.state.trim().slice(0, 32), unit: null };
}

/**
 * Locale-aware fixed-decimal formatting without relying on client Intl.
 * @param {number} value
 * @param {number} decimals
 * @param {'de' | 'en'} language
 * @returns {string}
 */
export function formatNumber(value, decimals, language) {
  const fixed = Math.abs(value).toFixed(decimals);
  const [intPart, frac] = fixed.split('.');
  const groupSep = language === 'de' ? '.' : ',';
  const decSep = language === 'de' ? ',' : '.';
  const grouped = intPart.length > 4 ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, groupSep) : intPart;
  const sign = value < 0 && Number(fixed) !== 0 ? '−' : '';
  return `${sign}${grouped}${frac ? decSep + frac : ''}`;
}
