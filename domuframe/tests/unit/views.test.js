import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockHa } from '../../src/adapters/mock-ha.js';
import { createI18n } from '../../src/i18n.js';
import { esc } from '../../src/lib/html.js';
import { createLogger } from '../../src/lib/log.js';
import { createCache } from '../../src/services/cache.js';
import { createPoller } from '../../src/services/poller.js';
import { createSnapshotService, NavigationError } from '../../src/services/snapshots.js';
import { cellLimit, renderPage, renderRegions, renderThemeCss, renderViewJson } from '../../src/views/display.js';
import { renderAdminPage } from '../../src/views/admin.js';
import { exampleSettings } from '../helpers.js';

const NOW = Date.parse('2026-12-01T17:26:00+01:00');
const XSS = '<img src=x onerror=alert(1)>"\'&`';

/**
 * @param {Array<unknown>} extraEvents raw HA events for calendar.familie
 * @param {(d: any) => void} [mutate]
 */
async function buildModel(extraEvents = [], mutate) {
  const settings = exampleSettings(mutate);
  const base = createMockHa({ timeZone: 'Europe/Berlin', now: () => NOW });
  const adapter = {
    ...base,
    /** @type {typeof base.getCalendarEvents} */
    async getCalendarEvents(entity, start, end, opts) {
      const list = await base.getCalendarEvents(entity, start, end, opts);
      return entity === 'calendar.familie' ? [...list, ...extraEvents] : list;
    },
  };
  const cache = createCache();
  const clock = { now: () => NOW };
  const poller = createPoller({ settings, adapter, cache, clock, logger: createLogger({ level: 'silent' }) });
  await Promise.all(['calendars', 'sensors', 'weather'].map((j) => poller.runNow(j)));
  const i18n = createI18n(settings.server.language);
  const snapshots = createSnapshotService({ settings, cache, poller, clock, i18n });
  return { snapshots, i18n, settings };
}

test('esc escapes all HTML-significant characters', () => {
  assert.equal(esc(XSS), '&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;&#96;');
  assert.equal(esc(null), '');
});

test('malicious event titles are escaped in every region and the page', async () => {
  const { snapshots, i18n } = await buildModel([
    { summary: XSS, uid: 'xss', start: { dateTime: '2026-12-01T18:00:00' }, end: { dateTime: '2026-12-01T19:00:00' } },
  ]);
  const model = await snapshots.build('flur', { day: '2026-12-01' });
  assert.ok(model);
  const page = renderPage(model, i18n, { css: 'a.css', js: 'a.js', theme: 't.css', api: 'api', pollSeconds: 30, mode: 'month' });
  assert.equal(page.includes('<img src=x'), false);
  assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;'));
  const json = JSON.parse(renderViewJson(model, i18n));
  for (const region of Object.values(json.regions)) {
    assert.equal(/** @type {any} */ (region).html.includes('<img'), false);
  }
  assert.ok(json.regions.day.html.includes('&lt;img'));
});

test('page contains no inline script or style and loads only relative assets', async () => {
  const { snapshots, i18n } = await buildModel();
  const model = await snapshots.build('flur', {});
  assert.ok(model);
  const page = renderPage(model, i18n, { css: 'assets/s.css', js: 'assets/a.js', theme: 'flur/theme.css', api: '../api', pollSeconds: 30, mode: 'month' });
  assert.equal(/<script>|<script [^>]*>[^<]/.test(page), false);
  assert.equal(/\sstyle=|<style/.test(page), false);
  assert.equal(/(src|href)="(https?:)?\/\//.test(page), false);
  assert.ok(page.includes('data-mode="month"'));
});

test('regions are hashed by content and stable across renders', async () => {
  const { snapshots, i18n } = await buildModel();
  const a = renderRegions(/** @type {any} */ (await snapshots.build('flur', {})), i18n);
  const b = renderRegions(/** @type {any} */ (await snapshots.build('flur', {})), i18n);
  assert.deepEqual(a, b);
  const c = renderRegions(/** @type {any} */ (await snapshots.build('flur', { month: '2027-01' })), i18n);
  assert.notEqual(a.month.h, c.month.h);
  assert.equal(a.header.h, c.header.h);
});

test('month grid shows +N instead of silently dropping events', async () => {
  const busy = Array.from({ length: 7 }, (_, i) => ({ summary: `Busy ${i}`, uid: `b${i}`, start: { dateTime: `2026-12-15T0${i + 1}:00:00` } }));
  const { snapshots, i18n } = await buildModel(busy);
  const model = await snapshots.build('flur', {});
  assert.ok(model);
  const regions = renderRegions(model, i18n);
  const cell = /data-v="2026-12-15"[^>]*>([\s\S]*?)<\/td>/.exec(regions.month.html)?.[1] ?? '';
  const total = model.dayMap.get('2026-12-15')?.length ?? 0;
  const shown = (cell.match(/class="ev /g) ?? []).length;
  const more = Number(/\+(\d+)/.exec(cell)?.[1] ?? 0);
  assert.equal(shown + more, total);
  assert.equal(shown, cellLimit(model.month.weeks) - 1);
});

test('week view shows empty days and overflow button', async () => {
  const busy = Array.from({ length: 6 }, (_, i) => ({ summary: `W ${i}`, uid: `w${i}`, start: { dateTime: `2026-12-03T1${i}:00:00` } }));
  const { snapshots, i18n } = await buildModel(busy);
  const model = await snapshots.build('flur', { week: '2026-W49' });
  assert.ok(model);
  const html = renderRegions(model, i18n).week.html;
  assert.match(html, /data-act="day" data-v="2026-12-03">\d+ weitere/);
  const quiet = await snapshots.build('flur', { week: '2026-W51' });
  assert.ok(renderRegions(/** @type {any} */ (quiet), i18n).week.html.includes('Keine Termine'), 'fixture day 2026-12-18 is empty');
});

test('profile isolation: a display only sees its own calendars and sensors', async () => {
  const { snapshots } = await buildModel();
  const model = await snapshots.build('kueche', {});
  assert.ok(model);
  const snap = snapshots.toSnapshot(model).body;
  const calendarIds = new Set(/** @type {any[]} */ (snap.events).map((e) => e.calendarId));
  assert.deepEqual([...calendarIds].sort(), ['family', 'waste']);
  assert.deepEqual(/** @type {any[]} */ (snap.sensors).map((s) => s.id), ['pv_power', 'battery_soc']);
  const text = JSON.stringify(snap);
  assert.equal(text.includes('Synthetic description'), false);
  assert.equal(text.includes('Synthetic location'), false);
  assert.equal(text.includes('calendar.'), false, 'no entity ids leak to displays');
});

test('snapshot revision ignores volatile timestamps and follows data', async () => {
  const { snapshots } = await buildModel();
  const a = snapshots.toSnapshot(/** @type {any} */ (await snapshots.build('flur', {})));
  const b = snapshots.toSnapshot(/** @type {any} */ (await snapshots.build('flur', {})));
  assert.equal(a.revision, b.revision);
  const c = snapshots.toSnapshot(/** @type {any} */ (await snapshots.build('flur', { hidden: ['waste'] })));
  assert.notEqual(a.revision, c.revision);
});

test('navigation is bounded by the configured horizon', async () => {
  const { snapshots } = await buildModel();
  await assert.rejects(snapshots.build('flur', { month: '2028-12' }), NavigationError);
  await assert.rejects(snapshots.build('flur', { month: '2026-13' }), NavigationError);
  await assert.rejects(snapshots.build('flur', { week: '2026-W60' }), NavigationError);
  await assert.rejects(snapshots.build('flur', { day: '2030-01-01' }), NavigationError);
  const edge = await snapshots.build('flur', { month: '2027-12' });
  assert.equal(edge?.month.next, null);
  assert.equal(await snapshots.build('missing', {}), null);
});

test('night mode flag follows the profile window', async () => {
  const { snapshots } = await buildModel();
  const model = await snapshots.build('flur', {});
  assert.equal(model?.night, false);
});

test('theme CSS only contains validated colours', () => {
  const css = renderThemeCss(/** @type {any} */ ([{ index: 0, color: '#60a5fa' }, { index: 1, color: 'red;}body{display:none' }]));
  assert.ok(css.includes('.c0{border-left-color:#60a5fa}'));
  assert.equal(css.includes('display:none'), false);
});

test('admin page escapes configuration error messages', () => {
  const status = /** @type {any} */ ({
    version: '1', runtime: 'dev', dataSource: null, settingsFile: '/data/settings.yaml', displayPort: 8090,
    config: { ok: false, errors: [{ path: '<b>', message: XSS }] }, displays: [], polling: [], process: { rssBytes: 1 },
  });
  const html = renderAdminPage(status, createI18n('en'), { css: 'a.css', js: 'a.js' });
  assert.equal(html.includes('<img'), false);
  assert.ok(html.includes('&lt;b&gt;'));
});

test('standby shows the daily forecast and the header today\'s range', async () => {
  const { snapshots, i18n } = await buildModel();
  const model = await snapshots.build('flur', {});
  assert.ok(model);
  assert.equal(model.weather.forecast.length, 3);
  const regions = renderRegions(model, i18n);
  assert.match(regions.standby.html, /<table class="fc">/);
  assert.equal((regions.standby.html.match(/<td><span class="fd">/g) ?? []).length, 3);
  assert.match(regions.header.html, /\d+° \/ -?\d+°|\d+° \/ \u2212\d+°/);
  const snap = snapshots.toSnapshot(model).body;
  assert.equal(/** @type {any} */ (snap.weather).forecast.length, 3);
});

test('forecast can be disabled', async () => {
  const { snapshots, i18n } = await buildModel([], (d) => { d.weather.forecastDays = 0; });
  const model = await snapshots.build('flur', {});
  assert.ok(model);
  assert.equal(model.weather.forecast.length, 0);
  assert.equal(renderRegions(model, i18n).standby.html.includes('class="fc"'), false);
});
