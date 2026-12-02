/**
 * Pure calendar/time-zone helpers.
 *
 * Civil dates are represented as "day keys" (`YYYY-MM-DD`) and never as UTC
 * midnight instants, so all-day events cannot drift across time zones.
 * Instants are epoch milliseconds. Zone conversion relies on the ICU data
 * bundled with official Node.js builds (see ADR 0005).
 *
 * @module lib/time
 */

const DAY_MS = 86400000;
const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY_RE = /^(\d{4})-(\d{2})$/;
const WEEK_KEY_RE = /^(\d{4})-W(\d{2})$/;
const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** @type {Map<string, Intl.DateTimeFormat>} */
const formatterCache = new Map();

/**
 * @param {string} timeZone
 * @returns {Intl.DateTimeFormat}
 */
function formatterFor(timeZone) {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/**
 * @param {string} timeZone
 * @returns {boolean}
 */
export function isValidTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || timeZone.length === 0 || timeZone.length > 64) return false;
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/**
 * @typedef {{year:number, month:number, day:number, hour:number, minute:number, second:number}} ZonedParts
 */

/**
 * Wall-clock parts of an instant in a zone.
 * @param {number} epochMs
 * @param {string} timeZone
 * @returns {ZonedParts}
 */
export function zonedParts(epochMs, timeZone) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(epochMs))) {
    if (part.type !== 'literal') out[part.type] = Number(part.value);
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    hour: out.hour === 24 ? 0 : out.hour,
    minute: out.minute,
    second: out.second,
  };
}

/**
 * UTC offset of the zone at the instant, in minutes (Berlin winter = 60).
 * @param {number} epochMs
 * @param {string} timeZone
 * @returns {number}
 */
export function offsetMinutes(epochMs, timeZone) {
  const p = zonedParts(epochMs, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const truncated = Math.floor(epochMs / 1000) * 1000;
  return Math.round((asUtc - truncated) / 60000);
}

/**
 * Converts local wall-clock time to an instant. Non-existent times (spring
 * DST gap) move forward by the gap; ambiguous times (autumn) resolve to the
 * later offset. Both behaviours are covered by unit tests.
 * @param {number} year
 * @param {number} month 1-12
 * @param {number} day
 * @param {number} hour
 * @param {number} minute
 * @param {string} timeZone
 * @returns {number}
 */
export function zonedToEpoch(year, month, day, hour, minute, timeZone) {
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  const firstOffset = offsetMinutes(naive, timeZone);
  let epoch = naive - firstOffset * 60000;
  const secondOffset = offsetMinutes(epoch, timeZone);
  if (secondOffset !== firstOffset) epoch = naive - secondOffset * 60000;
  return epoch;
}

/**
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @returns {string}
 */
export function toDayKey(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Strictly parses a day key; rejects impossible dates such as 2026-02-30.
 * @param {string} key
 * @returns {{year:number, month:number, day:number} | null}
 */
export function parseDayKey(key) {
  if (typeof key !== 'string') return null;
  const m = DAY_KEY_RE.exec(key);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/**
 * @param {string} key
 * @returns {{year:number, month:number} | null}
 */
export function parseMonthKey(key) {
  if (typeof key !== 'string') return null;
  const m = MONTH_KEY_RE.exec(key);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12 || year < 1970 || year > 9999) return null;
  return { year, month };
}

/**
 * @param {string} key ISO week key `YYYY-Www`
 * @returns {{year:number, week:number} | null}
 */
export function parseWeekKey(key) {
  if (typeof key !== 'string') return null;
  const m = WEEK_KEY_RE.exec(key);
  if (!m) return null;
  const year = Number(m[1]);
  const week = Number(m[2]);
  if (year < 1970 || year > 9999 || week < 1 || week > isoWeeksInYear(year)) return null;
  return { year, week };
}

/**
 * @param {string} value `HH:MM`
 * @returns {number | null} minutes since midnight
 */
export function parseHhmm(value) {
  if (typeof value !== 'string') return null;
  const m = HHMM_RE.exec(value);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * @param {number} year
 * @param {number} month
 * @returns {number}
 */
export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * @param {string} key
 * @returns {number} days since 1970-01-01
 */
export function dayNumber(key) {
  const p = parseDayKey(key);
  if (!p) throw new RangeError(`Invalid day key: ${key}`);
  return Date.UTC(p.year, p.month - 1, p.day) / DAY_MS;
}

/**
 * @param {number} n days since 1970-01-01
 * @returns {string}
 */
export function dayKeyFromNumber(n) {
  const d = new Date(n * DAY_MS);
  return toDayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * @param {string} key
 * @param {number} days
 * @returns {string}
 */
export function addDays(key, days) {
  return dayKeyFromNumber(dayNumber(key) + days);
}

/**
 * @param {string} a
 * @param {string} b
 * @returns {number} b - a in days
 */
export function diffDays(a, b) {
  return dayNumber(b) - dayNumber(a);
}

/**
 * @param {string} key
 * @returns {number} 0 = Monday … 6 = Sunday
 */
export function weekdayIndex(key) {
  return (new Date(dayNumber(key) * DAY_MS).getUTCDay() + 6) % 7;
}

/**
 * @param {string} key
 * @returns {{year:number, week:number}}
 */
export function isoWeekOf(key) {
  const thursday = addDays(key, 3 - weekdayIndex(key));
  const year = Number(thursday.slice(0, 4));
  const week = Math.floor(diffDays(toDayKey(year, 1, 1), thursday) / 7) + 1;
  return { year, week };
}

/**
 * @param {number} year
 * @returns {number} 52 or 53
 */
export function isoWeeksInYear(year) {
  return isoWeekOf(toDayKey(year, 12, 28)).week;
}

/**
 * @param {{year:number, week:number}} w
 * @returns {string}
 */
export function weekKey(w) {
  return `${w.year}-W${String(w.week).padStart(2, '0')}`;
}

/**
 * @param {number} year
 * @param {number} week
 * @returns {string} Monday of the ISO week
 */
export function isoWeekStart(year, week) {
  const jan4 = toDayKey(year, 1, 4);
  return addDays(jan4, -weekdayIndex(jan4) + (week - 1) * 7);
}

/**
 * @param {{year:number, month:number}} m
 * @returns {string}
 */
export function monthKey(m) {
  return `${m.year}-${String(m.month).padStart(2, '0')}`;
}

/**
 * @param {{year:number, month:number}} m
 * @param {number} delta
 * @returns {{year:number, month:number}}
 */
export function addMonths(m, delta) {
  const index = m.year * 12 + (m.month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/**
 * @param {{year:number, month:number}} a
 * @param {{year:number, month:number}} b
 * @returns {number} months from a to b
 */
export function diffMonths(a, b) {
  return (b.year * 12 + b.month) - (a.year * 12 + a.month);
}

/**
 * Month grid from Monday before the 1st to Sunday after the last day.
 * @param {number} year
 * @param {number} month
 * @returns {{start:string, endExclusive:string, weeks:number}}
 */
export function monthGridRange(year, month) {
  const first = toDayKey(year, month, 1);
  const last = toDayKey(year, month, daysInMonth(year, month));
  const start = addDays(first, -weekdayIndex(first));
  const endExclusive = addDays(last, 7 - weekdayIndex(last));
  return { start, endExclusive, weeks: diffDays(start, endExclusive) / 7 };
}

/**
 * @param {number} epochMs
 * @param {string} timeZone
 * @returns {string}
 */
export function dayKeyAt(epochMs, timeZone) {
  const p = zonedParts(epochMs, timeZone);
  return toDayKey(p.year, p.month, p.day);
}

/**
 * @param {string} key
 * @param {string} timeZone
 * @returns {number} instant of local midnight
 */
export function startOfDay(key, timeZone) {
  const p = parseDayKey(key);
  if (!p) throw new RangeError(`Invalid day key: ${key}`);
  return zonedToEpoch(p.year, p.month, p.day, 0, 0, timeZone);
}

/**
 * @param {number} epochMs
 * @param {string} timeZone
 * @returns {string} `HH:MM`
 */
export function formatHhmm(epochMs, timeZone) {
  const p = zonedParts(epochMs, timeZone);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/**
 * @param {number} epochMs
 * @param {string} timeZone
 * @returns {number} minutes since local midnight
 */
export function minuteOfDay(epochMs, timeZone) {
  const p = zonedParts(epochMs, timeZone);
  return p.hour * 60 + p.minute;
}

/**
 * ISO-8601 with the zone's offset, e.g. `2026-12-03T15:00:00+01:00`.
 * @param {number} epochMs
 * @param {string} timeZone
 * @returns {string}
 */
export function toZonedIso(epochMs, timeZone) {
  const p = zonedParts(epochMs, timeZone);
  const off = offsetMinutes(epochMs, timeZone);
  const sign = off < 0 ? '-' : '+';
  const abs = Math.abs(off);
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${toDayKey(p.year, p.month, p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

const DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/;

/**
 * Parses an ISO date-time. Values without offset are floating local times in
 * `timeZone`.
 * @param {string} value
 * @param {string} timeZone
 * @returns {number | null}
 */
export function parseDateTime(value, timeZone) {
  if (typeof value !== 'string' || value.length > 40) return null;
  const m = DATETIME_RE.exec(value);
  if (!m) return null;
  const [year, month, day, hour, minute] = [1, 2, 3, 4, 5].map((i) => Number(m[i]));
  const second = m[6] ? Number(m[6]) : 0;
  if (!parseDayKey(toDayKey(year, month, day)) || hour > 23 || minute > 59 || second > 59) return null;
  const zone = m[7];
  if (!zone) return zonedToEpoch(year, month, day, hour, minute, timeZone) + second * 1000;
  let offset = 0;
  if (zone !== 'Z') {
    const digits = zone.replace(':', '');
    offset = (Number(digits.slice(1, 3)) * 60 + Number(digits.slice(3, 5))) * (digits[0] === '-' ? -1 : 1);
  }
  return Date.UTC(year, month - 1, day, hour, minute, second) - offset * 60000;
}

/**
 * Whether a local minute-of-day lies in a window that may cross midnight.
 * Start inclusive, end exclusive.
 * @param {number} minute
 * @param {number} start
 * @param {number} end
 * @returns {boolean}
 */
export function inDailyWindow(minute, start, end) {
  if (start === end) return false;
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

export { DAY_MS };
