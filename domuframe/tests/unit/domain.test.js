import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareCards, evaluateAlerts } from '../../src/domain/alerts.js';
import { createAlertTracker } from '../../src/services/alert-tracker.js';
import { normalizeEvents } from '../../src/domain/calendar.js';
import { isAvailable, numericState } from '../../src/domain/entity-state.js';
import { fallbackCalendarMode, isNight, resolveMode, visibleCalendars } from '../../src/domain/profiles.js';
import { formatNumber, readSensor } from '../../src/domain/sensors.js';
import { normalizeWeather, weatherIcon } from '../../src/domain/weather.js';
import { createI18n } from '../../src/i18n.js';
import { exampleSettings } from '../helpers.js';

const TZ = 'Europe/Berlin';
const i18n = createI18n('de');
const settings = exampleSettings();
const alertById = new Map(settings.alerts.map((a) => [a.id, a]));
const alert = (/** @type {string} */ id) => /** @type {import('../../src/config/schema.js').AlertConfig} */ (alertById.get(id));

/**
 * @param {number} nowMs
 * @param {{events?: Record<string, unknown[]>, states?: Record<string, {state: string, attributes?: object}>, fetchedAgoMs?: number}} data
 */
function ctx(nowMs, data) {
  const fetchedAt = nowMs - (data.fetchedAgoMs ?? 1000);
  /** @type {Map<string, any>} */
  const eventsByCalendar = new Map();
  for (const [id, raw] of Object.entries(data.events ?? {})) eventsByCalendar.set(id, normalizeEvents(raw, id, TZ).events);
  /** @type {Map<string, any>} */
  const states = new Map();
  for (const [entity, value] of Object.entries(data.states ?? {})) states.set(entity, { value, fetchedAt, error: null });
  const tracker = createAlertTracker({ alerts: settings.alerts, states, clock: { now: () => nowMs } });
  tracker.update();
  return { nowMs, timeZone: TZ, eventsByCalendar, calendarFetchedAt: () => fetchedAt, states, t: i18n.t, tracked: tracker.get };
}

const WASTE = { waste: [{ summary: 'Papier', uid: 'p', start: { date: '2026-12-02' } }] };

test('waste_tomorrow fires only after showAfter in local time', () => {
  const before = evaluateAlerts([alert('waste_reminder')], ctx(Date.parse('2026-12-01T16:59:00+01:00'), { events: WASTE }));
  const after = evaluateAlerts([alert('waste_reminder')], ctx(Date.parse('2026-12-01T17:00:00+01:00'), { events: WASTE }));
  assert.equal(before.length, 0);
  assert.equal(after.length, 1);
  assert.equal(after[0].title, 'Morgen Abfuhr');
  assert.equal(after[0].text, 'Papier');
});

test('waste_tomorrow uses the local date near midnight UTC', () => {
  // 23:30 local on Dec 1 is 22:30 UTC; tomorrow is Dec 2 locally.
  const cards = evaluateAlerts([alert('waste_reminder')], ctx(Date.parse('2026-12-01T23:30:00+01:00'), { events: WASTE }));
  assert.equal(cards.length, 1);
});

test('waste_tomorrow ignores stale calendar data', () => {
  const cards = evaluateAlerts([alert('waste_reminder')], ctx(Date.parse('2026-12-01T18:00:00+01:00'), { events: WASTE, fetchedAgoMs: 3600000 }));
  assert.equal(cards.length, 0);
});

test('upcoming_event fires within the window and not for past or all-day events', () => {
  const now = Date.parse('2026-12-01T15:00:00+01:00');
  const events = {
    family: [
      { summary: 'Soon', uid: 's', start: { dateTime: '2026-12-01T15:20:00' } },
      { summary: 'Later', uid: 'l', start: { dateTime: '2026-12-01T16:00:00' } },
      { summary: 'Started', uid: 'x', start: { dateTime: '2026-12-01T14:50:00' } },
      { summary: 'AllDay', uid: 'a', start: { date: '2026-12-01' } },
    ],
  };
  const cards = evaluateAlerts([alert('next_event')], ctx(now, { events }));
  assert.deepEqual(cards.map((c) => c.title), ['Soon']);
  assert.equal(cards[0].text, 'beginnt um 15:20');
});

test('entity_equals requires an exact, fresh, available state', () => {
  const now = Date.now();
  const rule = alert('washing_done');
  assert.equal(evaluateAlerts([rule], ctx(now, { states: { 'sensor.waschmaschine_status': { state: 'finished' } } })).length, 1);
  assert.equal(evaluateAlerts([rule], ctx(now, { states: { 'sensor.waschmaschine_status': { state: 'running' } } })).length, 0);
  assert.equal(evaluateAlerts([rule], ctx(now, { states: { 'sensor.waschmaschine_status': { state: 'finished' } }, fetchedAgoMs: 2 * 3600000 })).length, 0);
  assert.equal(evaluateAlerts([rule], ctx(now, {})).length, 0);
});

test('numeric_threshold checks value, unit and availability', () => {
  const now = Date.now();
  const rule = alert('grid_export');
  const run = (/** @type {any} */ state) => evaluateAlerts([rule], ctx(now, { states: { 'sensor.netzeinspeisung': state } })).length;
  assert.equal(run({ state: '2350', attributes: { unit_of_measurement: 'W' } }), 1);
  assert.equal(run({ state: '1999', attributes: { unit_of_measurement: 'W' } }), 0);
  assert.equal(run({ state: '2.35', attributes: { unit_of_measurement: 'kW' } }), 0, 'unit mismatch never fires');
  assert.equal(run({ state: 'unavailable', attributes: { unit_of_measurement: 'W' } }), 0);
  assert.equal(run({ state: 'unknown' }), 0);
  assert.equal(run({ state: '2350 W', attributes: { unit_of_measurement: 'W' } }), 0);
});

test('cards sort by priority, then recency, then id', () => {
  const base = { alertId: 'a', type: 't', title: '', text: '', icon: 'info', expiresAt: null };
  const cards = [
    { ...base, id: 'b', priority: 50, timestamp: 1 },
    { ...base, id: 'a', priority: 50, timestamp: 1 },
    { ...base, id: 'c', priority: 80, timestamp: 0 },
    { ...base, id: 'd', priority: 50, timestamp: 5 },
  ].sort(compareCards);
  assert.deepEqual(cards.map((c) => c.id), ['c', 'd', 'a', 'b']);
});

test('entity availability and strict numeric parsing', () => {
  assert.equal(isAvailable({ state: 'unavailable' }), false);
  assert.equal(isAvailable({ state: 'Unknown' }), false);
  assert.equal(isAvailable({ state: '' }), false);
  assert.equal(isAvailable(null), false);
  assert.equal(numericState({ state: '-3.5' }), -3.5);
  assert.equal(numericState({ state: '1e3' }), 1000);
  assert.equal(numericState({ state: 'NaN' }), null);
  assert.equal(numericState({ state: '0x10' }), null);
});

test('sensor readings never invent values', () => {
  const cfg = settings.sensors[0];
  assert.deepEqual(readSensor(cfg, { state: 'unavailable' }).available, false);
  assert.equal(readSensor(cfg, undefined).value, null);
  const r = readSensor(cfg, { state: '21.44', attributes: { unit_of_measurement: '°C' } });
  assert.equal(r.value, 21.44);
  assert.equal(r.unit, '°C');
  assert.equal(readSensor(cfg, { state: 'finished' }).text, 'finished');
});

test('number formatting per language', () => {
  assert.equal(formatNumber(21.44, 1, 'de'), '21,4');
  assert.equal(formatNumber(21.44, 1, 'en'), '21.4');
  assert.equal(formatNumber(12345.6, 0, 'de'), '12.346');
  assert.equal(formatNumber(-0.04, 1, 'de'), '0,0');
  assert.equal(formatNumber(-3, 0, 'en'), '−3');
});

test('weather: condition, temperature and unavailable handling', () => {
  assert.deepEqual(normalizeWeather({ state: 'rainy', attributes: { temperature: 4.5, temperature_unit: '°C' } }), { available: true, condition: 'rainy', temperature: 4.5, unit: '°C', forecast: [] });
  assert.equal(normalizeWeather({ state: 'unavailable' }).available, false);
  assert.equal(normalizeWeather({ state: 'tornado' }).condition, 'exceptional');
  assert.equal(normalizeWeather({ state: 'sunny', attributes: { temperature: 'hot' } }).temperature, null);
  assert.equal(weatherIcon('pouring'), 'rain');
  assert.equal(weatherIcon(null), 'unknown');
});

test('profiles: night windows, modes and filters', () => {
  const flur = settings.displays.flur;
  assert.equal(isNight(flur, Date.parse('2026-12-01T23:00:00+01:00'), TZ), true);
  assert.equal(isNight(flur, Date.parse('2026-12-02T06:29:00+01:00'), TZ), true);
  assert.equal(isNight(flur, Date.parse('2026-12-02T06:30:00+01:00'), TZ), false);
  assert.equal(isNight({ ...flur, night: null }, Date.parse('2026-12-01T23:00:00+01:00'), TZ), false);
  assert.equal(resolveMode(flur, 'week'), 'week');
  assert.equal(resolveMode({ ...flur, allowedModes: ['month', 'standby'] }, 'week'), 'month');
  assert.equal(resolveMode(flur, undefined), 'month');
  assert.equal(fallbackCalendarMode(settings.displays.kueche), 'month');
  assert.equal(fallbackCalendarMode({ ...flur, defaultMode: 'standby', allowedModes: ['standby'] }), null);
  assert.deepEqual(visibleCalendars(flur, ['waste', 'unknown']), ['person_a', 'person_b', 'family']);
});

test('i18n formats dates without client Intl', () => {
  const en = createI18n('en');
  assert.equal(i18n.longDate('2026-12-01'), 'Dienstag, 1. Dezember 2026');
  assert.equal(en.longDate('2026-12-01'), 'Tuesday, 1 December 2026');
  assert.equal(i18n.monthTitle(2027, 3), 'März 2027');
  assert.deepEqual(i18n.weekTitle('2026-12-28', '2027-01-03'), { title: 'KW 53', range: '28. Dez. – 3. Jan. 2027' });
  assert.equal(i18n.t('event.more', { count: 3 }), '+3');
  assert.equal(i18n.t('missing.key'), 'missing.key');
});

test('forecast: local days, validation, bounds and limit', async () => {
  const { normalizeForecast } = await import('../../src/domain/weather.js');
  const raw = [
    { datetime: '2026-11-30T11:00:00+00:00', condition: 'sunny', temperature: 1, templow: 0 },
    { datetime: '2026-12-01T23:30:00+00:00', condition: 'rainy', temperature: 6.4, templow: 1.2, precipitation_probability: 140 },
    { datetime: '2026-12-01T11:00:00+00:00', condition: 'tornado', temperature: 'hot' },
    { datetime: 'nonsense', condition: 'sunny' },
    null,
    { datetime: '2026-12-03', condition: 'snowy', temperature: -2, templow: -8, precipitation_probability: 30 },
  ];
  const days = normalizeForecast(raw, 'Europe/Berlin', '2026-12-01', 3);
  assert.deepEqual(days.map((d) => d.day), ['2026-12-01', '2026-12-02', '2026-12-03'], '23:30 UTC is the next local day');
  assert.equal(days[0].condition, 'exceptional');
  assert.equal(days[0].high, null);
  assert.equal(days[1].precipitation, 100);
  assert.equal(normalizeForecast(raw, 'Europe/Berlin', '2026-12-01', 1).length, 1);
  assert.deepEqual(normalizeForecast('x', 'Europe/Berlin', '2026-12-01', 3), []);
  assert.deepEqual(normalizeForecast(raw, 'Europe/Berlin', '2026-12-01', 0), []);
});
