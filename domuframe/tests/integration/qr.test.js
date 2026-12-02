// Enrolment QR codes in the admin (ingress only).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { validateSettings } from '../../src/config/schema.js';
import { exampleSettings, startApp } from '../helpers.js';

describe('enrolment QR code', () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let ctx;
  before(async () => {
    const settings = exampleSettings((d) => { d.server.displayBaseUrl = 'http://192.0.2.10:8090'; });
    ctx = await startApp({ config: { ok: true, settings, migratedFrom: null } });
  });
  after(() => ctx.stop());

  test('admin renders SVG QR codes for http(s) URLs only', async () => {
    const ok = await ctx.admin(`/api/v1/admin/qr?data=${encodeURIComponent('http://192.0.2.10:8090/enrol?code=ABCDEFGH')}`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type') ?? '', /^image\/svg\+xml/);
    assert.equal(ok.headers.get('cache-control'), 'no-store');
    assert.match(await ok.text(), /^<svg /);
    for (const bad of ['javascript:alert(1)', 'http://x/"><script>', `http://${'a'.repeat(250)}`, '']) {
      assert.equal((await ctx.admin(`/api/v1/admin/qr?data=${encodeURIComponent(bad)}`)).status, 400, bad);
    }
    assert.equal((await ctx.display('/api/v1/admin/qr?data=http%3A%2F%2Fx')).status, 404, 'not on the display port');
  });

  test('the configured display address reaches the admin page', async () => {
    assert.match(await (await ctx.admin('/')).text(), /data-display-base="http:\/\/192\.0\.2\.10:8090"/);
  });

  test('the enrolment form is prefilled from the QR link', async () => {
    const html = await (await ctx.display('/enrol?code=abcd-efgh')).text();
    assert.match(html, /name="code"[^>]*value="ABCDEFGH"/);
  });

  test('displayBaseUrl must be scheme, host and optional port', () => {
    const check = (/** @type {string} */ value) => validateSettings({ version: 1, server: { displayBaseUrl: value }, displays: { a: {} } }).ok;
    assert.equal(check('http://192.0.2.10:8090'), true);
    assert.equal(check('https://display.example.org'), true);
    assert.equal(check('http://[fd00::1]:8090'), true);
    assert.equal(check('http://host:8090/display'), false, 'no path');
    assert.equal(check('ftp://host'), false);
    assert.equal(check('http://host?x=1'), false);
  });
});
