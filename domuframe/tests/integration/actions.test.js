// Action buttons (M4 security gate, ACTIONS.md): device auth, CSRF,
// cross-profile, replay, cooldown, confirmation, stale targets, timeouts,
// allowlist, audit.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createMockHa } from '../../src/adapters/mock-ha.js';
import { assertAllowedCall } from '../../src/adapters/ha-client.js';
import { AdapterError } from '../../src/adapters/errors.js';
import { exampleSettings, startApp } from '../helpers.js';

const ACTIONS = [
  { id: 'test', type: 'toggle', label: 'Test', entity: 'input_boolean.domuframe_test', cooldownSeconds: 2 },
  { id: 'night', type: 'trigger', label: 'Gute Nacht', entity: 'script.gute_nacht', confirm: true, cooldownSeconds: 0 },
  { id: 'ghost', type: 'toggle', label: 'Ghost', entity: 'switch.does_not_exist' },
  { id: 'week', type: 'navigation', label: 'Woche', target: 'week' },
];

/**
 * @param {Awaited<ReturnType<typeof startApp>>} ctx
 * @param {string} display
 * @returns {Promise<string>} Cookie header value
 */
async function enrolDevice(ctx, display) {
  const csrf = /name="domuframe-csrf" content="([^"]+)"/.exec(await (await ctx.admin('/')).text())?.[1] ?? '';
  const created = await ctx.admin(`/api/v1/admin/displays/${display}/enrolment`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DomuFrame-CSRF': csrf }, body: '{}',
  });
  const { code } = await created.json();
  const res = await ctx.display('/enrol', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `code=${code}`, redirect: 'manual',
  });
  return (res.headers.get('set-cookie') ?? '').split(';')[0];
}

describe('action buttons (live data source)', () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'domuframe-actions-'));
  /** @type {ReturnType<typeof createMockHa>} */
  let adapter;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let ctx;
  let flurCookie = '';
  let otherCookie = '';
  let n = 0;
  const rid = () => `req-${Date.now()}-${(n += 1)}`;

  /**
   * @param {string} display
   * @param {string} action
   * @param {Record<string, unknown>} body
   * @param {{cookie?: string, headers?: Record<string, string>, suffix?: string}} [opts]
   */
  const post = (display, action, body, opts = {}) => ctx.display(`/api/v1/displays/${display}/actions/${action}${opts.suffix ?? ''}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-DomuFrame-Request': '1', Cookie: opts.cookie ?? flurCookie, ...opts.headers },
    body: JSON.stringify(body),
  });

  before(async () => {
    adapter = createMockHa({ timeZone: 'Europe/Berlin' });
    const settings = exampleSettings((d) => {
      d.homeAssistant.mode = 'supervisor';
      d.homeAssistant.requestTimeoutSeconds = 1;
      d.actions = ACTIONS;
      d.displays.flur.actions = ['test', 'night', 'ghost', 'week'];
      d.displays.flur.actionsOverHttp = true; // explicit opt-in for this suite
      d.displays.bad = { calendars: ['family'] };
    });
    ctx = await startApp({ config: { ok: true, settings, migratedFrom: null }, adapter, runtime: { dataDir }, actionRateLimit: { perMinute: 600, burst: 100 } });
    flurCookie = await enrolDevice(ctx, 'flur');
    otherCookie = await enrolDevice(ctx, 'bad');
  });
  after(async () => {
    await ctx.stop();
    rmSync(dataDir, { recursive: true, force: true });
  });

  test('buttons are rendered with the real toggle state', async () => {
    const html = await (await ctx.display('/display/flur', { headers: { Cookie: flurCookie } })).text();
    assert.match(html, /data-act="action" data-v="test" data-type="toggle" aria-pressed="false"/);
    assert.match(html, /data-v="night" data-type="trigger" data-confirm="1"/);
    assert.match(html, /data-v="ghost"[^>]*disabled/, 'unavailable target is disabled');
    assert.match(html, /data-aapi="..\/api\/v1\/displays\/flur\/actions\/"/);
  });

  test('device credential and profile assignment are required', async () => {
    assert.equal((await post('flur', 'test', { requestId: rid(), desired: true }, { cookie: '' })).status, 401);
    assert.equal((await post('flur', 'test', { requestId: rid(), desired: true }, { cookie: otherCookie })).status, 403, 'device of another display');
    const unassigned = await post('bad', 'test', { requestId: rid(), desired: true }, { cookie: otherCookie });
    assert.equal(unassigned.status, 404, 'action not assigned to that profile');
    assert.deepEqual(adapter.calls.services, []);
  });

  test('CSRF defences: custom header, origin, fetch metadata, content type, size', async () => {
    const body = JSON.stringify({ requestId: rid(), desired: true });
    const base = { 'Content-Type': 'application/json', Cookie: flurCookie };
    assert.equal((await ctx.display('/api/v1/displays/flur/actions/test', { method: 'POST', headers: base, body })).status, 403);
    assert.equal((await post('flur', 'test', { requestId: rid() }, { headers: { Origin: 'http://evil.example' } })).status, 403);
    assert.equal((await post('flur', 'test', { requestId: rid() }, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal((await post('flur', 'test', { requestId: rid() }, { headers: { 'Content-Type': 'text/plain' } })).status, 415);
    assert.equal((await post('flur', 'test', { requestId: rid(), pad: 'x'.repeat(600) })).status, 413);
    assert.deepEqual(adapter.calls.services, []);
  });

  test('toggle needs an explicit desired state and calls turn_on exactly once', async () => {
    assert.equal((await post('flur', 'test', { requestId: rid() })).status, 400);
    const id = rid();
    const first = await post('flur', 'test', { requestId: id, desired: true });
    assert.equal(first.status, 202);
    assert.deepEqual(await first.json(), { status: 'accepted' });
    const replay = await post('flur', 'test', { requestId: id, desired: true });
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), { status: 'duplicate' });
    assert.deepEqual(adapter.calls.services, ['input_boolean.turn_on:input_boolean.domuframe_test'], 'replay never executes twice');
  });

  test('cooldown rejects rapid double taps with Retry-After', async () => {
    const res = await post('flur', 'test', { requestId: rid(), desired: false });
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get('retry-after')) >= 1);
    assert.equal(adapter.calls.services.length, 1);
  });

  test('confirmation uses a single-use server challenge', async () => {
    assert.equal((await post('flur', 'night', { requestId: rid() })).status, 428);
    const ch = await post('flur', 'night', {}, { suffix: '/challenge' });
    assert.equal(ch.status, 200);
    const { challenge } = await ch.json();
    assert.equal((await post('flur', 'night', { requestId: rid(), challenge: 'AAAAAAAAAAAAAAAAAAAAAAAA' })).status, 428, 'wrong challenge');
    const ch2 = await (await post('flur', 'night', {}, { suffix: '/challenge' })).json();
    assert.equal((await post('flur', 'night', { requestId: rid(), challenge })).status, 428, 'replaced challenge is invalid');
    assert.equal((await post('flur', 'night', { requestId: rid(), challenge: ch2.challenge })).status, 202);
    assert.equal((await post('flur', 'night', { requestId: rid(), challenge: ch2.challenge })).status, 428, 'single use');
    assert.ok(adapter.calls.services.includes('script.turn_on:script.gute_nacht'));
  });

  test('unavailable targets and navigation actions are not executed', async () => {
    const ghost = await post('flur', 'ghost', { requestId: rid(), desired: true });
    assert.equal(ghost.status, 409);
    assert.deepEqual(await ghost.json(), { status: 'target_unavailable' });
    assert.equal((await post('flur', 'week', { requestId: rid() })).status, 400);
    assert.equal(adapter.calls.services.filter((s) => s.includes('switch.')).length, 0);
  });

  test('the HA state is shown after the action, not an optimistic guess', async () => {
    await ctx.app.poller?.runNow('sensors');
    const body = await (await ctx.display('/api/v1/displays/flur/view', { headers: { Cookie: flurCookie } })).json();
    assert.match(body.regions.actions.html, /data-v="test" data-type="toggle" aria-pressed="true"/);
  });

  test('every attempt is audited without secrets', async () => {
    const { entries } = await (await ctx.admin('/api/v1/admin/audit')).json();
    const outcomes = entries.map((/** @type {any} */ e) => e.outcome);
    for (const o of ['accepted', 'duplicate', 'cooldown', 'confirmation_required', 'target_unavailable', 'desired_required']) {
      assert.ok(outcomes.includes(o), o);
    }
    assert.ok(entries.every((/** @type {any} */ e) => typeof e.device === 'string' || e.device === null));
    await new Promise((r) => setTimeout(r, 50));
    const file = readFileSync(path.join(dataDir, 'audit.log'), 'utf8');
    const token = flurCookie.split('.')[1];
    assert.equal(file.includes(token), false);
    assert.equal(/Cookie|domuframe_device|Synthetic/.test(file), false);
  });
});

describe('action failure modes', () => {
  test('HA timeout is reported as outcome unknown and never retried', async () => {
    let calls = 0;
    const base = createMockHa({ timeZone: 'Europe/Berlin' });
    const adapter = { ...base, callService: () => { calls += 1; return new Promise(() => {}); } };
    const settings = exampleSettings((d) => {
      d.homeAssistant.requestTimeoutSeconds = 1;
      d.actions = [ACTIONS[0]];
      d.displays.flur.actions = ['test'];
    });
    const ctx = await startApp({ config: { ok: true, settings, migratedFrom: null }, adapter });
    try {
      const res = await ctx.display('/api/v1/displays/flur/actions/test', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DomuFrame-Request': '1' }, body: JSON.stringify({ requestId: 'timeout-req-1', desired: true }),
      });
      assert.equal(res.status, 504);
      assert.deepEqual(await res.json(), { status: 'outcome_unknown' });
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(calls, 1);
    } finally {
      await ctx.stop();
    }
  });

  test('actions are rate limited per device (default burst 6)', async () => {
    const settings = exampleSettings((d) => { d.actions = [{ ...ACTIONS[0], cooldownSeconds: 0 }]; d.displays.flur.actions = ['test']; });
    const ctx = await startApp({ config: { ok: true, settings, migratedFrom: null } });
    try {
      const statuses = [];
      for (let i = 0; i < 8; i += 1) {
        const res = await ctx.display('/api/v1/displays/flur/actions/test', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DomuFrame-Request': '1' }, body: JSON.stringify({ requestId: `rate-req-${i}`, desired: i % 2 === 0 }),
        });
        statuses.push(res.status);
      }
      assert.deepEqual(statuses.slice(-2), [429, 429]);
    } finally {
      await ctx.stop();
    }
  });

  test('HA errors map to 502 without retry', async () => {
    let calls = 0;
    const base = createMockHa({ timeZone: 'Europe/Berlin' });
    const adapter = { ...base, callService: async () => { calls += 1; throw new AdapterError('server_error'); } };
    const settings = exampleSettings((d) => { d.actions = [ACTIONS[0]]; d.displays.flur.actions = ['test']; });
    const ctx = await startApp({ config: { ok: true, settings, migratedFrom: null }, adapter });
    try {
      const res = await ctx.display('/api/v1/displays/flur/actions/test', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DomuFrame-Request': '1' }, body: JSON.stringify({ requestId: 'error-req-1', desired: true }),
      });
      assert.equal(res.status, 502);
      assert.equal(calls, 1);
    } finally {
      await ctx.stop();
    }
  });

  test('the adapter refuses any call outside the allowlist', () => {
    assert.doesNotThrow(() => assertAllowedCall('script', 'turn_on', 'script.a'));
    assert.doesNotThrow(() => assertAllowedCall('light', 'turn_off', 'light.a'));
    for (const [domain, service, entity] of [
      ['lock', 'unlock', 'lock.front'], ['cover', 'open_cover', 'cover.garage'], ['script', 'reload', 'script.a'],
      ['light', 'toggle', 'light.a'], ['script', 'turn_on', 'light.a'], ['homeassistant', 'restart', 'homeassistant.x'],
      ['alarm_control_panel', 'alarm_disarm', 'alarm_control_panel.home'], ['input_boolean', 'turn_on', '../x'],
      // Inherited object keys must never match the allowlist (review finding L2).
      ['constructor', 'x', 'constructor.x'], ['__proto__', 'x', '__proto__.x'], ['toString', 'x', 'toString.x'],
    ]) {
      assert.throws(() => assertAllowedCall(domain, service, entity), AdapterError, `${domain}.${service}`);
    }
  });
});
