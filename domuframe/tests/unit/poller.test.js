import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdapterError } from '../../src/adapters/errors.js';
import { createMockHa } from '../../src/adapters/mock-ha.js';
import { createLogger } from '../../src/lib/log.js';
import { createCache } from '../../src/services/cache.js';
import { createLimiter, createPoller, MAX_BACKOFF_MS, ON_DEMAND_PER_MINUTE, withTimeout } from '../../src/services/poller.js';
import { addDays } from '../../src/lib/time.js';
import { exampleSettings } from '../helpers.js';

const logger = createLogger({ level: 'silent' });
const NOW = Date.parse('2026-12-01T12:00:00+01:00');

/**
 * @param {Partial<import('../../src/adapters/mock-ha.js').HaAdapter>} overrides
 */
function fakeAdapter(overrides = {}) {
  const mock = createMockHa({ timeZone: 'Europe/Berlin' });
  return { ...mock, ...overrides };
}

/**
 * @param {any} adapter
 * @param {(d: any) => void} [mutate]
 */
function setup(adapter, mutate) {
  const settings = exampleSettings(mutate);
  const cache = createCache();
  let now = NOW;
  const clock = { now: () => now };
  const poller = createPoller({ settings, adapter, cache, clock, logger, random: () => 0.5 });
  return { settings, cache, poller, setNow: (/** @type {number} */ t) => { now = t; } };
}

test('limiter never exceeds its concurrency', async () => {
  const limit = createLimiter(2);
  let active = 0;
  let peak = 0;
  const task = () => limit(async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active -= 1;
  });
  await Promise.all(Array.from({ length: 8 }, task));
  assert.equal(peak, 2);
});

test('withTimeout rejects with timeout even if the task ignores the signal', async () => {
  await assert.rejects(withTimeout(() => new Promise(() => {}), 20), (err) => err instanceof AdapterError && err.code === 'timeout');
  assert.equal(await withTimeout(async () => 7, 50), 7);
});

test('one calendar request per entity and window, independent of display count', async () => {
  const adapter = createMockHa({ timeZone: 'Europe/Berlin' });
  const { poller } = setup(adapter);
  await poller.runNow('calendars');
  assert.equal(adapter.calls.events, 4, 'four configured calendar entities');
  // Navigation inside the window needs no further request.
  await poller.ensureCalendarRange('2026-12-01', '2026-12-08');
  assert.equal(adapter.calls.events, 4);
});

test('shared entities are fetched once for several calendars', async () => {
  const adapter = createMockHa({ timeZone: 'Europe/Berlin' });
  const { poller, cache } = setup(adapter, (d) => {
    d.calendars.push({ id: 'family_copy', entity: 'calendar.familie', label: 'Kopie', color: '#ffffff' });
  });
  await poller.runNow('calendars');
  assert.equal(adapter.calls.events, 4);
  assert.ok(cache.calendarEvents('family_copy', '2026-12-01', '2026-12-31').events.length > 0);
});

test('on-demand ranges are fetched once, deduplicated in flight, and cached', async () => {
  const adapter = createMockHa({ timeZone: 'Europe/Berlin', latencyMs: 10 });
  const { poller, cache } = setup(adapter);
  await poller.runNow('calendars');
  const before = adapter.calls.events;
  await Promise.all([poller.ensureCalendarRange('2027-05-31', '2027-07-05'), poller.ensureCalendarRange('2027-05-31', '2027-07-05')]);
  assert.equal(adapter.calls.events - before, 4);
  await poller.ensureCalendarRange('2027-05-31', '2027-07-05');
  assert.equal(adapter.calls.events - before, 4);
  assert.equal(cache.calendarEvents('family', '2027-06-01', '2027-06-30').complete, true);
});

test('on-demand fetches are rate limited', async () => {
  const adapter = createMockHa({ timeZone: 'Europe/Berlin' });
  const { poller } = setup(adapter, (d) => { d.calendars = d.calendars.slice(0, 1); d.displays = { a: { calendars: ['person_a'] } }; d.alerts = []; });
  for (let i = 0; i < ON_DEMAND_PER_MINUTE + 5; i += 1) {
    const from = addDays('2027-03-01', i * 2);
    await poller.ensureCalendarRange(from, addDays(from, 1));
  }
  assert.equal(adapter.calls.events, ON_DEMAND_PER_MINUTE);
});

test('failures keep last good data, mark errors and back off', async () => {
  let fail = false;
  const adapter = fakeAdapter({
    async getState(entity, opts) {
      if (fail) throw new AdapterError('server_error');
      return createMockHa({ timeZone: 'Europe/Berlin' }).getState(entity, opts);
    },
  });
  const { poller, cache } = setup(adapter);
  await poller.runNow('sensors');
  const good = cache.states.get('sensor.batterie_soc');
  assert.equal(good?.value?.state, '76');
  fail = true;
  await poller.runNow('sensors');
  const after = cache.states.get('sensor.batterie_soc');
  assert.equal(after?.value?.state, '76', 'last good value kept');
  assert.equal(after?.error, 'server_error');
  const job = poller.status().find((j) => j.name === 'sensors');
  assert.equal(job?.consecutiveFailures, 1);
  assert.equal(job?.lastError, 'server_error');
  assert.ok(MAX_BACKOFF_MS === 300000);
});

test('unknown entities are recorded as not_found without crashing', async () => {
  const { poller, cache } = setup(createMockHa({ timeZone: 'Europe/Berlin' }), (d) => {
    d.sensors.push({ id: 'ghost', entity: 'sensor.does_not_exist', label: 'Ghost' });
  });
  await poller.runNow('sensors');
  assert.equal(cache.states.get('sensor.does_not_exist')?.error, 'not_found');
});

test('jobs never overlap', async () => {
  let calls = 0;
  /** @type {() => void} */
  let release = () => {};
  const adapter = fakeAdapter({
    async getState() {
      calls += 1;
      await new Promise((r) => { release = () => r(undefined); });
      return { state: '1' };
    },
  });
  const { poller } = setup(adapter, (d) => { d.sensors = d.sensors.slice(0, 1); d.alerts = []; d.displays = { a: {} }; });
  const first = poller.runNow('sensors');
  await new Promise((r) => setImmediate(r));
  await poller.runNow('sensors');
  assert.equal(calls, 1);
  release();
  await first;
});

test('timeouts abort hanging requests and count as failures', async () => {
  const adapter = fakeAdapter({ getState: () => new Promise(() => {}) });
  const { poller, cache } = setup(adapter, (d) => {
    d.homeAssistant.requestTimeoutSeconds = 1;
    d.sensors = d.sensors.slice(0, 1);
    d.alerts = [];
    d.displays = { a: {} };
  });
  await poller.runNow('sensors');
  assert.equal(cache.states.get('sensor.wohnzimmer_temperatur')?.error, 'timeout');
});

test('cache version only changes when data changes', async () => {
  const { poller, cache } = setup(createMockHa({ timeZone: 'Europe/Berlin' }));
  await poller.runNow('calendars');
  await poller.runNow('sensors');
  const v = cache.version;
  await poller.runNow('calendars');
  await poller.runNow('sensors');
  assert.equal(cache.version, v);
});

test('stop prevents further runs', async () => {
  const adapter = createMockHa({ timeZone: 'Europe/Berlin' });
  const { poller } = setup(adapter);
  poller.stop();
  await poller.runNow('calendars');
  assert.equal(adapter.calls.events, 0);
});
