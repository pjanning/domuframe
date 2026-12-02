// Regression tests for the security review of 2026-12-02 (ADR 0014).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createMockHa } from '../../src/adapters/mock-ha.js';
import { createLogger } from '../../src/lib/log.js';
import { createEnrolment, COOKIE_NAME } from '../../src/services/enrolment.js';
import { createActionExecutor, createActionState } from '../../src/services/action-executor.js';
import { createAuditLog } from '../../src/services/audit.js';
import { createCache } from '../../src/services/cache.js';
import { exampleSettings, startApp } from '../helpers.js';

const logger = createLogger({ level: 'silent' });
const TOGGLE = { id: 'test', type: 'toggle', label: 'Test', entity: 'input_boolean.domuframe_test', cooldownSeconds: 0 };

/** @param {(d: any) => void} [mutate] */
function executorSetup(mutate) {
  const settings = exampleSettings((d) => {
    d.homeAssistant.mode = 'supervisor';
    d.actions = [TOGGLE, { ...TOGGLE, id: 'confirm', confirm: true }];
    d.displays.flur.actions = ['test', 'confirm'];
    mutate?.(d);
  });
  let calls = 0;
  /** @type {() => void} */
  let release = () => {};
  const adapter = {
    ...createMockHa({ timeZone: 'Europe/Berlin' }),
    callService: () => { calls += 1; return new Promise((r) => { release = () => r(undefined); }); },
  };
  const cache = createCache();
  cache.putState('input_boolean.domuframe_test', { state: 'off' }, Date.now());
  const audit = createAuditLog({ file: null, clock: { now: Date.now }, logger });
  const state = createActionState();
  const make = () => createActionExecutor({ settings, adapter, cache, clock: { now: Date.now }, audit, timeoutMs: 5000, refresh: () => {}, state });
  return { make, audit, calls: () => calls, release: () => release(), state };
}

const base = { displayId: 'flur', actionId: 'test', desired: true, challenge: undefined, deviceId: 'd_aaaaaaaaaaaa', transportSecure: false };

describe('M2: writes over plain HTTP need secure transport or explicit opt-in', () => {
  test('live data without opt-in is refused and audited', async () => {
    const { make, audit, calls } = executorSetup();
    const result = await make().execute({ ...base, requestId: 'http-req-0001' });
    assert.deepEqual(result, { status: 403, code: 'insecure_transport' });
    assert.equal(calls(), 0);
    assert.equal(audit.recent()[0].outcome, 'insecure_transport');
  });

  test('TLS through a trusted proxy is accepted; the header alone is not', () => {
    const { make } = executorSetup((d) => { d.server.trustedProxies = ['172.30.33.5']; });
    const executor = make();
    assert.equal(executor.secureTransport('172.30.33.5', 'https'), true);
    assert.equal(executor.secureTransport('192.168.1.50', 'https'), false, 'untrusted source');
    assert.equal(executor.secureTransport('172.30.33.5', 'http'), false);
  });

  test('explicit per-display opt-in allows plain HTTP; mock data needs none', async () => {
    const optIn = executorSetup((d) => { d.displays.flur.actionsOverHttp = true; });
    const pending = optIn.make().execute({ ...base, requestId: 'optin-req-001' });
    await new Promise((r) => setImmediate(r));
    assert.equal(optIn.calls(), 1);
    optIn.release();
    assert.equal((await pending).status, 202);
    const mock = executorSetup((d) => { d.homeAssistant.mode = 'mock'; });
    const p2 = mock.make().execute({ ...base, requestId: 'mock-req-0001' });
    await new Promise((r) => setImmediate(r));
    mock.release();
    assert.equal((await p2).status, 202);
  });

  test('schema validates trustedProxies and actionsOverHttp', async () => {
    const { validateSettings } = await import('../../src/config/schema.js');
    const bad = validateSettings({ version: 1, server: { trustedProxies: ['not-an-ip'] }, displays: { a: { actionsOverHttp: 'yes' } } });
    assert.equal(bad.ok, false);
    if (!bad.ok) {
      const paths = bad.errors.map((e) => e.path);
      assert.ok(paths.includes('server.trustedProxies[0]'));
      assert.ok(paths.includes('displays.a.actionsOverHttp'));
    }
  });
});

describe('L1: concurrent duplicate request IDs execute once', () => {
  test('the second request waits and reports duplicate', async () => {
    const { make, calls, release } = executorSetup((d) => { d.displays.flur.actionsOverHttp = true; });
    const executor = make();
    const first = executor.execute({ ...base, requestId: 'same-req-0001' });
    const second = executor.execute({ ...base, requestId: 'same-req-0001' });
    await new Promise((r) => setImmediate(r));
    release();
    const [a, b] = await Promise.all([first, second]);
    assert.equal(calls(), 1);
    assert.equal(a.status, 202);
    assert.deepEqual(b, { status: 200, code: 'duplicate' });
  });
});

describe('L3 and L5: device-bound challenges; state survives configuration changes', () => {
  test('a challenge of one device cannot be used by another', () => {
    const { make } = executorSetup((d) => { d.displays.flur.actionsOverHttp = true; });
    const executor = make();
    const issued = executor.challenge({ displayId: 'flur', actionId: 'confirm', deviceId: 'd_aaaaaaaaaaaa', transportSecure: false });
    assert.ok(issued.ok);
    return executor.execute({ ...base, actionId: 'confirm', deviceId: 'd_bbbbbbbbbbbb', requestId: 'other-dev-001', challenge: issued.ok ? issued.challenge : '' })
      .then((r) => assert.deepEqual(r, { status: 428, code: 'confirmation_required' }));
  });

  test('replay protection holds across a rebuilt executor', async () => {
    const { make, calls, release } = executorSetup((d) => { d.displays.flur.actionsOverHttp = true; });
    const pending = make().execute({ ...base, requestId: 'apply-req-001' });
    await new Promise((r) => setImmediate(r));
    release();
    await pending;
    const again = await make().execute({ ...base, requestId: 'apply-req-001' });
    assert.deepEqual(again, { status: 200, code: 'duplicate' });
    assert.equal(calls(), 1);
  });
});

describe('L4: gate rejections are audited', () => {
  test('missing request header and missing enrolment appear in the action log', async () => {
    const settings = exampleSettings((d) => {
      d.homeAssistant.mode = 'supervisor';
      d.actions = [TOGGLE];
      d.displays.flur.actions = ['test'];
    });
    const ctx = await startApp({ config: { ok: true, settings, migratedFrom: null }, adapter: createMockHa({ timeZone: 'Europe/Berlin' }) });
    try {
      await ctx.display('/api/v1/displays/flur/actions/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      await ctx.display('/api/v1/displays/flur/actions/test', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DomuFrame-Request': '1' }, body: '{}' });
      const { entries } = await (await ctx.admin('/api/v1/admin/audit')).json();
      const outcomes = entries.map((/** @type {any} */ e) => e.outcome);
      assert.ok(outcomes.includes('rejected_csrf'));
      assert.ok(outcomes.includes('rejected_enrolment_required'));
    } finally {
      await ctx.stop();
    }
  });
});

describe('M1: device store recovers from a failed write', () => {
  test('a failed write does not block later writes; revocation persists', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'domuframe-m1-'));
    {
      const file = path.join(dir, 'store', 'displays.json');
      const enrolment = createEnrolment({ file, clock: { now: Date.now }, logger, displayIds: () => ['flur'] });
      const first = await enrolment.redeem(enrolment.createCode('flur').code, 'A');
      assert.ok(first.ok);
      // Make the next write fail: replace the directory with a file.
      rmSync(path.join(dir, 'store'), { recursive: true });
      writeFileSync(path.join(dir, 'store'), 'blocker');
      await assert.rejects(enrolment.redeem(enrolment.createCode('flur').code, 'B'), 'redeem reports the write failure');
      assert.equal(enrolment.list().devices.length, 1, 'a device that was not stored is not active');
    }
    try {
      const file = path.join(dir, 'store2', 'displays.json');
      mkdirSync(path.join(dir, 'store2'));
      const enrolment = createEnrolment({ file, clock: { now: Date.now }, logger, displayIds: () => ['flur'] });
      const a = await enrolment.redeem(enrolment.createCode('flur').code, 'A');
      assert.ok(a.ok);
      if (!a.ok) return;
      rmSync(path.join(dir, 'store2'), { recursive: true });
      writeFileSync(path.join(dir, 'store2'), 'blocker');
      await assert.rejects(enrolment.revoke(a.device.id), 'revoke reports the failed write');
      assert.equal(enrolment.verify(`${COOKIE_NAME}=${a.cookieValue}`, 'flur').ok, false, 'revoked in memory anyway');
      rmSync(path.join(dir, 'store2'));
      mkdirSync(path.join(dir, 'store2'));
      const b = await enrolment.redeem(enrolment.createCode('flur').code, 'B');
      assert.ok(b.ok, 'queue recovered');
      const stored = JSON.parse(readFileSync(file, 'utf8'));
      assert.deepEqual(stored.devices.map((/** @type {any} */ d) => d.label), ['B'], 'revocation persisted with the next write');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('L7: development admin listener rejects foreign Host headers', () => {
  test('DNS rebinding host names get 403 on loopback', async () => {
    const ctx = await startApp();
    try {
      assert.equal((await ctx.admin('/healthz')).status, 200);
      const http = await import('node:http');
      const status = await new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: ctx.ports.adminPort, path: '/api/v1/admin/status', headers: { Host: 'attacker.example:8099' } }, (res) => {
          res.resume();
          resolve(res.statusCode);
        });
        req.on('error', reject);
        req.end();
      });
      assert.equal(status, 403);
    } finally {
      await ctx.stop();
    }
  });
});
