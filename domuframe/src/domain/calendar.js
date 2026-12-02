/**
 * Calendar domain: normalization of Home Assistant calendar events and
 * day-based layout (month cells, week rows, agenda, upcoming list).
 *
 * Rules (PRODUCT.md §5):
 * - All-day events are local `YYYY-MM-DD` dates with an exclusive end.
 * - Timed events are instants; days are derived in the configured zone.
 * - A timed event ending exactly at local midnight does not occupy the next day.
 * - No deduplication by title; IDs derive from HA uid/recurrence-id when
 *   available, otherwise from calendar and event features.
 * - Description and location are never copied into the normalized model.
 *
 * @module domain/calendar
 */
import { shortHash } from '../lib/hash.js';
import {
  addDays,
  dayKeyAt,
  diffDays,
  parseDateTime,
  parseDayKey,
  startOfDay,
  toZonedIso,
} from '../lib/time.js';

export const MAX_TITLE_LENGTH = 200;

/**
 * @typedef {object} CalendarEvent
 * @property {string} id
 * @property {string} calendarId
 * @property {string} title
 * @property {boolean} allDay
 * @property {string} firstDay inclusive local day key
 * @property {string} lastDay inclusive local day key
 * @property {number} startMs
 * @property {number} endMs exclusive
 * @property {string} start DTO value: day key (all-day) or zoned ISO
 * @property {string} end DTO value: exclusive day key (all-day) or zoned ISO
 */

/**
 * @typedef {object} DayItem
 * @property {CalendarEvent} event
 * @property {'single' | 'start' | 'middle' | 'end'} part
 * @property {boolean} fullDay occupies the whole local day
 * @property {number} sortStart
 */

/**
 * @param {unknown} value
 * @returns {{date?: string, dateTime?: string}}
 */
function readBoundary(value) {
  if (typeof value === 'string') return value.length === 10 ? { date: value } : { dateTime: value };
  if (value && typeof value === 'object') {
    const v = /** @type {Record<string, unknown>} */ (value);
    if (typeof v.date === 'string') return { date: v.date };
    if (typeof v.dateTime === 'string') return { dateTime: v.dateTime };
  }
  return {};
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function cleanTitle(value) {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned.length > MAX_TITLE_LENGTH ? `${cleaned.slice(0, MAX_TITLE_LENGTH - 1)}…` : cleaned;
}

/**
 * Normalizes one raw HA calendar event. Returns null for unusable input.
 * @param {unknown} raw
 * @param {string} calendarId
 * @param {string} timeZone
 * @returns {Omit<CalendarEvent, 'id'> & {idSeed: string} | null}
 */
export function normalizeEvent(raw, calendarId, timeZone) {
  if (!raw || typeof raw !== 'object') return null;
  const r = /** @type {Record<string, unknown>} */ (raw);
  const start = readBoundary(r.start);
  const end = readBoundary(r.end);
  const title = cleanTitle(r.summary);
  const uid = typeof r.uid === 'string' ? r.uid.slice(0, 512) : '';
  const recurrenceId = typeof r.recurrence_id === 'string' ? r.recurrence_id.slice(0, 128) : '';

  if (start.date) {
    if (!parseDayKey(start.date)) return null;
    let endKey = end.date && parseDayKey(end.date) ? end.date : addDays(start.date, 1);
    if (diffDays(start.date, endKey) < 1) endKey = addDays(start.date, 1);
    const startMs = startOfDay(start.date, timeZone);
    const endMs = startOfDay(endKey, timeZone);
    return {
      idSeed: uid ? `${calendarId}|${uid}|${recurrenceId || start.date}` : `${calendarId}|${start.date}|${endKey}|${title}`,
      calendarId,
      title,
      allDay: true,
      firstDay: start.date,
      lastDay: addDays(endKey, -1),
      startMs,
      endMs,
      start: start.date,
      end: endKey,
    };
  }

  if (!start.dateTime) return null;
  const startMs = parseDateTime(start.dateTime, timeZone);
  if (startMs === null) return null;
  let endMs = end.dateTime ? parseDateTime(end.dateTime, timeZone) : null;
  if (endMs === null || endMs < startMs) endMs = startMs;
  const firstDay = dayKeyAt(startMs, timeZone);
  // The exclusive end instant belongs to the previous day unless zero-length.
  const lastDay = endMs > startMs ? dayKeyAt(endMs - 1, timeZone) : firstDay;
  return {
    idSeed: uid ? `${calendarId}|${uid}|${recurrenceId || startMs}` : `${calendarId}|${startMs}|${endMs}|${title}`,
    calendarId,
    title,
    allDay: false,
    firstDay,
    lastDay,
    startMs,
    endMs,
    start: toZonedIso(startMs, timeZone),
    end: toZonedIso(endMs, timeZone),
  };
}

/**
 * Normalizes a raw HA event list for one calendar. Identical seeds get an
 * occurrence suffix so genuine duplicates are never silently dropped.
 * @param {unknown} rawList
 * @param {string} calendarId
 * @param {string} timeZone
 * @param {number} [limit]
 * @returns {{events: CalendarEvent[], invalid: number, truncated: boolean}}
 */
export function normalizeEvents(rawList, calendarId, timeZone, limit = 2000) {
  const list = Array.isArray(rawList) ? rawList : [];
  /** @type {CalendarEvent[]} */
  const events = [];
  /** @type {Map<string, number>} */
  const seen = new Map();
  let invalid = 0;
  for (const raw of list.slice(0, limit)) {
    const normalized = normalizeEvent(raw, calendarId, timeZone);
    if (!normalized) {
      invalid += 1;
      continue;
    }
    const { idSeed, ...rest } = normalized;
    const base = shortHash(idSeed, 16);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    events.push({ id: count === 1 ? base : `${base}-${count}`, ...rest });
  }
  return { events, invalid, truncated: list.length > limit };
}

/**
 * Deterministic ordering: full-day first, then start, longer first, title, id.
 * @param {DayItem} a
 * @param {DayItem} b
 * @returns {number}
 */
export function compareDayItems(a, b) {
  if (a.fullDay !== b.fullDay) return a.fullDay ? -1 : 1;
  if (a.sortStart !== b.sortStart) return a.sortStart - b.sortStart;
  const durA = a.event.endMs - a.event.startMs;
  const durB = b.event.endMs - b.event.startMs;
  if (durA !== durB) return durB - durA;
  if (a.event.title !== b.event.title) return a.event.title < b.event.title ? -1 : 1;
  return a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0;
}

/**
 * Builds the per-day item lists for [fromKey, toKeyExclusive).
 * @param {CalendarEvent[]} events
 * @param {string} fromKey
 * @param {string} toKeyExclusive
 * @param {string} timeZone
 * @returns {Map<string, DayItem[]>}
 */
export function buildDayMap(events, fromKey, toKeyExclusive, timeZone) {
  /** @type {Map<string, DayItem[]>} */
  const map = new Map();
  const days = diffDays(fromKey, toKeyExclusive);
  /** @type {number[]} */
  const dayStarts = [];
  for (let i = 0; i <= days; i += 1) dayStarts.push(startOfDay(addDays(fromKey, i), timeZone));
  for (let i = 0; i < days; i += 1) map.set(addDays(fromKey, i), []);
  const lastKey = addDays(toKeyExclusive, -1);
  for (const event of events) {
    if (event.lastDay < fromKey || event.firstDay > lastKey) continue;
    const from = event.firstDay < fromKey ? fromKey : event.firstDay;
    const to = event.lastDay > lastKey ? lastKey : event.lastDay;
    for (let key = from; key <= to; key = addDays(key, 1)) {
      const index = diffDays(fromKey, key);
      const dayStart = dayStarts[index];
      const dayEnd = dayStarts[index + 1];
      const isFirst = key === event.firstDay;
      const isLast = key === event.lastDay;
      /** @type {DayItem['part']} */
      const part = isFirst && isLast ? 'single' : isFirst ? 'start' : isLast ? 'end' : 'middle';
      const fullDay = event.allDay || (event.startMs <= dayStart && event.endMs >= dayEnd);
      /** @type {DayItem[]} */ (map.get(key)).push({ event, part, fullDay, sortStart: Math.max(event.startMs, dayStart) });
    }
  }
  for (const items of map.values()) items.sort(compareDayItems);
  return map;
}

/**
 * @typedef {object} UpcomingGroup
 * @property {string} day
 * @property {Array<{event: CalendarEvent, ongoing: boolean}>} items
 */

/**
 * Next events from `nowMs`, grouped by local day (today first). Ongoing
 * events are listed under today. Limits the total number of items.
 * @param {CalendarEvent[]} events
 * @param {number} nowMs
 * @param {string} timeZone
 * @param {number} limit
 * @param {number} [horizonDays]
 * @returns {UpcomingGroup[]}
 */
export function upcoming(events, nowMs, timeZone, limit, horizonDays = 14) {
  const today = dayKeyAt(nowMs, timeZone);
  const horizonMs = startOfDay(addDays(today, horizonDays), timeZone);
  const items = events
    .filter((e) => e.endMs > nowMs && e.startMs < horizonMs)
    .map((e) => ({ event: e, ongoing: e.startMs <= nowMs, day: e.startMs <= nowMs ? today : e.firstDay }))
    .sort((a, b) => {
      if (a.day !== b.day) return a.day < b.day ? -1 : 1;
      if (a.event.allDay !== b.event.allDay) return a.event.allDay ? -1 : 1;
      if (a.event.startMs !== b.event.startMs) return a.event.startMs - b.event.startMs;
      return a.event.id < b.event.id ? -1 : 1;
    })
    .slice(0, limit);
  /** @type {UpcomingGroup[]} */
  const groups = [];
  for (const item of items) {
    let group = groups[groups.length - 1];
    if (!group || group.day !== item.day) {
      group = { day: item.day, items: [] };
      groups.push(group);
    }
    group.items.push({ event: item.event, ongoing: item.ongoing });
  }
  return groups;
}

/**
 * The next event that has not ended yet (ongoing timed events count).
 * @param {CalendarEvent[]} events
 * @param {number} nowMs
 * @returns {CalendarEvent | null}
 */
export function nextEvent(events, nowMs) {
  let best = null;
  for (const e of events) {
    if (e.endMs <= nowMs) continue;
    if (e.allDay && e.startMs <= nowMs) continue; // all-day today is context, not "next"
    if (!best || e.startMs < best.startMs || (e.startMs === best.startMs && e.id < best.id)) best = e;
  }
  return best;
}

/**
 * Events intersecting [fromKey, toKeyExclusive).
 * @param {CalendarEvent[]} events
 * @param {string} fromKey
 * @param {string} toKeyExclusive
 * @returns {CalendarEvent[]}
 */
export function eventsInRange(events, fromKey, toKeyExclusive) {
  const lastKey = addDays(toKeyExclusive, -1);
  return events.filter((e) => e.lastDay >= fromKey && e.firstDay <= lastKey);
}

/**
 * Public DTO for the snapshot API: no internal sort fields, no description.
 * @param {CalendarEvent} e
 * @param {string} color
 * @returns {{id: string, calendarId: string, title: string, start: string, end: string, allDay: boolean, color: string}}
 */
export function toEventDto(e, color) {
  return { id: e.id, calendarId: e.calendarId, title: e.title, start: e.start, end: e.end, allDay: e.allDay, color };
}
