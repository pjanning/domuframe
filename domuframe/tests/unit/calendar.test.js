import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDayMap, cleanTitle, nextEvent, normalizeEvent, normalizeEvents, upcoming } from '../../src/domain/calendar.js';

const TZ = 'Europe/Berlin';

test('all-day events keep local dates with exclusive end', () => {
  const e = normalizeEvent({ summary: 'Holiday', start: { date: '2026-12-24' }, end: { date: '2026-12-27' } }, 'family', TZ);
  assert.ok(e);
  assert.equal(e.allDay, true);
  assert.equal(e.firstDay, '2026-12-24');
  assert.equal(e.lastDay, '2026-12-26');
  assert.equal(e.start, '2026-12-24');
  assert.equal(e.end, '2026-12-27');
});

test('all-day event with missing or invalid end lasts one day', () => {
  const a = normalizeEvent({ summary: 'A', start: { date: '2026-12-24' } }, 'c', TZ);
  const b = normalizeEvent({ summary: 'B', start: { date: '2026-12-24' }, end: { date: '2026-12-24' } }, 'c', TZ);
  assert.equal(a?.lastDay, '2026-12-24');
  assert.equal(b?.end, '2026-12-25');
});

test('timed event ending at local midnight does not occupy the next day', () => {
  const e = normalizeEvent({ summary: 'Party', start: { dateTime: '2026-12-31T20:00:00+01:00' }, end: { dateTime: '2027-01-01T00:00:00+01:00' } }, 'c', TZ);
  assert.equal(e?.firstDay, '2026-12-31');
  assert.equal(e?.lastDay, '2026-12-31');
});

test('timed event crossing midnight spans two days', () => {
  const e = normalizeEvent({ summary: 'Shift', start: { dateTime: '2026-12-03T22:00:00+01:00' }, end: { dateTime: '2026-12-04T06:00:00+01:00' } }, 'c', TZ);
  assert.equal(e?.firstDay, '2026-12-03');
  assert.equal(e?.lastDay, '2026-12-04');
});

test('UTC instants are mapped to local days', () => {
  const e = normalizeEvent({ summary: 'Late', start: { dateTime: '2026-12-03T23:30:00Z' }, end: { dateTime: '2026-12-04T00:30:00Z' } }, 'c', TZ);
  assert.equal(e?.firstDay, '2026-12-04');
  assert.equal(e?.start, '2026-12-04T00:30:00+01:00');
});

test('events across the DST change keep their wall-clock times', () => {
  const e = normalizeEvent({ summary: 'Sunday', start: { dateTime: '2026-03-29T10:00:00' }, end: { dateTime: '2026-03-29T11:00:00' } }, 'c', TZ);
  assert.equal(e?.start, '2026-03-29T10:00:00+02:00');
  const map = buildDayMap(e ? [{ ...e, id: 'x' }] : [], '2026-03-28', '2026-03-31', TZ);
  assert.equal(map.get('2026-03-29')?.length, 1);
  assert.equal(map.get('2026-03-28')?.length, 0);
});

test('negative or missing timed end is clamped to start', () => {
  const e = normalizeEvent({ summary: 'X', start: { dateTime: '2026-12-03T10:00:00+01:00' }, end: { dateTime: '2026-12-03T09:00:00+01:00' } }, 'c', TZ);
  assert.equal(e?.endMs, e?.startMs);
  assert.equal(e?.lastDay, '2026-12-03');
});

test('unusable events are counted, not thrown', () => {
  const result = normalizeEvents([null, { summary: 'x' }, { start: { date: '2026-02-30' } }, { summary: 'ok', start: { date: '2026-02-03' } }], 'c', TZ);
  assert.equal(result.events.length, 1);
  assert.equal(result.invalid, 3);
});

test('no description or location in normalized events', () => {
  const e = normalizeEvent({ summary: 'S', description: 'secret', location: 'home', start: { date: '2026-12-01' } }, 'c', TZ);
  assert.ok(e);
  assert.equal('description' in e, false);
  assert.equal('location' in e, false);
});

test('IDs are stable and derived from uid and recurrence id', () => {
  const raw = { summary: 'Training', uid: 'abc', recurrence_id: '20261201', start: { dateTime: '2026-12-01T17:30:00' } };
  const a = normalizeEvents([raw], 'family', TZ).events[0];
  const b = normalizeEvents([{ ...raw, summary: 'Renamed' }], 'family', TZ).events[0];
  const c = normalizeEvents([{ ...raw, recurrence_id: '20261208' }], 'family', TZ).events[0];
  assert.equal(a.id, b.id, 'title changes keep the id');
  assert.notEqual(a.id, c.id, 'other occurrence gets another id');
  assert.notEqual(a.id, normalizeEvents([raw], 'other', TZ).events[0].id, 'calendar is part of the id');
});

test('identical events are not deduplicated by title', () => {
  const raw = { summary: 'Same', start: { dateTime: '2026-12-01T10:00:00' }, end: { dateTime: '2026-12-01T11:00:00' } };
  const { events } = normalizeEvents([raw, raw, { ...raw, start: { dateTime: '2026-12-01T12:00:00' } }], 'c', TZ);
  assert.equal(events.length, 3);
  assert.equal(new Set(events.map((e) => e.id)).size, 3);
});

test('event lists are bounded and truncation is reported', () => {
  const raw = Array.from({ length: 5 }, (_, i) => ({ summary: `E${i}`, start: { date: '2026-12-01' } }));
  const result = normalizeEvents(raw, 'c', TZ, 3);
  assert.equal(result.events.length, 3);
  assert.equal(result.truncated, true);
});

test('titles are cleaned of control and bidi characters and bounded', () => {
  assert.equal(cleanTitle('  A\u0000B\u202eC\n D  '), 'A B C D');
  assert.equal(cleanTitle('x'.repeat(300)).length, 200);
  assert.equal(cleanTitle(undefined), '');
});

test('day map orders all-day first, then chronologically; multi-day parts', () => {
  const { events } = normalizeEvents([
    { summary: 'Late', uid: '1', start: { dateTime: '2026-12-02T18:00:00' }, end: { dateTime: '2026-12-02T19:00:00' } },
    { summary: 'Early', uid: '2', start: { dateTime: '2026-12-02T08:00:00' }, end: { dateTime: '2026-12-02T09:00:00' } },
    { summary: 'Trip', uid: '3', start: { date: '2026-12-01' }, end: { date: '2026-12-04' } },
    { summary: 'Shift', uid: '4', start: { dateTime: '2026-12-01T22:00:00' }, end: { dateTime: '2026-12-03T06:00:00' } },
  ], 'c', TZ);
  const map = buildDayMap(events, '2026-11-30', '2026-12-07', TZ);
  const day2 = /** @type {import('../../src/domain/calendar.js').DayItem[]} */ (map.get('2026-12-02'));
  assert.deepEqual(day2.map((i) => i.event.title), ['Trip', 'Shift', 'Early', 'Late']);
  assert.equal(day2[1].part, 'middle');
  assert.equal(day2[1].fullDay, true);
  assert.equal(map.get('2026-12-03')?.find((i) => i.event.title === 'Shift')?.part, 'end');
  assert.equal(map.get('2026-12-01')?.find((i) => i.event.title === 'Shift')?.part, 'start');
  assert.equal(map.get('2026-12-04')?.length, 0, 'exclusive end of the trip');
  assert.equal(map.get('2026-11-30')?.length, 0);
});

test('multi-day events crossing the range start are clipped', () => {
  const { events } = normalizeEvents([{ summary: 'Long', start: { date: '2026-11-25' }, end: { date: '2026-12-02' } }], 'c', TZ);
  const map = buildDayMap(events, '2026-11-30', '2026-12-07', TZ);
  assert.equal(map.get('2026-11-30')?.[0].part, 'middle');
  assert.equal(map.get('2026-12-01')?.[0].part, 'end');
});

test('upcoming groups today first, includes ongoing, respects limit', () => {
  const now = Date.parse('2026-12-01T15:10:00+01:00');
  const { events } = normalizeEvents([
    { summary: 'Past', uid: 'p', start: { dateTime: '2026-12-01T08:00:00' }, end: { dateTime: '2026-12-01T09:00:00' } },
    { summary: 'Ongoing', uid: 'o', start: { dateTime: '2026-12-01T15:00:00' }, end: { dateTime: '2026-12-01T16:00:00' } },
    { summary: 'Tomorrow', uid: 't', start: { dateTime: '2026-12-02T09:00:00' }, end: { dateTime: '2026-12-02T10:00:00' } },
    { summary: 'AllDayTomorrow', uid: 'a', start: { date: '2026-12-02' } },
    { summary: 'Far', uid: 'f', start: { date: '2027-01-30' } },
  ], 'c', TZ);
  const groups = upcoming(events, now, TZ, 3);
  assert.deepEqual(groups.map((g) => g.day), ['2026-12-01', '2026-12-02']);
  assert.equal(groups[0].items[0].ongoing, true);
  assert.deepEqual(groups[1].items.map((i) => i.event.title), ['AllDayTomorrow', 'Tomorrow']);
  assert.equal(upcoming(events, now, TZ, 1).flatMap((g) => g.items).length, 1);
});

test('next event skips ongoing all-day events', () => {
  const now = Date.parse('2026-12-01T12:00:00+01:00');
  const { events } = normalizeEvents([
    { summary: 'Today', uid: 'a', start: { date: '2026-12-01' } },
    { summary: 'Later', uid: 'b', start: { dateTime: '2026-12-01T18:00:00' } },
  ], 'c', TZ);
  assert.equal(nextEvent(events, now)?.title, 'Later');
  assert.equal(nextEvent([], now), null);
});
