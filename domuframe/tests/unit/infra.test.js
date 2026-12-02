import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../../src/http/router.js';
import { createRateLimiter } from '../../src/http/rate-limit.js';
import { etagMatches } from '../../src/http/respond.js';
import { normalizeAddress } from '../../src/http/server.js';
import { createLogger, formatFields } from '../../src/lib/log.js';
import { stableStringify } from '../../src/lib/hash.js';
import { createClock, resolveRuntime } from '../../src/runtime/env.js';
import { parseNavQuery } from '../../src/http/routes/display.js';
import { HttpError } from '../../src/http/errors.js';

test('router matches params, rejects bad params and reports allowed methods', () => {
  const router = createRouter();
  const handler = () => {};
  router.add('GET', '/display/:id', handler);
  const m = router.match('GET', '/display/flur');
  assert.ok(m && 'handler' in m);
  assert.deepEqual(m.params, { id: 'flur' });
  assert.ok(router.match('HEAD', '/display/flur'));
  assert.deepEqual(router.match('POST', '/display/flur'), { allow: ['GET'] });
  assert.equal(router.match('GET', '/display/a%2Fb'), null);
  assert.equal(router.match('GET', '/display/%E0%A4%A'), null);
  assert.equal(router.match('GET', '/display/flur/'), null);
  assert.equal(router.match('GET', '/other'), null);
});

test('rate limiter enforces burst and refills over time', () => {
  let t = 0;
  const limiter = createRateLimiter({ perMinute: 60, burst: 2, now: () => t });
  assert.equal(limiter.take('a').ok, true);
  assert.equal(limiter.take('a').ok, true);
  const denied = limiter.take('a');
  assert.equal(denied.ok, false);
  assert.ok(denied.retryAfterSeconds >= 1);
  assert.equal(limiter.take('b').ok, true, 'other clients unaffected');
  t += 1000;
  assert.equal(limiter.take('a').ok, true);
});

test('rate limiter memory is bounded', () => {
  const limiter = createRateLimiter({ perMinute: 60, burst: 1, maxClients: 2 });
  limiter.take('a');
  limiter.take('b');
  limiter.take('c');
  assert.equal(limiter.take('a').ok, true, 'evicted client starts fresh');
});

test('etag matching handles lists and weak validators', () => {
  const req = (/** @type {string} */ v) => /** @type {any} */ ({ headers: { 'if-none-match': v } });
  assert.equal(etagMatches(req('"abc"'), '"abc"'), true);
  assert.equal(etagMatches(req('W/"abc"'), '"abc"'), true);
  assert.equal(etagMatches(req('"x", "abc"'), '"abc"'), true);
  assert.equal(etagMatches(req('"x"'), '"abc"'), false);
  assert.equal(etagMatches(/** @type {any} */ ({ headers: {} }), '"abc"'), false);
});

test('address normalization strips IPv4-mapped prefixes', () => {
  assert.equal(normalizeAddress('::ffff:172.30.32.2'), '172.30.32.2');
  assert.equal(normalizeAddress('::1'), '::1');
  assert.equal(normalizeAddress(undefined), '');
});

test('logger redacts sensitive keys and respects levels', () => {
  assert.equal(formatFields({ token: 'abc', title: 'Dentist', path: '/x' }), 'token=[redacted] title=[redacted] path=/x');
  /** @type {string[]} */
  const lines = [];
  const logger = createLogger({ level: 'warn', write: (l) => lines.push(l) });
  logger.info('hidden');
  logger.warn('shown', { authorization: 'Bearer x' });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /WARN shown authorization=\[redacted\]/);
});

test('stable stringify sorts keys', () => {
  assert.equal(stableStringify({ b: 1, a: [{ d: 1, c: 2 }] }), '{"a":[{"c":2,"d":1}],"b":1}');
});

test('runtime: app mode is fixed and rejects development overrides', () => {
  const app = resolveRuntime({ SUPERVISOR_TOKEN: 'x' }, { cwd: '/' });
  assert.equal(app.runtime, 'app');
  assert.equal(app.settingsFile, '/config/settings.yaml');
  assert.equal(app.legacySettingsFile, '/data/settings.yaml');
  assert.equal(app.dataDir, '/data');
  assert.equal(app.adminAllow, 'supervisor');
  assert.equal(app.displayPort, 8090);
  assert.equal(JSON.stringify(app).includes('"x"'), false, 'token not stored');
  assert.throws(() => resolveRuntime({ SUPERVISOR_TOKEN: 'x', DOMUFRAME_ADMIN_ALLOW: 'any' }, { cwd: '/' }), /not allowed/);
  assert.throws(() => resolveRuntime({ SUPERVISOR_TOKEN: 'x', DOMUFRAME_FAKE_NOW: '2026-01-01T00:00:00Z' }, { cwd: '/' }), /not allowed/);
});

test('runtime: dev mode binds loopback by default', () => {
  const dev = resolveRuntime({}, { cwd: '/tmp' });
  assert.equal(dev.runtime, 'dev');
  assert.equal(dev.displayHost, '127.0.0.1');
  assert.equal(dev.adminHost, '127.0.0.1');
  assert.equal(dev.adminAllow, 'loopback');
  assert.throws(() => resolveRuntime({ DOMUFRAME_RUNTIME: 'app' }, { cwd: '/' }), /SUPERVISOR_TOKEN/);
  assert.throws(() => resolveRuntime({ DOMUFRAME_DISPLAY_PORT: '99999' }, { cwd: '/' }), /port/);
  assert.throws(() => resolveRuntime({ DOMUFRAME_ADMIN_ALLOW: 'lan' }, { cwd: '/' }), /ADMIN_ALLOW/);
  assert.throws(() => resolveRuntime({ DOMUFRAME_FAKE_NOW: 'yesterday' }, { cwd: '/' }), /FAKE_NOW/);
  assert.equal(resolveRuntime({ DOMUFRAME_ADMIN_ALLOW: 'any' }, { cwd: '/' }).adminHost, '0.0.0.0');
});

test('fake clock starts at the given instant and keeps running', () => {
  const clock = createClock(1000);
  assert.ok(clock.now() >= 1000 && clock.now() < 5000);
});

test('navigation query parsing is strict', () => {
  const url = (/** @type {string} */ q) => new URL(`http://x/display/a?${q}`);
  assert.deepEqual(parseNavQuery(url('month=2026-12&hide=a,b')), { month: '2026-12', week: undefined, day: undefined, hidden: ['a', 'b'], mode: undefined });
  assert.throws(() => parseNavQuery(url('month=1&month=2')), HttpError);
  assert.throws(() => parseNavQuery(url('hide=A B')), HttpError);
  assert.throws(() => parseNavQuery(url(`hide=${Array(21).fill('a').join(',')}`)), HttpError);
  assert.throws(() => parseNavQuery(url(`month=${'x'.repeat(401)}`)), HttpError);
});

test('Home Assistant credentials come only from the trusted environment', async () => {
  const { haCredentials } = await import('../../src/runtime/env.js');
  const app = resolveRuntime({ SUPERVISOR_TOKEN: 'abc' }, { cwd: '/' });
  assert.deepEqual(haCredentials({ SUPERVISOR_TOKEN: 'abc' }, app), { kind: 'supervisor', baseUrl: 'http://supervisor/core/api', token: 'abc' });
  assert.throws(() => resolveRuntime({ SUPERVISOR_TOKEN: 'abc', DOMUFRAME_HA_URL: 'http://evil' }, { cwd: '/' }), /not allowed/);
  const dev = resolveRuntime({}, { cwd: '/' });
  assert.equal(haCredentials({}, dev), null);
  assert.equal(haCredentials({ DOMUFRAME_HA_URL: 'http://ha.local:8123/' }, dev), null, 'token required');
  assert.deepEqual(haCredentials({ DOMUFRAME_HA_URL: 'http://ha.local:8123/', DOMUFRAME_HA_TOKEN: 't' }, dev), { kind: 'standalone', baseUrl: 'http://ha.local:8123/api', token: 't' });
});
