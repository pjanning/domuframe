// Settings editor over the admin API: validation, atomic save, live apply,
// optimistic concurrency and CSRF.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseSettings } from '../../src/config/loader.js';
import { EXAMPLE_YAML, startApp } from '../helpers.js';

describe('settings editor', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'domuframe-editor-'));
  const file = path.join(dir, 'settings.yaml');
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let ctx;
  let csrf = '';
  const headers = () => ({ 'Content-Type': 'application/json', 'X-DomuFrame-CSRF': csrf });
  /** @param {unknown} body */
  const put = (body) => ctx.admin('/api/v1/admin/config', { method: 'PUT', headers: headers(), body: JSON.stringify(body) });
  const raw = async () => (await ctx.admin('/api/v1/admin/config/raw')).json();

  before(async () => {
    writeFileSync(file, EXAMPLE_YAML);
    const config = parseSettings(EXAMPLE_YAML);
    ctx = await startApp({ config, runtime: { settingsFile: file, dataDir: dir } });
    csrf = /name="domuframe-csrf" content="([^"]+)"/.exec(await (await ctx.admin('/')).text())?.[1] ?? '';
  });
  after(async () => {
    await ctx.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  test('raw settings are returned with a content hash, never cached', async () => {
    const res = await ctx.admin('/api/v1/admin/config/raw');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.json();
    assert.equal(body.yaml, EXAMPLE_YAML);
    assert.match(body.hash, /^[0-9a-f]{32}$/);
  });

  test('validation reports errors without side effects', async () => {
    const res = await ctx.admin('/api/v1/admin/config/validate', { method: 'POST', headers: headers(), body: JSON.stringify({ yaml: 'version: 1\ndisplays: {}' }) });
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.errors[0].path, 'displays');
    assert.equal(readFileSync(file, 'utf8'), EXAMPLE_YAML);
  });

  test('invalid settings are never written or activated', async () => {
    const { hash } = await raw();
    const res = await put({ yaml: EXAMPLE_YAML.replace("color: '#60a5fa'", "color: 'blue'"), baseHash: hash });
    assert.equal(res.status, 422);
    assert.equal((await res.json()).errors[0].path, 'calendars[0].color');
    assert.equal(readFileSync(file, 'utf8'), EXAMPLE_YAML);
    assert.equal((await ctx.display('/display/flur')).status, 200);
  });

  test('a valid change is saved atomically and applied without restart', async () => {
    const { hash } = await raw();
    const next = EXAMPLE_YAML.replace('  kueche:\n', '  bad:\n    calendars: [family]\n  kueche:\n').replace('label: Familie', 'label: Familie Neu');
    const res = await put({ yaml: next, baseHash: hash });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(readFileSync(file, 'utf8'), next);
    assert.equal(readFileSync(`${file}.previous`, 'utf8'), EXAMPLE_YAML, 'previous version kept');
    assert.equal((await ctx.display('/display/bad')).status, 200, 'new profile served immediately');
    assert.match(await (await ctx.display('/display/flur')).text(), /Familie Neu/);
    const status = await (await ctx.admin('/api/v1/admin/status')).json();
    assert.equal(status.displays.length, 3);
    assert.equal(status.polling.every((/** @type {any} */ j) => j.lastSuccessAt !== null), true, 'new poller started');
  });

  test('concurrent external edits are detected (409) instead of overwritten', async () => {
    const { hash, yaml } = await raw();
    writeFileSync(file, `${yaml}\n# edited via Samba\n`);
    const res = await put({ yaml, baseHash: hash });
    assert.equal(res.status, 409);
    assert.match(readFileSync(file, 'utf8'), /edited via Samba/);
  });

  test('reload applies external edits and rejects broken files', async () => {
    const reload = () => ctx.admin('/api/v1/admin/config/reload', { method: 'POST', headers: headers(), body: '{}' });
    const current = readFileSync(file, 'utf8');
    writeFileSync(file, current.replace(/ {2}bad:\n {4}calendars: \[family\]\n/, ''));
    assert.equal((await reload()).status, 200);
    assert.equal((await ctx.display('/display/bad')).status, 404, 'removed profile gone');
    writeFileSync(file, 'version: 1\ndisplays: [');
    const broken = await reload();
    assert.equal(broken.status, 422);
    assert.equal((await ctx.display('/display/flur')).status, 200, 'previous configuration keeps running');
  });

  test('all editor mutations require CSRF and bounded JSON', async () => {
    const noCsrf = { 'Content-Type': 'application/json' };
    assert.equal((await ctx.admin('/api/v1/admin/config', { method: 'PUT', headers: noCsrf, body: '{}' })).status, 403);
    assert.equal((await ctx.admin('/api/v1/admin/config/validate', { method: 'POST', headers: noCsrf, body: '{}' })).status, 403);
    assert.equal((await ctx.admin('/api/v1/admin/config/reload', { method: 'POST', headers: noCsrf, body: '{}' })).status, 403);
    const huge = await ctx.admin('/api/v1/admin/config', { method: 'PUT', headers: headers(), body: JSON.stringify({ yaml: 'x'.repeat(400 * 1024) }) });
    assert.equal(huge.status, 413);
    assert.equal((await ctx.display('/api/v1/admin/config/raw')).status, 404, 'not on the display port');
    assert.equal(existsSync(path.join(dir, 'settings.yaml')), true);
  });
});

describe('recovering from a misconfigured start', () => {
  test('saving a valid configuration activates displays without restart', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'domuframe-recover-'));
    const file = path.join(dir, 'settings.yaml');
    writeFileSync(file, 'version: 1\ndisplays: {}\n');
    const ctx = await startApp({ config: parseSettings('version: 1\ndisplays: {}\n'), runtime: { settingsFile: file, dataDir: dir } });
    try {
      assert.equal((await ctx.display('/display/flur')).status, 503);
      const csrf = /name="domuframe-csrf" content="([^"]+)"/.exec(await (await ctx.admin('/')).text())?.[1] ?? '';
      const { hash } = await (await ctx.admin('/api/v1/admin/config/raw')).json();
      const res = await ctx.admin('/api/v1/admin/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-DomuFrame-CSRF': csrf },
        body: JSON.stringify({ yaml: EXAMPLE_YAML, baseHash: hash }),
      });
      assert.equal(res.status, 200);
      assert.equal((await ctx.display('/display/flur')).status, 200);
      assert.deepEqual(await (await ctx.display('/readyz')).json(), { status: 'ok' });
    } finally {
      await ctx.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
