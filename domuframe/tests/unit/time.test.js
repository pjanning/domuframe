import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, addMonths, dayKeyAt, daysInMonth, formatHhmm, inDailyWindow, isoWeekOf, isoWeekStart, isoWeeksInYear,
  isValidTimeZone, monthGridRange, offsetMinutes, parseDateTime, parseDayKey, parseHhmm, parseMonthKey, parseWeekKey,
  startOfDay, toZonedIso, weekdayIndex, zonedToEpoch,
} from '../../src/lib/time.js';

const TZ = 'Europe/Berlin';

test('day keys: strict parsing rejects impossible dates', () => {
  assert.deepEqual(parseDayKey('2028-02-29'), { year: 2028, month: 2, day: 29 });
  assert.equal(parseDayKey('2027-02-29'), null);
  assert.equal(parseDayKey('2026-13-01'), null);
  assert.equal(parseDayKey('2026-1-01'), null);
  assert.equal(parseDayKey(42), null);
});

test('leap years and month lengths', () => {
  assert.equal(daysInMonth(2028, 2), 29);
  assert.equal(daysInMonth(2100, 2), 28);
  assert.equal(daysInMonth(2000, 2), 29);
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('weekday index starts on Monday', () => {
  assert.equal(weekdayIndex('2026-11-30'), 0);
  assert.equal(weekdayIndex('2026-12-06'), 6);
});

test('ISO weeks including week 53 and year boundaries', () => {
  assert.deepEqual(isoWeekOf('2026-12-31'), { year: 2026, week: 53 });
  assert.deepEqual(isoWeekOf('2027-01-03'), { year: 2026, week: 53 });
  assert.deepEqual(isoWeekOf('2027-01-04'), { year: 2027, week: 1 });
  assert.deepEqual(isoWeekOf('2024-12-30'), { year: 2025, week: 1 });
  assert.equal(isoWeeksInYear(2026), 53);
  assert.equal(isoWeeksInYear(2027), 52);
  assert.equal(isoWeekStart(2026, 53), '2026-12-28');
  assert.equal(parseWeekKey('2027-W53'), null);
  assert.deepEqual(parseWeekKey('2026-W53'), { year: 2026, week: 53 });
});

test('month grids have 4 to 6 weeks', () => {
  assert.deepEqual(monthGridRange(2027, 2), { start: '2027-02-01', endExclusive: '2027-03-01', weeks: 4 });
  assert.equal(monthGridRange(2026, 12).weeks, 5);
  assert.equal(monthGridRange(2026, 8).weeks, 6);
  assert.equal(monthGridRange(2026, 12).start, '2026-11-30');
});

test('month keys and arithmetic', () => {
  assert.deepEqual(parseMonthKey('2026-12'), { year: 2026, month: 12 });
  assert.equal(parseMonthKey('2026-00'), null);
  assert.deepEqual(addMonths({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
  assert.deepEqual(addMonths({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
  assert.deepEqual(addMonths({ year: 2026, month: 6 }, -18), { year: 2024, month: 12 });
});

test('zone offsets across DST in Europe/Berlin', () => {
  assert.equal(offsetMinutes(Date.parse('2026-01-15T12:00:00Z'), TZ), 60);
  assert.equal(offsetMinutes(Date.parse('2026-07-15T12:00:00Z'), TZ), 120);
  // Spring forward 2026-03-29 01:00 UTC
  assert.equal(offsetMinutes(Date.parse('2026-03-29T00:59:00Z'), TZ), 60);
  assert.equal(offsetMinutes(Date.parse('2026-03-29T01:00:00Z'), TZ), 120);
});

test('local midnight is not UTC midnight', () => {
  assert.equal(new Date(startOfDay('2026-12-03', TZ)).toISOString(), '2026-12-02T23:00:00.000Z');
  assert.equal(new Date(startOfDay('2026-07-03', TZ)).toISOString(), '2026-07-02T22:00:00.000Z');
});

test('DST days have 23 and 25 hours', () => {
  const spring = startOfDay('2026-03-30', TZ) - startOfDay('2026-03-29', TZ);
  const autumn = startOfDay('2026-10-26', TZ) - startOfDay('2026-10-25', TZ);
  assert.equal(spring / 3600000, 23);
  assert.equal(autumn / 3600000, 25);
});

test('non-existent local time moves forward, ambiguous picks the later offset', () => {
  const gap = zonedToEpoch(2026, 3, 29, 2, 30, TZ);
  assert.equal(formatHhmm(gap, TZ), '03:30');
  const ambiguous = zonedToEpoch(2026, 10, 25, 2, 30, TZ);
  assert.equal(new Date(ambiguous).toISOString(), '2026-10-25T01:30:00.000Z');
});

test('date-time parsing with offsets, Z and floating values', () => {
  assert.equal(parseDateTime('2026-12-03T15:00:00+01:00', TZ), Date.parse('2026-12-03T14:00:00Z'));
  assert.equal(parseDateTime('2026-12-03T14:00:00Z', TZ), Date.parse('2026-12-03T14:00:00Z'));
  assert.equal(parseDateTime('2026-07-03T15:00:00', TZ), Date.parse('2026-07-03T13:00:00Z'));
  assert.equal(parseDateTime('2026-12-03T15:00:00.123+0100', TZ), Date.parse('2026-12-03T14:00:00Z'));
  assert.equal(parseDateTime('2026-02-30T10:00:00Z', TZ), null);
  assert.equal(parseDateTime('not a date', TZ), null);
});

test('zoned ISO output and day keys at an instant', () => {
  const t = Date.parse('2026-12-31T23:30:00Z');
  assert.equal(toZonedIso(t, TZ), '2027-01-01T00:30:00+01:00');
  assert.equal(dayKeyAt(t, TZ), '2027-01-01');
  assert.equal(toZonedIso(Date.parse('2026-06-01T10:00:00Z'), 'America/New_York'), '2026-06-01T06:00:00-04:00');
});

test('daily windows, including windows crossing midnight', () => {
  const start = /** @type {number} */ (parseHhmm('22:30'));
  const end = /** @type {number} */ (parseHhmm('06:30'));
  assert.equal(inDailyWindow(23 * 60, start, end), true);
  assert.equal(inDailyWindow(3 * 60, start, end), true);
  assert.equal(inDailyWindow(6 * 60 + 30, start, end), false);
  assert.equal(inDailyWindow(12 * 60, start, end), false);
  assert.equal(inDailyWindow(10 * 60, 9 * 60, 17 * 60), true);
  assert.equal(inDailyWindow(10 * 60, 600, 600), false);
  assert.equal(parseHhmm('24:00'), null);
});

test('time zone validation', () => {
  assert.equal(isValidTimeZone('Europe/Berlin'), true);
  assert.equal(isValidTimeZone('Mars/Olympus'), false);
  assert.equal(isValidTimeZone(''), false);
});
