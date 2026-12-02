import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stringify } from 'yaml';
import { loadSettingsFile, parseSettings, sanitizeSettings } from '../../src/config/loader.js';
import { migrate } from '../../src/config/migrations.js';
import { validateSettings } from '../../src/config/schema.js';
import { seedIfMissing, writeAtomic } from '../../src/config/store.js';
import { EXAMPLE_YAML, exampleDoc } from '../helpers.js';

/**
 * @param {(doc: any) => void} mutate
 * @returns {string[]} error paths
 */
function errorPaths(mutate) {
  const result = validateSettings(exampleDoc(mutate));
  return result.ok ? [] : result.errors.map((e) => e.path);
}

test('example settings are valid and normalized with defaults', () => {
  const result = parseSettings(EXAMPLE_YAML);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const s = result.settings;
  assert.equal(s.server.language, 'de');
  assert.equal(s.displays.flur.upcomingLimit, 5);
  assert.equal(s.displays.kueche.upcomingLimit, 4);
  assert.deepEqual(s.displays.flur.maxAlerts, { standby: 2, other: 3 });
  assert.equal(s.calendars[3].role, 'waste');
});

test('minimal settings get defaults', () => {
  const result = validateSettings({ version: 1, displays: { a: {} } });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.server.timezone, 'Europe/Berlin');
  assert.equal(result.value.homeAssistant.mode, 'mock');
  assert.equal(result.value.homeAssistant.maxConcurrency, 4);
  assert.deepEqual(result.value.displays.a.allowedModes, ['month', 'week', 'standby']);
  assert.equal(result.value.displays.a.idleSeconds, 120);
});

test('unknown keys are rejected at every level', () => {
  assert.deepEqual(errorPaths((d) => { d.extra = 1; }), ['$.extra']);
  assert.deepEqual(errorPaths((d) => { d.calendars[0].foo = 1; }), ['calendars[0].foo']);
  assert.deepEqual(errorPaths((d) => { d.displays.flur.bar = 1; }), ['displays.flur.bar']);
});

test('types, colors, ids, entity ids and bounds are validated', () => {
  assert.ok(errorPaths((d) => { d.calendars[0].color = 'red'; }).includes('calendars[0].color'));
  assert.ok(errorPaths((d) => { d.calendars[0].color = '#12345'; }).includes('calendars[0].color'));
  assert.ok(errorPaths((d) => { d.calendars[0].id = 'Bad Id'; }).includes('calendars[0].id'));
  assert.ok(errorPaths((d) => { d.calendars[0].entity = 'sensor.x'; }).includes('calendars[0].entity'));
  assert.ok(errorPaths((d) => { d.homeAssistant.polling.calendarsSeconds = 1; }).includes('homeAssistant.polling.calendarsSeconds'));
  assert.ok(errorPaths((d) => { d.homeAssistant.maxConcurrency = 2.5; }).includes('homeAssistant.maxConcurrency'));
  assert.ok(errorPaths((d) => { d.server.timezone = 'Nowhere/City'; }).includes('server.timezone'));
  assert.ok(errorPaths((d) => { d.server.locale = 'fr-FR'; }).includes('server.locale'));
  assert.ok(errorPaths((d) => { d.server.adminPort = 8090; }).includes('server.adminPort'));
  assert.ok(errorPaths((d) => { d.calendars[0].label = 'x\u0007y'; }).includes('calendars[0].label'));
});

test('duplicate ids and unknown references are rejected', () => {
  assert.ok(errorPaths((d) => { d.calendars[1].id = 'person_a'; }).includes('calendars[1].id'));
  assert.ok(errorPaths((d) => { d.displays.flur.calendars = ['nope']; }).includes('displays.flur.calendars[0]'));
  assert.ok(errorPaths((d) => { d.displays.flur.sensors = ['room_temp', 'room_temp']; }).includes('displays.flur.sensors[1]'));
  assert.ok(errorPaths((d) => { d.alerts[0].calendar = 'missing'; }).includes('alerts[0].calendar'));
});

test('modes and time windows are validated', () => {
  assert.ok(errorPaths((d) => { d.displays.flur.allowedModes = ['week']; }).includes('displays.flur.defaultMode'));
  assert.ok(errorPaths((d) => { d.displays.flur.allowedModes = ['agenda']; }).includes('displays.flur.allowedModes[0]'));
  assert.ok(errorPaths((d) => { d.displays.flur.allowedModes = []; }).includes('displays.flur.allowedModes'));
  assert.ok(errorPaths((d) => { d.displays.flur.night = { start: '25:00', end: '06:00' }; }).includes('displays.flur.night.start'));
  assert.ok(errorPaths((d) => { d.displays.flur.night = { start: '06:00', end: '06:00' }; }).includes('displays.flur.night'));
  assert.ok(errorPaths((d) => { d.displays.flur.idleSeconds = 2; }).includes('displays.flur.idleSeconds'));
  assert.deepEqual(errorPaths((d) => { d.displays.flur.idleSeconds = 0; }), []);
});

test('alert rules are type-checked', () => {
  assert.ok(errorPaths((d) => { d.alerts[0].type = 'script'; }).includes('alerts[0].type'));
  assert.ok(errorPaths((d) => { delete d.alerts[3].above; }).includes('alerts[3]'));
  assert.ok(errorPaths((d) => { delete d.alerts[2].title; }).includes('alerts[2].title'));
  assert.ok(errorPaths((d) => { d.alerts[1].calendar = 'waste'; }).includes('alerts[1].calendar'), 'keys of other rule types are unknown');
  assert.ok(errorPaths((d) => { d.alerts[0].showAfter = '5pm'; }).includes('alerts[0].showAfter'));
});

test('cast metadata requires a media player when enabled', () => {
  assert.ok(errorPaths((d) => { d.displays.kueche.cast = { enabled: true }; }).includes('displays.kueche.cast.mediaPlayer'));
});

test('actions: allowlisted domains and services only, explicit assignment', () => {
  const ok = (/** @type {any[]} */ actions, assign = actions.map((a) => a.id)) => errorPaths((d) => { d.actions = actions; d.displays.flur.actions = assign; });
  assert.deepEqual(ok([
    { id: 'night', type: 'trigger', label: 'Gute Nacht', entity: 'script.gute_nacht', service: 'script.turn_on', confirm: true },
    { id: 'test', type: 'toggle', label: 'Test', entity: 'input_boolean.domuframe_test' },
    { id: 'week', type: 'navigation', label: 'Woche', target: 'week' },
  ]), []);
  assert.ok(ok([{ id: 'x', type: 'toggle', label: 'Tor', entity: 'lock.front_door' }]).includes('actions[0].entity'), 'locks excluded');
  assert.ok(ok([{ id: 'x', type: 'trigger', label: 'Tor', entity: 'cover.garage' }]).includes('actions[0].entity'), 'covers excluded');
  assert.ok(ok([{ id: 'x', type: 'trigger', label: 'x', entity: 'light.kueche' }]).includes('actions[0].entity'), 'lights only as toggle');
  for (const entity of ['constructor.x', '__proto__.x', 'hasOwnProperty.x']) {
    assert.ok(ok([{ id: 'x', type: 'trigger', label: 'x', entity }]).includes('actions[0].entity'), entity);
  }
  assert.ok(ok([{ id: 'x', type: 'trigger', label: 'x', entity: 'script.a', service: 'script.reload' }]).includes('actions[0].service'));
  assert.ok(ok([{ id: 'x', type: 'toggle', label: 'x', entity: 'switch.a', service: 'switch.toggle' }]).includes('actions[0].service'));
  assert.ok(ok([{ id: 'x', type: 'trigger', label: 'x', entity: 'script.a', service_data: { a: 1 } }]).includes('actions[0].service_data'));
  assert.ok(ok([{ id: 'x', type: 'trigger', label: 'x', entity: 'script.a', modes: ['standby'] }]).includes('actions[0].modes[0]'), 'never in standby');
  assert.ok(ok([{ id: 'x', type: 'navigation', label: 'x', target: 'week', entity: 'script.a' }]).includes('actions[0].entity'));
  assert.ok(ok([{ id: 'x', type: 'trigger', label: 'x', entity: 'script.a' }], ['nope']).includes('displays.flur.actions[0]'));
  assert.ok(errorPaths((d) => {
    d.actions = [{ id: 'x', type: 'trigger', label: 'x', entity: 'script.a' }];
    d.displays.kueche.actions = ['x'];
  }).includes('displays.kueche.actions'), 'cast profiles are read-only');
});

test('at least one display is required', () => {
  assert.ok(errorPaths((d) => { d.displays = {}; }).includes('displays'));
  assert.ok(errorPaths((d) => { d.displays = { 'Bad ID': {} }; }).includes('displays.Bad ID'));
});

test('YAML parse errors, duplicate keys and wrong root types are reported', () => {
  const bad = parseSettings('version: 1\ndisplays: [');
  assert.equal(bad.ok, false);
  const dup = parseSettings('version: 1\nversion: 1\ndisplays: {a: {}}');
  assert.equal(dup.ok, false);
  assert.equal(parseSettings('- 1').ok, false);
  assert.equal(parseSettings('').ok, false);
});

test('YAML custom tags are not interpreted', () => {
  const result = parseSettings('version: 1\ndisplays: {a: {theme: !!js/function "x"}}');
  assert.equal(result.ok, false);
});

test('alias bombs are bounded', () => {
  const lines = ['version: 1', 'a: &a [x, x, x, x, x, x, x, x, x, x]'];
  for (let i = 0; i < 8; i += 1) lines.push(`${String.fromCharCode(98 + i)}: &${String.fromCharCode(98 + i)} [${Array(10).fill(`*${String.fromCharCode(97 + i)}`).join(', ')}]`);
  assert.equal(parseSettings(lines.join('\n')).ok, false);
});

test('migrations: version handling', () => {
  assert.equal(migrate({ version: 1 }).ok, true);
  assert.deepEqual(migrate({ version: 2 }), { ok: false, error: 'settings version 2 is newer than supported version 1; update DomuFrame or restore a backup' });
  assert.equal(migrate({}).ok, false);
  assert.equal(migrate([]).ok, false);
  const chain = migrate({ version: 1, a: 1 }, { target: 3, migrations: { 1: (d) => ({ ...d, version: 2, b: 2 }), 2: (d) => ({ ...d, version: 3 }) } });
  assert.deepEqual(chain, { ok: true, doc: { version: 3, a: 1, b: 2 }, migrated: true, from: 1 });
  assert.equal(migrate({ version: 1 }, { target: 2, migrations: {} }).ok, false);
  assert.equal(migrate({ version: 1 }, { target: 2, migrations: { 1: (d) => d } }).ok, false, 'migration must bump version');
});

test('atomic write keeps a previous version with restrictive permissions', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'domuframe-store-'));
  try {
    const file = path.join(dir, 'settings.yaml');
    assert.equal((await writeAtomic(file, 'a: 1\n')).backup, null);
    const second = await writeAtomic(file, 'a: 2\n');
    assert.equal(second.backup, `${file}.previous`);
    assert.equal(readFileSync(file, 'utf8'), 'a: 2\n');
    assert.equal(readFileSync(`${file}.previous`, 'utf8'), 'a: 1\n');
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
    await assert.rejects(writeAtomic(file, 'x'.repeat(300 * 1024)), RangeError);
    assert.equal(readFileSync(file, 'utf8'), 'a: 2\n', 'failed write leaves file untouched');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('seeding never overwrites an existing file', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'domuframe-seed-'));
  try {
    const template = path.join(dir, 'template.yaml');
    const file = path.join(dir, 'data', 'settings.yaml');
    writeFileSync(template, 'version: 1\n');
    const legacy = path.join(dir, 'legacy.yaml');
    writeFileSync(legacy, 'version: 1 # legacy\n');
    assert.equal(await seedIfMissing(file, template, [path.join(dir, 'missing.yaml'), legacy]), legacy);
    assert.equal(readFileSync(file, 'utf8'), 'version: 1 # legacy\n');
    rmSync(file);
    assert.equal(await seedIfMissing(file, template), 'template');
    writeFileSync(file, 'custom: true\n');
    assert.equal(await seedIfMissing(file, template), false);
    assert.equal(readFileSync(file, 'utf8'), 'custom: true\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('loading a missing or invalid file returns errors instead of throwing', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'domuframe-load-'));
  try {
    const missing = await loadSettingsFile(path.join(dir, 'none.yaml'));
    assert.equal(missing.ok, false);
    const file = path.join(dir, 's.yaml');
    writeFileSync(file, stringify(exampleDoc()));
    assert.equal((await loadSettingsFile(file)).ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sanitized settings are a deep copy', () => {
  const result = parseSettings(EXAMPLE_YAML);
  assert.ok(result.ok);
  if (!result.ok) return;
  const copy = sanitizeSettings(result.settings);
  copy.calendars[0].label = 'changed';
  assert.equal(result.settings.calendars[0].label, 'Person A');
});

test('up to six sensors per display', () => {
  const six = errorPaths((d) => {
    for (let i = 0; i < 3; i += 1) d.sensors.push({ id: `extra${i}`, entity: `sensor.extra_${i}`, label: `Extra ${i}` });
    d.displays.flur.sensors = d.sensors.map((/** @type {any} */ s) => s.id);
  });
  assert.deepEqual(six, []);
  assert.ok(errorPaths((d) => {
    for (let i = 0; i < 4; i += 1) d.sensors.push({ id: `extra${i}`, entity: `sensor.extra_${i}`, label: `Extra ${i}` });
    d.displays.flur.sensors = d.sensors.map((/** @type {any} */ s) => s.id);
  }).includes('displays.flur.sensors'));
});
