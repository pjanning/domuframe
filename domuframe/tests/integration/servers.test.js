import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AdapterError } from '../../src/adapters/errors.js';
import { createMockHa } from '../../src/adapters/mock-ha.js';
import { exampleSettings, startApp } from '../helpers.js';

/**
 * Raw request (fetch cannot send some malformed requests or HEAD bodies).
 * @param {number} port
 * @param {http.RequestOptions} options
 * @returns {Promise<{status: number, headers: http.IncomingHttpHeaders, body: string}>}
 */
function raw(port, options) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, ...options }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('display listener', () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let ctx;
  before(async () => { ctx = await startApp(); });
  after(() => ctx.stop());

  test('serves the server-rendered page with strict security headers', async () => {
    const res = await ctx.display('/display/flur');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/html/);
    assert.equal(res.headers.get('cache-control'), 'private, no-cache');
    const csp = res.headers.get('content-security-policy') ?? '';
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /script-src 'self'/);
    assert.equal(/unsafe-inline|unsafe-eval|https?:/.test(csp), false);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const html = await res.text();
    assert.match(html, /Dezember 2026/);
    assert.match(html, /data-display="flur"/);
    assert.equal(html.includes('Synthetic description'), false);
  });

  test('compresses responses with gzip when accepted', async () => {
    const res = await raw(ctx.ports.displayPort, { path: '/display/flur', headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(res.headers['content-encoding'], 'gzip');
    const plain = await raw(ctx.ports.displayPort, { path: '/display/flur' });
    assert.equal(plain.headers['content-encoding'], undefined);
  });

  test('HEAD returns headers without a body', async () => {
    const res = await raw(ctx.ports.displayPort, { method: 'HEAD', path: '/display/flur' });
    assert.equal(res.status, 200);
    assert.equal(res.body, '');
  });

  test('requested mode is honoured only if allowed', async () => {
    assert.match(await (await ctx.display('/display/flur?mode=week')).text(), /class="t-dark mode-week/);
    assert.match(await (await ctx.display('/display/flur?mode=bogus')).text(), /class="t-dark mode-month/);
    assert.match(await (await ctx.display('/display/kueche')).text(), /mode-standby/);
  });

  test('unknown or malformed display ids return 404 without leaking profiles', async () => {
    const res = await ctx.display('/display/unknown');
    assert.equal(res.status, 404);
    const body = await res.text();
    assert.equal(body.includes('flur'), false);
    assert.equal((await ctx.display('/display/..%2F..%2Fetc')).status, 404);
    assert.equal((await ctx.display('/api/v1/displays/unknown/view')).status, 404);
  });

  test('view API supports ETag/304 and returns regions', async () => {
    const res = await ctx.display('/api/v1/displays/flur/view?month=2026-12&week=2026-W49');
    assert.equal(res.status, 200);
    const etag = res.headers.get('etag');
    assert.ok(etag);
    assert.equal(res.headers.get('cache-control'), 'private, no-cache');
    const body = await res.json();
    assert.deepEqual(Object.keys(body.regions).sort(), ['actions', 'alerts', 'day', 'header', 'legend', 'month', 'sensors', 'standby', 'title', 'upcoming', 'week']);
    assert.equal(body.nav.mnext, '2027-01');
    const again = await ctx.display('/api/v1/displays/flur/view?month=2026-12&week=2026-W49', { headers: { 'If-None-Match': etag } });
    assert.equal(again.status, 304);
    assert.equal(await again.text(), '');
  });

  test('view API: a calendar filter changes content and ETag', async () => {
    const a = await ctx.display('/api/v1/displays/flur/view');
    const b = await ctx.display('/api/v1/displays/flur/view?hide=waste');
    assert.notEqual(a.headers.get('etag'), b.headers.get('etag'));
    const body = await b.json();
    assert.match(body.regions.legend.html, /class="lg c3 off"/);
  });

  test('snapshot API: schema, revision ETag and no private fields', async () => {
    const res = await ctx.display('/api/v1/displays/flur/snapshot?month=2026-12');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.schemaVersion, 1);
    assert.equal(res.headers.get('etag'), `"${body.revision}"`);
    for (const key of ['generatedAt', 'serverTime', 'locale', 'timezone', 'profile', 'calendars', 'events', 'weather', 'sensors', 'alerts', 'freshness']) {
      assert.ok(key in body, key);
    }
    const text = JSON.stringify(body);
    assert.equal(/description|location|Synthetic|calendar\.|sensor\./.test(text), false);
    const cached = await ctx.display('/api/v1/displays/flur/snapshot?month=2026-12', { headers: { 'If-None-Match': `"${body.revision}"` } });
    assert.equal(cached.status, 304);
  });

  test('invalid navigation is a 400 JSON error', async () => {
    for (const q of ['month=2026-13', 'month=2030-01', 'week=2026-W99', 'day=2026-02-30', 'month=1&month=2', 'hide=%3Cscript%3E']) {
      const res = await ctx.display(`/api/v1/displays/flur/view?${q}`);
      assert.equal(res.status, 400, q);
      const body = await res.json();
      assert.ok(body.error.code);
      assert.equal(JSON.stringify(body).includes('<script>'), false);
    }
  });

  test('day agenda region is rendered on request', async () => {
    const body = await (await ctx.display('/api/v1/displays/flur/view?day=2026-12-10')).json();
    assert.match(body.regions.day.html, /Donnerstag, 10\. Dezember 2026/);
    assert.match(body.regions.day.html, /Fußball &lt;Turnier&gt;/);
  });

  test('theme CSS and hashed assets', async () => {
    const page = await (await ctx.display('/display/flur')).text();
    const js = /src="assets\/(app-[\w-]+\.js)"/.exec(page)?.[1];
    const css = /href="assets\/(styles-[\w-]+\.css)"/.exec(page)?.[1];
    assert.ok(js && css);
    const asset = await ctx.display(`/display/assets/${js}`);
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('cache-control') ?? '', /immutable/);
    assert.equal((await ctx.display('/display/assets/app-unknown.js')).status, 404);
    const theme = await ctx.display('/display/flur/theme.css');
    assert.match(await theme.text(), /\.c0\{border-left-color:#60a5fa\}/);
  });

  test('admin routes do not exist on the display port, even with ingress headers', async () => {
    const headers = { 'X-Ingress-Path': '/api/hassio_ingress/abc', 'X-Forwarded-For': '172.30.32.2' };
    for (const p of ['/', '/admin', '/api/v1/admin/status', '/api/v1/admin/config', '/assets/admin.css']) {
      assert.equal((await ctx.display(p, { headers })).status, 404, p);
    }
  });

  test('only routed methods are accepted; no action or proxy routes exist', async () => {
    assert.equal((await ctx.display('/display/flur', { method: 'POST' })).status, 405);
    assert.equal((await ctx.display('/api/v1/displays/flur/actions/good_night', { method: 'POST' })).status, 403, 'action requests need the request header');
    assert.equal((await ctx.display('/api/v1/displays/flur/actions/good_night', { method: 'POST', headers: { 'X-DomuFrame-Request': '1', 'Content-Type': 'application/json' }, body: '{}' })).status, 404, 'unassigned action');
    assert.equal((await ctx.display('/display/flur', { method: 'DELETE' })).status, 405);
    assert.equal((await ctx.display('/api/v1/displays/flur/actions/good_night')).status, 405, 'actions are POST only');
    assert.equal((await ctx.display('/api/states/sensor.x')).status, 404);
    assert.equal((await ctx.display('/api/v1/displays/flur/view', { method: 'PUT', body: 'x' })).status, 405);
  });

  test('overlong URLs are rejected', async () => {
    const res = await raw(ctx.ports.displayPort, { path: `/display/flur?x=${'a'.repeat(3000)}` });
    assert.equal(res.status, 414);
  });

  test('health endpoints contain no private data', async () => {
    assert.deepEqual(await (await ctx.display('/healthz')).json(), { status: 'ok' });
    assert.deepEqual(await (await ctx.display('/readyz')).json(), { status: 'ok' });
  });

});

describe('shared polling', () => {
  test('concurrent requests from many displays cause no additional HA requests', async () => {
    const adapter = createMockHa({ timeZone: 'Europe/Berlin' });
    const ctx = await startApp({ adapter });
    try {
      const before = { ...adapter.calls };
      const responses = await Promise.all(Array.from({ length: 30 }, (_, i) => ctx.display(`/api/v1/displays/${i % 2 ? 'flur' : 'kueche'}/view`)));
      assert.ok(responses.every((r) => r.status === 200));
      assert.deepEqual(adapter.calls, before);
      // Navigating far away triggers exactly one on-demand fetch per calendar entity.
      await Promise.all(Array.from({ length: 10 }, () => ctx.display('/api/v1/displays/flur/view?month=2027-06')));
      assert.equal(adapter.calls.events - before.events, 4);
    } finally {
      await ctx.stop();
    }
  });
});

describe('admin listener', () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let ctx;
  before(async () => { ctx = await startApp(); });
  after(() => ctx.stop());

  test('serves the ingress page with relative asset URLs', async () => {
    for (const p of ['/', '/admin']) {
      const res = await ctx.admin(p);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.match(res.headers.get('content-security-policy') ?? '', /frame-ancestors 'self'/);
      const html = await res.text();
      assert.match(html, /href="assets\/admin-[\w-]+\.css"/);
      assert.equal(/(href|src)="\//.test(html), false, 'no absolute URLs under ingress');
      assert.match(html, /\/display\/flur/);
    }
  });

  test('status and config APIs are no-store and contain no calendar content', async () => {
    const status = await ctx.admin('/api/v1/admin/status');
    assert.equal(status.headers.get('cache-control'), 'no-store');
    const body = await status.json();
    assert.equal(body.config.ok, true);
    assert.equal(body.displayAccess, 'open-mock');
    assert.equal(body.polling.length, 3);
    assert.equal(JSON.stringify(body).includes('Musikschule'), false);
    const config = await (await ctx.admin('/api/v1/admin/config')).json();
    assert.equal(config.displays.flur.id, 'flur');
  });

  test('display routes do not exist on the admin port', async () => {
    assert.equal((await ctx.admin('/display/flur')).status, 404);
    assert.equal((await ctx.admin('/api/v1/displays/flur/view')).status, 404);
  });

  test('mutations require the CSRF token; unknown methods are rejected', async () => {
    assert.equal((await ctx.admin('/api/v1/admin/config', { method: 'PUT', body: '{}' })).status, 403);
    assert.equal((await ctx.admin('/api/v1/admin/config', { method: 'DELETE' })).status, 405);
    assert.equal((await ctx.admin('/', { method: 'POST' })).status, 405);
  });
});

describe('admin source restriction', () => {
  test('only the Supervisor ingress address is accepted; headers cannot spoof it', async () => {
    const ctx = await startApp({ runtime: { adminAllow: 'supervisor' } });
    try {
      const headers = { 'X-Forwarded-For': '172.30.32.2', 'X-Real-IP': '172.30.32.2', 'X-Ingress-Path': '/api/hassio_ingress/x' };
      const res = await ctx.admin('/api/v1/admin/status', { headers });
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error.code, 'forbidden');
      assert.equal((await ctx.admin('/healthz')).status, 403);
      assert.equal((await ctx.display('/healthz')).status, 200, 'display listener unaffected');
    } finally {
      await ctx.stop();
    }
  });
});

describe('failure states', () => {
  test('invalid configuration: displays answer 503, admin shows errors', async () => {
    const ctx = await startApp({ config: { ok: false, errors: [{ path: 'displays', message: 'must define at least one display profile' }] } });
    try {
      const page = await ctx.display('/display/flur');
      assert.equal(page.status, 503);
      assert.match(await page.text(), /nicht einsatzbereit/);
      assert.equal((await ctx.display('/api/v1/displays/flur/view')).status, 503);
      assert.deepEqual(await (await ctx.display('/readyz')).json(), { status: 'misconfigured' });
      const admin = await (await ctx.admin('/')).text();
      assert.match(admin, /must define at least one display profile/);
      assert.equal((await ctx.admin('/api/v1/admin/config')).status, 503);
    } finally {
      await ctx.stop();
    }
  });

  test('live data sources without credentials are rejected and displays fail closed', async () => {
    const settings = exampleSettings((d) => { d.homeAssistant.mode = 'supervisor'; });
    const ctx = await startApp({ config: { ok: true, settings, migratedFrom: null } });
    try {
      assert.equal((await ctx.display('/api/v1/displays/flur/snapshot')).status, 503);
      const status = await (await ctx.admin('/api/v1/admin/status')).json();
      assert.equal(status.config.ok, false);
      assert.match(status.config.errors[0].message, /requires running as Home Assistant app/);
      assert.equal(status.displayAccess, 'deny-all');
    } finally {
      await ctx.stop();
    }
  });

  for (const code of /** @type {const} */ (['unauthorized', 'forbidden', 'rate_limited', 'server_error', 'timeout'])) {
    test(`HA ${code} without prior data: display degrades, no invented values`, async () => {
      const fail = () => Promise.reject(new AdapterError(code));
      const adapter = { ...createMockHa({ timeZone: 'Europe/Berlin' }), getCalendarEvents: fail, getState: fail };
      const ctx = await startApp({ adapter });
      try {
        const snap = await (await ctx.display('/api/v1/displays/flur/snapshot')).json();
        assert.equal(snap.freshness.status, 'unavailable');
        assert.equal(snap.events.length, 0);
        assert.ok(snap.sensors.every((/** @type {any} */ s) => s.available === false && s.value === null));
        assert.equal(snap.weather.available, false);
        assert.equal((await ctx.display('/display/flur')).status, 200, 'page still renders');
        assert.deepEqual(await (await ctx.display('/readyz')).json(), { status: 'degraded' });
        const status = await (await ctx.admin('/api/v1/admin/status')).json();
        assert.deepEqual(status.polling.map((/** @type {any} */ j) => j.lastError), [code, code, code]);
      } finally {
        await ctx.stop();
      }
    });
  }

  test('HA outage after success keeps last data and marks it stale', async () => {
    let down = false;
    const base = createMockHa({ timeZone: 'Europe/Berlin' });
    const adapter = {
      ...base,
      /** @type {typeof base.getCalendarEvents} */
      getCalendarEvents: (...args) => (down ? Promise.reject(new AdapterError('network')) : base.getCalendarEvents(...args)),
    };
    const ctx = await startApp({ adapter });
    try {
      const fresh = await (await ctx.display('/api/v1/displays/flur/snapshot')).json();
      assert.equal(fresh.freshness.calendars, 'fresh');
      down = true;
      await ctx.app.poller?.runNow('calendars');
      const stale = await (await ctx.display('/api/v1/displays/flur/snapshot')).json();
      assert.equal(stale.freshness.calendars, 'stale');
      assert.equal(stale.events.length, fresh.events.length, 'last good events kept');
      assert.notEqual(stale.revision, fresh.revision);
      const page = await (await ctx.display('/display/flur')).text();
      assert.match(page, /Daten veraltet/);
    } finally {
      await ctx.stop();
    }
  });

  test('empty calendars render explicit empty states', async () => {
    const adapter = { ...createMockHa({ timeZone: 'Europe/Berlin' }), getCalendarEvents: async () => [] };
    const ctx = await startApp({ adapter });
    try {
      const html = await (await ctx.display('/display/flur')).text();
      assert.match(html, /Keine anstehenden Termine/);
      assert.match(html, /Keine Termine/);
    } finally {
      await ctx.stop();
    }
  });

  test('rate limiting answers 429 with Retry-After', async () => {
    const ctx = await startApp({ displayRateLimit: { perMinute: 60, burst: 3 } });
    try {
      const statuses = [];
      for (let i = 0; i < 5; i += 1) statuses.push((await ctx.display('/healthz')).status);
      assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
      const res = await ctx.display('/healthz');
      assert.ok(Number(res.headers.get('retry-after')) >= 1);
    } finally {
      await ctx.stop();
    }
  });

  test('restart: a new app instance serves identical content', async () => {
    const a = await startApp();
    const first = await (await a.display('/api/v1/displays/flur/snapshot')).json();
    await a.stop();
    const b = await startApp();
    try {
      const second = await (await b.display('/api/v1/displays/flur/snapshot')).json();
      assert.equal(second.revision, first.revision);
    } finally {
      await b.stop();
    }
  });
});
