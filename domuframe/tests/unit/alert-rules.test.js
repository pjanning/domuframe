// Minimum duration, hysteresis and combined alert rules over time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAlerts } from '../../src/domain/alerts.js';
import { createAlertTracker } from '../../src/services/alert-tracker.js';
import { validateSettings } from '../../src/config/schema.js';
import { createI18n } from '../../src/i18n.js';

const i18n = createI18n('de');
const T0 = Date.parse('2026-12-02T12:00:00+01:00');

/**
 * @param {unknown[]} alerts
 */
function rules(alerts) {
  const result = validateSettings({ version: 1, alerts, displays: { a: {} } });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value.alerts;
}

/**
 * Simulates sensor polls: poll() stores a state and updates the tracker
 * like the poller does after each sensor cycle.
 * @param {ReturnType<typeof rules>} alerts
 */
function simulation(alerts) {
  let now = T0;
  /** @type {Map<string, any>} */
  const states = new Map();
  const tracker = createAlertTracker({ alerts, states, clock: { now: () => now } });
  return {
    /**
     * @param {string} entity
     * @param {string} state
     * @param {string} [unit]
     * @param {number} [atMs]
     */
    poll(entity, state, unit, atMs = now) {
      now = atMs;
      states.set(entity, { value: { state, attributes: unit ? { unit_of_measurement: unit } : {} }, fetchedAt: now, error: null });
      tracker.update();
    },
    /** @param {number} [atMs] */
    cards(atMs = now) {
      now = atMs;
      return evaluateAlerts(alerts, {
        nowMs: now, timeZone: 'Europe/Berlin', eventsByCalendar: new Map(), calendarFetchedAt: () => null, states, t: i18n.t, tracked: tracker.get,
      }).map((c) => c.id);
    },
    tracker,
  };
}

test('forSeconds: shown only after the condition held continuously', () => {
  const sim = simulation(rules([{ id: 'export', type: 'numeric_threshold', entity: 'sensor.export', above: 2000, unit: 'W', title: 'Einspeisung', forSeconds: 600 }]));
  sim.poll('sensor.export', '2500', 'W', T0);
  assert.deepEqual(sim.cards(T0 + 5 * 60000), [], 'not yet 10 minutes');
  sim.poll('sensor.export', '2400', 'W', T0 + 5 * 60000);
  sim.poll('sensor.export', '2600', 'W', T0 + 10 * 60000);
  assert.deepEqual(sim.cards(), ['export']);
  sim.poll('sensor.export', '1500', 'W', T0 + 11 * 60000);
  assert.deepEqual(sim.cards(), [], 'drops below the threshold');
  sim.poll('sensor.export', '2500', 'W', T0 + 12 * 60000);
  assert.deepEqual(sim.cards(T0 + 13 * 60000), [], 'duration restarts after an interruption');
});

test('hysteresis: an active alert clears only below threshold minus hysteresis', () => {
  const sim = simulation(rules([{ id: 'export', type: 'numeric_threshold', entity: 'sensor.export', above: 2000, unit: 'W', title: 'x', hysteresis: 200 }]));
  sim.poll('sensor.export', '1950', 'W');
  assert.deepEqual(sim.cards(), [], 'not active below the threshold');
  sim.poll('sensor.export', '2050', 'W');
  assert.deepEqual(sim.cards(), ['export']);
  sim.poll('sensor.export', '1850', 'W');
  assert.deepEqual(sim.cards(), ['export'], 'stays active inside the hysteresis band');
  sim.poll('sensor.export', '1790', 'W');
  assert.deepEqual(sim.cards(), [], 'clears below 1800');
  sim.poll('sensor.export', '1950', 'W');
  assert.deepEqual(sim.cards(), [], 'does not re-arm inside the band');
});

test('combined all/any with mixed equality and numeric conditions', () => {
  const alerts = rules([
    {
      id: 'washer_done', type: 'combined', match: 'all', title: 'Waschmaschine fertig', icon: 'washer', forSeconds: 120,
      conditions: [{ entity: 'sensor.washer_power', below: 5, unit: 'W' }, { entity: 'input_boolean.washer_was_running', value: 'on' }],
    },
    {
      id: 'any_open', type: 'combined', match: 'any', title: 'Fenster offen',
      conditions: [{ entity: 'binary_sensor.window_a', value: 'on' }, { entity: 'binary_sensor.window_b', value: 'on' }],
    },
  ]);
  const sim = simulation(alerts);
  sim.poll('sensor.washer_power', '2.1', 'W', T0);
  sim.poll('input_boolean.washer_was_running', 'off', undefined, T0);
  sim.poll('binary_sensor.window_a', 'off', undefined, T0);
  sim.poll('binary_sensor.window_b', 'on', undefined, T0);
  assert.deepEqual(sim.cards(), ['any_open']);
  sim.poll('input_boolean.washer_was_running', 'on', undefined, T0 + 60000);
  assert.deepEqual(sim.cards(T0 + 2 * 60000), ['any_open'], 'combined all waits for forSeconds');
  sim.poll('sensor.washer_power', '1.9', 'W', T0 + 3 * 60000 + 1);
  assert.deepEqual(sim.cards().sort(), ['any_open', 'washer_done']);
});

test('stale or unavailable data never triggers and resets durations', () => {
  const sim = simulation(rules([{ id: 'state', type: 'entity_equals', entity: 'sensor.s', value: 'done', title: 'x', maxAgeSeconds: 60 }]));
  sim.poll('sensor.s', 'done');
  assert.deepEqual(sim.cards(), ['state']);
  assert.deepEqual(sim.cards(T0 + 120000), [], 'data older than maxAgeSeconds');
  sim.poll('sensor.s', 'unavailable', undefined, T0 + 130000);
  assert.equal(sim.tracker.get('state').since, null);
  const units = simulation(rules([{ id: 'u', type: 'combined', title: 'x', conditions: [{ entity: 'sensor.p', above: 1, unit: 'W' }] }]));
  units.poll('sensor.p', '5', 'kW');
  assert.deepEqual(units.cards(), [], 'unit mismatch never fires');
});

test('schema validation of the new rule options', () => {
  const bad = (/** @type {unknown} */ alert) => {
    const r = validateSettings({ version: 1, alerts: [alert], displays: { a: {} } });
    return r.ok ? [] : r.errors.map((e) => e.path);
  };
  assert.ok(bad({ id: 'x', type: 'combined', title: 't', conditions: [] }).includes('alerts[0].conditions'));
  assert.ok(bad({ id: 'x', type: 'combined', title: 't', conditions: [{ entity: 'sensor.a', above: 1 }] }).includes('alerts[0].conditions[0].unit'));
  assert.ok(bad({ id: 'x', type: 'combined', title: 't', conditions: [{ entity: 'sensor.a', value: 'on', above: 1, unit: 'W' }] }).includes('alerts[0].conditions[0]'));
  assert.ok(bad({ id: 'x', type: 'combined', title: 't', match: 'some', conditions: [{ entity: 'sensor.a', value: 'on' }] }).includes('alerts[0].match'));
  assert.ok(bad({ id: 'x', type: 'combined', conditions: [{ entity: 'sensor.a', value: 'on' }] }).includes('alerts[0].title'));
  assert.ok(bad({ id: 'x', type: 'entity_equals', entity: 'sensor.a', value: 'on', title: 't', forSeconds: -1 }).includes('alerts[0].forSeconds'));
  assert.ok(bad({ id: 'x', type: 'entity_equals', entity: 'sensor.a', value: 'on', title: 't', hysteresis: 2 }).includes('alerts[0].hysteresis'), 'hysteresis only for numeric_threshold');
  assert.ok(bad({ id: 'x', type: 'waste_tomorrow', calendar: 'w', forSeconds: 10 }).includes('alerts[0].forSeconds'), 'not for calendar rules');
  assert.deepEqual(bad({ id: 'x', type: 'combined', title: 't', conditions: [{ entity: 'sensor.a', value: 3 }] }), [], 'numeric value compared as text');
});
