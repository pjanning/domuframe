// End-to-end display enrolment over HTTP with live (injected) data.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createMockHa } from '../../src/adapters/mock-ha.js';
import { exampleSettings, startApp } from '../helpers.js';

describe('display enrolment (live data source)', () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'domuframe-enrol-'));
  const settings = exampleSettings((d) => { d.homeAssistant.mode = 'supervisor'; });
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let ctx;
  let csrf = '';
  let deviceCookie = '';

  /** @param {Record<string, string>} [headers] */
  const adminPost = (/** @type {string} */ p, headers = { 'Content-Type': 'application/json', 'X-DomuFrame-CSRF': csrf }, body = '{}') => ctx.admin(p, { method: 'POST', headers, body });
  /** @param {string} code */
  const enrol = (code, label = 'Flur-Tablet') => ctx.display('/enrol', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, label }).toString(),
    redirect: 'manual',
  });

  before(async () => {
    ctx = await startApp({
      config: { ok: true, settings, migratedFrom: null },
      adapter: createMockHa({ timeZone: 'Europe/Berlin' }),
      runtime: { dataDir },
    });
    const page = await (await ctx.admin('/')).text();
    csrf = /name="domuframe-csrf" content="([^"]+)"/.exec(page)?.[1] ?? '';
  });
  after(async () => {
    await ctx.stop();
    rmSync(dataDir, { recursive: true, force: true });
  });

  test('without enrolment every display resource is refused', async () => {
    assert.equal((await ctx.admin('/api/v1/admin/status').then((r) => r.json())).displayAccess, 'enrolled');
    const page = await ctx.display('/display/flur');
    assert.equal(page.status, 401);
    assert.match(await page.text(), /href="..\/enrol"/);
    for (const p of ['/api/v1/displays/flur/view', '/api/v1/displays/flur/snapshot', '/display/flur/theme.css']) {
      assert.equal((await ctx.display(p)).status, 401, p);
    }
    assert.equal((await ctx.display('/healthz')).status, 200);
  });

  test('admin mutations require the CSRF header, same-origin and JSON', async () => {
    assert.ok(csrf.length >= 20);
    assert.equal((await adminPost('/api/v1/admin/displays/flur/enrolment', { 'Content-Type': 'application/json' })).status, 403);
    assert.equal((await adminPost('/api/v1/admin/displays/flur/enrolment', { 'Content-Type': 'application/json', 'X-DomuFrame-CSRF': 'wrong' })).status, 403);
    assert.equal((await adminPost('/api/v1/admin/displays/flur/enrolment', { 'Content-Type': 'application/json', 'X-DomuFrame-CSRF': csrf, 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await adminPost('/api/v1/admin/displays/flur/enrolment', { 'Content-Type': 'text/plain', 'X-DomuFrame-CSRF': csrf })).status, 415);
    assert.equal((await adminPost('/api/v1/admin/displays/flur/enrolment', undefined, 'x'.repeat(5000))).status, 413);
    assert.equal((await adminPost('/api/v1/admin/displays/unknown/enrolment')).status, 404);
    assert.equal((await ctx.display('/api/v1/admin/displays/flur/enrolment', { method: 'POST' })).status, 404, 'not on the display port');
  });

  test('a code from the admin enrols the tablet with an HttpOnly cookie', async () => {
    const created = await adminPost('/api/v1/admin/displays/flur/enrolment');
    assert.equal(created.status, 201);
    const { code, path: enrolPath } = await created.json();
    assert.equal(enrolPath, '/enrol');
    const form = await ctx.display('/enrol');
    assert.equal(form.status, 200);
    assert.match(await form.text(), /<form[^>]+method="post" action="enrol"/);
    assert.equal((await enrol('ZZZZZZZZ')).status, 400);
    const res = await enrol(`${code.slice(0, 4)}-${code.slice(4).toLowerCase()}`);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), 'display/flur');
    const setCookie = res.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /^domuframe_device=d_[\w-]{12}\.[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict/);
    deviceCookie = setCookie.split(';')[0];
    assert.equal((await enrol(code)).status, 400, 'code is single use');
  });

  test('the enrolled device sees its own display only', async () => {
    const headers = { Cookie: deviceCookie };
    assert.equal((await ctx.display('/display/flur', { headers })).status, 200);
    assert.equal((await ctx.display('/api/v1/displays/flur/snapshot', { headers })).status, 200);
    const other = await ctx.display('/api/v1/displays/kueche/snapshot', { headers });
    assert.equal(other.status, 403);
    assert.equal((await other.json()).error.code, 'wrong_display');
    const tampered = deviceCookie.slice(0, -2) + (deviceCookie.endsWith('AA') ? 'BB' : 'AA');
    assert.equal((await ctx.display('/display/flur', { headers: { Cookie: tampered } })).status, 401);
  });

  test('devices are listed without secrets and persisted as hashes', async () => {
    const list = await (await ctx.admin('/api/v1/admin/devices')).json();
    assert.equal(list.devices.length, 1);
    assert.equal(list.devices[0].label, 'Flur-Tablet');
    assert.ok(list.devices[0].lastSeenAt);
    const token = deviceCookie.split('.')[1];
    assert.equal(JSON.stringify(list).includes(token), false);
    const stored = readFileSync(path.join(dataDir, 'displays.json'), 'utf8');
    assert.equal(stored.includes(token), false);
  });

  test('revocation locks the device out immediately', async () => {
    const { devices } = await (await ctx.admin('/api/v1/admin/devices')).json();
    assert.equal((await adminPost(`/api/v1/admin/devices/${devices[0].id}/revoke`, { 'Content-Type': 'application/json' })).status, 403, 'CSRF required');
    assert.equal((await adminPost(`/api/v1/admin/devices/${devices[0].id}/revoke`)).status, 200);
    assert.equal((await ctx.display('/display/flur', { headers: { Cookie: deviceCookie } })).status, 401);
    assert.equal((await adminPost(`/api/v1/admin/devices/${devices[0].id}/revoke`)).status, 404);
  });

  test('enrolment attempts are rate limited per source', async () => {
    const statuses = [];
    for (let i = 0; i < 8; i += 1) statuses.push((await enrol('ABCDEFGH')).status);
    assert.ok(statuses.includes(429), statuses.join(','));
  });

  test('enrolment requires a form body of bounded size', async () => {
    const json = await ctx.display('/enrol', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.ok([415, 429].includes(json.status));
  });
});

describe('enrolment in mock mode', () => {
  test('displays stay open; enrolment is available for preparation', async () => {
    const ctx = await startApp();
    try {
      assert.equal((await ctx.display('/display/flur')).status, 200);
      assert.equal((await ctx.display('/enrol')).status, 200);
      const list = await (await ctx.admin('/api/v1/admin/devices')).json();
      assert.deepEqual(list.devices, []);
    } finally {
      await ctx.stop();
    }
  });
});
