// HA REST adapter against a simulated Home Assistant HTTP server.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHaClient } from '../../src/adapters/ha-client.js';
import { AdapterError } from '../../src/adapters/errors.js';
import { withTimeout } from '../../src/services/poller.js';
import { exampleSettings, startApp } from '../helpers.js';

const TOKEN = 'test-token-0123456789-not-a-secret';

/**
 * Minimal fake HA. `routes` maps "path" (without /api prefix, without query)
 * to a handler; requests are recorded.
 */
function fakeHa() {
  /** @type {Array<{path: string, auth: string | undefined, method: string | undefined, body: string, type: string | undefined}>} */
  const requests = [];
  /** @type {Record<string, (req: http.IncomingMessage, res: http.ServerResponse) => void>} */
  const routes = {};
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      requests.push({ path: `${url.pathname}${url.search}`, auth: req.headers.authorization, method: req.method, body, type: req.headers['content-type'] });
      const handler = routes[url.pathname.replace(/^\/api/, '')];
      if (handler) return handler(req, res);
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{"message":"Entity not found."}');
    });
  });
  /** @param {unknown} body */
  const json = (body, status = 200) => (/** @type {http.IncomingMessage} */ _req, /** @type {http.ServerResponse} */ res) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  return {
    server,
    requests,
    routes,
    json,
    async start() {
      await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
      const address = /** @type {import('node:net').AddressInfo} */ (server.address());
      return `http://127.0.0.1:${address.port}/api`;
    },
    stop: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r(undefined)); }),
  };
}

const STATES = [
  { entity_id: 'weather.home', state: 'rainy', attributes: { temperature: 4, temperature_unit: '°C', friendly_name: 'Home' } },
  { entity_id: 'sensor.pv_leistung', state: '2.5', attributes: { unit_of_measurement: 'kW', friendly_name: 'PV power' } },
  { entity_id: 'light.kitchen', state: 'on', attributes: { friendly_name: 'Kitchen' } },
];

describe('HA REST client', () => {
  const ha = fakeHa();
  /** @type {ReturnType<typeof createHaClient>} */
  let client;
  before(async () => {
    const baseUrl = await ha.start();
    client = createHaClient({ baseUrl, token: TOKEN });
    ha.routes['/calendars'] = ha.json([{ entity_id: 'calendar.familie', name: 'Familie' }, { entity_id: 'bad id', name: 'x' }]);
    ha.routes['/calendars/calendar.familie'] = ha.json([{ summary: 'Event', start: { date: '2026-12-02' }, end: { date: '2026-12-03' } }]);
    ha.routes['/states/sensor.pv_leistung'] = ha.json(STATES[1]);
    ha.routes['/states'] = ha.json(STATES);
    ha.routes['/states/sensor.status401'] = ha.json({ message: 'no' }, 401);
    ha.routes['/states/sensor.status403'] = ha.json({ message: 'no' }, 403);
    ha.routes['/states/sensor.status429'] = ha.json({ message: 'slow down' }, 429);
    ha.routes['/states/sensor.status500'] = ha.json({ message: 'boom' }, 500);
    ha.routes['/states/sensor.redirect'] = (_req, res) => { res.writeHead(302, { Location: 'http://attacker.invalid/steal' }); res.end(); };
    ha.routes['/states/sensor.html'] = (_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html>'); };
    ha.routes['/states/sensor.badjson'] = (_req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{oops'); };
    ha.routes['/states/sensor.notstate'] = ha.json({ foo: 1 });
    ha.routes['/states/sensor.huge'] = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(`{"state":"${'x'.repeat(5 * 1024 * 1024)}"}`);
    };
    ha.routes['/states/sensor.hang'] = () => { /* never responds */ };
  });
  after(() => ha.stop());

  test('sends the bearer token and reads calendars, events and states', async () => {
    const calendars = await client.listCalendars();
    assert.deepEqual(calendars, [{ entity_id: 'calendar.familie', name: 'Familie' }], 'invalid entity ids are dropped');
    const events = await client.getCalendarEvents('calendar.familie', '2026-12-01T00:00:00+01:00', '2027-01-01T00:00:00+01:00');
    assert.equal(events.length, 1);
    const last = ha.requests.at(-1);
    assert.equal(last?.auth, `Bearer ${TOKEN}`);
    assert.equal(last?.method, 'GET');
    assert.equal(last?.path, '/api/calendars/calendar.familie?start=2026-12-01T00%3A00%3A00%2B01%3A00&end=2027-01-01T00%3A00%3A00%2B01%3A00');
    assert.equal((await client.getState('sensor.pv_leistung')).state, '2.5');
    assert.equal((await client.listStates()).length, 3);
  });

  for (const [entity, code] of [['sensor.status401', 'unauthorized'], ['sensor.status403', 'forbidden'], ['sensor.status429', 'rate_limited'],
    ['sensor.status500', 'server_error'], ['sensor.missing', 'not_found'], ['sensor.html', 'bad_response'], ['sensor.badjson', 'bad_response'],
    ['sensor.notstate', 'bad_response'], ['sensor.huge', 'bad_response']]) {
    test(`${entity} maps to ${code} without leaking the token`, async () => {
      await assert.rejects(client.getState(entity), (err) => {
        assert.ok(err instanceof AdapterError);
        assert.equal(err.code, code);
        assert.equal(err.message.includes(TOKEN), false);
        return true;
      });
    });
  }

  test('redirects are not followed', async () => {
    const before = ha.requests.length;
    await assert.rejects(client.getState('sensor.redirect'), (err) => err instanceof AdapterError && err.code === 'bad_response');
    assert.equal(ha.requests.length, before + 1);
  });

  test('hanging requests time out', async () => {
    await assert.rejects(withTimeout((signal) => client.getState('sensor.hang', { signal }), 200), (err) => err instanceof AdapterError && err.code === 'timeout');
  });

  test('invalid entity ids never reach Home Assistant', async () => {
    const before = ha.requests.length;
    await assert.rejects(client.getState('../config'), AdapterError);
    await assert.rejects(client.getState('sensor.x/../../config'), AdapterError);
    await assert.rejects(client.getCalendarEvents('sensor.x', 'a', 'b'), AdapterError);
    assert.equal(ha.requests.length, before);
  });

  test('network failures map to network', async () => {
    const dead = createHaClient({ baseUrl: 'http://127.0.0.1:1/api', token: TOKEN });
    await assert.rejects(dead.getState('sensor.x'), (err) => err instanceof AdapterError && err.code === 'network');
  });

  test('unsafe base URLs and missing tokens are rejected', () => {
    assert.throws(() => createHaClient({ baseUrl: 'file:///etc', token: TOKEN }));
    assert.throws(() => createHaClient({ baseUrl: 'http://user:pw@ha.local/api', token: TOKEN }));
    assert.throws(() => createHaClient({ baseUrl: 'http://ha.local/api?x=1', token: TOKEN }));
    assert.throws(() => createHaClient({ baseUrl: 'http://ha.local/api', token: '' }));
  });
});

describe('app with live Home Assistant data', () => {
  const ha = fakeHa();
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let ctx;
  before(async () => {
    const baseUrl = await ha.start();
    ha.routes['/calendars'] = ha.json([{ entity_id: 'calendar.familie', name: 'Familie' }]);
    for (const cal of ['person_a', 'person_b', 'familie', 'abfall']) {
      ha.routes[`/calendars/calendar.${cal}`] = ha.json([{ summary: `Live ${cal}`, uid: cal, start: { dateTime: '2026-12-02T10:00:00+01:00' }, end: { dateTime: '2026-12-02T11:00:00+01:00' } }]);
    }
    for (const s of STATES) ha.routes[`/states/${s.entity_id}`] = ha.json(s);
    ha.routes['/states'] = ha.json(STATES);
    ha.routes['/services/weather/get_forecasts'] = ha.json({ changed_states: [], service_response: { 'weather.home': { forecast: [
      { datetime: '2026-12-01T11:00:00+00:00', condition: 'rainy', temperature: 7, templow: 1, precipitation_probability: 80 },
      { datetime: '2026-12-02T11:00:00+00:00', condition: 'sunny', temperature: 5, templow: -2 },
    ] } } });
    const settings = exampleSettings((d) => { d.homeAssistant.mode = 'standalone'; });
    ctx = await startApp({ config: { ok: true, settings, migratedFrom: null }, ha: { kind: 'standalone', baseUrl, token: TOKEN } });
  });
  after(async () => {
    await ctx.stop();
    await ha.stop();
  });

  test('polls Home Assistant once per entity', () => {
    const calendarRequests = ha.requests.filter((r) => r.path.startsWith('/api/calendars/'));
    assert.equal(calendarRequests.length, 4);
    assert.ok(ha.requests.every((r) => r.auth === `Bearer ${TOKEN}`));
    const posts = ha.requests.filter((r) => r.method !== 'GET');
    assert.deepEqual(posts.map((r) => [r.method, r.path, r.type, r.body]), [
      ['POST', '/api/services/weather/get_forecasts?return_response', 'application/json', '{"entity_id":"weather.home","type":"daily"}'],
    ], 'the only non-GET request is the read-only forecast (ADR 0009)');
  });

  test('forecast is polled without errors', async () => {
    const status = await (await ctx.admin('/api/v1/admin/status')).json();
    assert.equal(status.polling.find((/** @type {any} */ j) => j.name === 'weather').lastError, null);
  });

  test('displays fail closed without enrolment (ADR 0004)', async () => {
    const snap = await ctx.display('/api/v1/displays/flur/snapshot');
    assert.equal(snap.status, 401);
    assert.equal((await snap.json()).error.code, 'enrolment_required');
    assert.equal((await ctx.display('/display/flur')).status, 401);
    assert.equal((await ctx.display('/api/v1/displays/flur/view')).status, 401);
  });

  test('admin sees live polling state and can search entities', async () => {
    const status = await (await ctx.admin('/api/v1/admin/status')).json();
    assert.equal(status.dataSource, 'standalone');
    assert.equal(status.displayAccess, 'enrolled');
    assert.deepEqual(status.polling.map((/** @type {any} */ j) => j.name), ['calendars', 'sensors', 'weather']);
    const res = await ctx.admin('/api/v1/admin/entities?domain=sensor&q=pv');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.json();
    assert.deepEqual(body.results, [{ entity_id: 'sensor.pv_leistung', name: 'PV power', domain: 'sensor', unit: 'kW' }]);
    const calendars = await (await ctx.admin('/api/v1/admin/entities?domain=calendar')).json();
    assert.deepEqual(calendars.results.map((/** @type {any} */ e) => e.entity_id), ['calendar.familie']);
    assert.equal((await ctx.admin('/api/v1/admin/entities?domain=Bad!')).status, 400);
  });

  test('entity search is cached and never exposed on the display port', async () => {
    const before = ha.requests.filter((r) => r.path === '/api/states').length;
    await ctx.admin('/api/v1/admin/entities?q=kitchen');
    await ctx.admin('/api/v1/admin/entities?q=home');
    assert.equal(ha.requests.filter((r) => r.path === '/api/states').length, before);
    assert.equal((await ctx.display('/api/v1/admin/entities')).status, 404);
  });
});

describe('entity search matching', () => {
  test('word-based search finds entities by id fragments and names, exact match first', async () => {
    const { createEntityDirectory } = await import('../../src/services/entities.js');
    const states = [
      { entity_id: 'sensor.total_dc_power', state: '1', attributes: { friendly_name: 'PV DC Power', unit_of_measurement: 'W' } },
      { entity_id: 'sensor.pv_power_dc', state: '1', attributes: { friendly_name: 'PV Power total', unit_of_measurement: 'W' } },
      { entity_id: 'sensor.lumi_lumi_weather_temperature_2', state: '3', attributes: { friendly_name: 'Temperature', unit_of_measurement: '°C' } },
      { entity_id: 'sensor.lumi_lumi_weather_temperature', state: '3', attributes: { friendly_name: 'Temperature' } },
    ];
    const adapter = { listCalendars: async () => [], listStates: async () => states };
    const dir = createEntityDirectory({ adapter: /** @type {any} */ (adapter), clock: { now: () => 0 }, timeoutMs: 1000 });
    const ids = async (/** @type {string} */ q) => {
      const r = await dir.search({ q });
      return r.ok ? r.results.map((e) => e.entity_id) : r.error;
    };
    assert.deepEqual(await ids('pv_power_dc'), ['sensor.pv_power_dc', 'sensor.total_dc_power'], 'exact id first, name matches after');
    assert.deepEqual(await ids('pv dc power'), ['sensor.pv_power_dc', 'sensor.total_dc_power']);
    assert.deepEqual(await ids('sensor.lumi_lumi_weather_temperature_2'), ['sensor.lumi_lumi_weather_temperature_2']);
    assert.deepEqual(await ids('lumi temperature'), ['sensor.lumi_lumi_weather_temperature', 'sensor.lumi_lumi_weather_temperature_2']);
  });
});
