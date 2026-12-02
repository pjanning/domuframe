// Admin preview and settings export (ingress listener only).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createMockHa } from '../../src/adapters/mock-ha.js';
import { parseSettings } from '../../src/config/loader.js';
import { EXAMPLE_YAML, exampleSettings, startApp } from '../helpers.js';

describe('admin preview with live data', () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let ctx;
  before(async () => {
    const settings = exampleSettings((d) => { d.homeAssistant.mode = 'supervisor'; });
    ctx = await startApp({ config: { ok: true, settings, migratedFrom: null }, adapter: createMockHa({ timeZone: 'Europe/Berlin' }) });
  });
  after(() => ctx.stop());

  test('renders a display profile on the admin listener without enrolment', async () => {
    assert.equal((await ctx.display('/display/flur')).status, 401, 'display listener still requires enrolment');
    const page = await ctx.admin('/preview/flur?mode=week');
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'self'/, 'embeddable in the admin page only');
    const adminCsp = (await ctx.admin('/')).headers.get('content-security-policy') ?? '';
    assert.match(adminCsp, /frame-src 'self'/, 'admin page may frame its own preview');
    assert.equal(/frame-src[^;]*(https?:|\*)/.test(adminCsp), false, 'no external frames');
    const html = await page.text();
    assert.match(html, /mode-week/);
    assert.match(html, /data-api="api\/flur\/view"/);
    const css = /href="(assets\/styles-[\w-]+\.css)"/.exec(html)?.[1];
    const js = /src="(assets\/app-[\w-]+\.js)"/.exec(html)?.[1];
    assert.equal((await ctx.admin(`/preview/${css}`)).status, 200);
    assert.equal((await ctx.admin(`/preview/${js}`)).status, 200);
    assert.match(await (await ctx.admin('/preview/flur/theme.css')).text(), /\.c0\{/);
    const view = await ctx.admin('/preview/api/flur/view?month=2027-01');
    assert.equal(view.status, 200);
    assert.ok((await view.json()).regions.month);
  });

  test('preview validates input and is not reachable on the display port', async () => {
    assert.equal((await ctx.admin('/preview/unknown')).status, 404);
    assert.equal((await ctx.admin('/preview/api/flur/view?month=2040-01')).status, 400);
    assert.equal((await ctx.display('/preview/flur')).status, 404);
    assert.equal((await ctx.display('/preview/api/flur/view')).status, 404);
  });
});

describe('settings export', () => {
  test('downloads the settings file without device credentials', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'domuframe-export-'));
    const file = path.join(dir, 'settings.yaml');
    writeFileSync(file, EXAMPLE_YAML);
    const ctx = await startApp({ config: parseSettings(EXAMPLE_YAML), runtime: { settingsFile: file, dataDir: dir } });
    try {
      const res = await ctx.admin('/api/v1/admin/config/export');
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-disposition') ?? '', /^attachment; filename="domuframe-settings-\d{4}-\d{2}-\d{2}\.yaml"$/);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const text = await res.text();
      assert.equal(text, EXAMPLE_YAML);
      assert.equal(/tokenHash|displays\.json/.test(text), false);
      assert.equal((await ctx.display('/api/v1/admin/config/export')).status, 404);
    } finally {
      await ctx.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('reserved display IDs are rejected', () => {
    const result = parseSettings(`${EXAMPLE_YAML}\n  api:\n    calendars: [family]\n`);
    assert.equal(result.ok, false);
  });
});
