/**
 * Server-side localization (de/en). Dates are formatted here, never on the
 * legacy client, so old WebViews need no Intl support.
 * @module i18n
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { isoWeekOf, parseDayKey, weekdayIndex } from './lib/time.js';

/**
 * @typedef {object} LocaleData
 * @property {string[]} months
 * @property {string[]} monthsShort
 * @property {string[]} weekdays
 * @property {string[]} weekdaysShort
 * @property {Record<string, string>} strings
 */

/**
 * @typedef {object} I18n
 * @property {'de' | 'en'} language
 * @property {(key: string, params?: Record<string, string | number>) => string} t
 * @property {(dayKey: string) => string} longDate
 * @property {(year: number, month: number) => string} monthTitle
 * @property {(dayKey: string) => string} shortDate
 * @property {(dayKey: string) => string} dayMonth
 * @property {(index: number) => string} weekdayShort
 * @property {(index: number) => string} weekdayLong
 * @property {(fromKey: string, toKey: string) => {title: string, range: string}} weekTitle
 * @property {Record<string, string>} strings
 */

const LOCALES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'locales');

/** @type {Map<string, LocaleData>} */
const cache = new Map();

/**
 * @param {'de' | 'en'} language
 * @returns {LocaleData}
 */
export function loadLocale(language) {
  let data = cache.get(language);
  if (!data) {
    data = /** @type {LocaleData} */ (JSON.parse(readFileSync(path.join(LOCALES_DIR, `${language}.json`), 'utf8')));
    cache.set(language, data);
  }
  return data;
}

/**
 * @param {string} template
 * @param {Record<string, string | number>} [params]
 * @returns {string}
 */
function fill(template, params) {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
}

/**
 * @param {'de' | 'en'} language
 * @returns {I18n}
 */
export function createI18n(language) {
  const data = loadLocale(language);
  const fallback = loadLocale('en');
  /** @type {I18n['t']} */
  const t = (key, params) => fill(data.strings[key] ?? fallback.strings[key] ?? key, params);
  /**
   * @param {string} dayKey
   * @returns {{year: number, month: number, day: number}}
   */
  const parts = (dayKey) => {
    const p = parseDayKey(dayKey);
    if (!p) throw new RangeError(`Invalid day key: ${dayKey}`);
    return p;
  };
  return {
    language,
    t,
    strings: data.strings,
    longDate(dayKey) {
      const p = parts(dayKey);
      return t('date.long', { weekday: data.weekdays[weekdayIndex(dayKey)], day: p.day, month: data.months[p.month - 1], year: p.year });
    },
    monthTitle(year, month) {
      return t('date.month', { month: data.months[month - 1], year });
    },
    shortDate(dayKey) {
      const p = parts(dayKey);
      return t('date.short', { weekday: data.weekdaysShort[weekdayIndex(dayKey)], day: p.day, monthNum: p.month });
    },
    dayMonth(dayKey) {
      const p = parts(dayKey);
      return t('date.dayMonth', { day: p.day, monthShort: data.monthsShort[p.month - 1] });
    },
    weekdayShort(index) {
      return data.weekdaysShort[index];
    },
    weekdayLong(index) {
      return data.weekdays[index];
    },
    weekTitle(fromKey, toKey) {
      const week = isoWeekOf(fromKey).week;
      const year = parts(toKey).year;
      return {
        title: t('week.title', { week }),
        range: t('week.range', { from: this.dayMonth(fromKey), to: this.dayMonth(toKey), year }),
      };
    },
  };
}
