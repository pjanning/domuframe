import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CODE_TTL_MS, COOKIE_NAME, createEnrolment, normalizeCode, readDeviceCookie } from '../../src/services/enrolment.js';
import { createLogger } from '../../src/lib/log.js';

const logger = createLogger({ level: 'silent' });

/** @param {string | null} file */
function setup(file = null) {
  let now = Date.parse('2026-12-01T12:00:00Z');
  const enrolment = createEnrolment({ file, clock: { now: () => now }, logger, displayIds: () => ['flur', 'kueche'] });
  return { enrolment, advance: (/** @type {number} */ ms) => { now += ms; } };
}

/** @param {string} value */
const cookie = (value) => `other=1; ${COOKIE_NAME}=${value}`;

test('codes are normalized leniently and validated strictly', () => {
  assert.equal(normalizeCode('abcd-efgh'), 'ABCDEFGH');
  assert.equal(normalizeCode(' ABCD EFGH '), 'ABCDEFGH');
  assert.equal(normalizeCode('ABCDEFG1'), null, 'ambiguous characters are not part of the alphabet');
  assert.equal(normalizeCode('ABC'), null);
  assert.equal(normalizeCode(null), null);
});

test('device cookies are parsed defensively', () => {
  assert.equal(readDeviceCookie(undefined), null);
  assert.equal(readDeviceCookie(`${COOKIE_NAME}=garbage`), null);
  assert.equal(readDeviceCookie(`${COOKIE_NAME}=d_abc.def`), null);
  const token = 'a'.repeat(43);
  assert.deepEqual(readDeviceCookie(cookie(`d_abcdefghijkl.${token}`)), { deviceId: 'd_abcdefghijkl', token });
});

test('a code enrols exactly one device for its display', async () => {
  const { enrolment } = setup();
  const { code } = enrolment.createCode('flur');
  assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
  const first = await enrolment.redeem(code.toLowerCase(), 'Flur-Tablet');
  assert.ok(first.ok);
  if (!first.ok) return;
  assert.equal(first.display, 'flur');
  assert.equal((await enrolment.redeem(code, 'again')).ok, false, 'codes are single use');
  assert.deepEqual(enrolment.verify(cookie(first.cookieValue), 'flur'), { ok: true, deviceId: first.device.id });
  assert.deepEqual(enrolment.verify(cookie(first.cookieValue), 'kueche'), { ok: false, status: 403, code: 'wrong_display' });
});

test('expired, replaced and wrong codes are rejected', async () => {
  const { enrolment, advance } = setup();
  const old = enrolment.createCode('flur').code;
  const current = enrolment.createCode('flur').code;
  assert.equal((await enrolment.redeem(old, '')).ok, old === current);
  const late = enrolment.createCode('kueche').code;
  advance(CODE_TTL_MS + 1);
  assert.equal((await enrolment.redeem(late, '')).ok, false);
  assert.equal((await enrolment.redeem('ABCDEFGH', '')).ok, false);
  assert.throws(() => enrolment.createCode('unknown'), RangeError);
});

test('tampered tokens and unknown devices are unauthorized', async () => {
  const { enrolment } = setup();
  const result = await enrolment.redeem(enrolment.createCode('flur').code, '');
  assert.ok(result.ok);
  if (!result.ok) return;
  const [id, token] = result.cookieValue.split('.');
  const flipped = `${id}.${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
  assert.equal(enrolment.verify(cookie(flipped), 'flur').ok, false);
  assert.equal(enrolment.verify(cookie(`d_AAAAAAAAAAAA.${token}`), 'flur').ok, false);
  assert.equal(enrolment.verify(undefined, 'flur').ok, false);
});

test('revocation takes effect immediately', async () => {
  const { enrolment } = setup();
  const result = await enrolment.redeem(enrolment.createCode('flur').code, '');
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(await enrolment.revoke(result.device.id), true);
  assert.equal(enrolment.verify(cookie(result.cookieValue), 'flur').ok, false);
  assert.equal(await enrolment.revoke(result.device.id), false);
});

test('the admin list never contains secrets', async () => {
  const { enrolment } = setup();
  const result = await enrolment.redeem(enrolment.createCode('flur').code, '<b>Hall</b>\u0007');
  assert.ok(result.ok);
  const list = JSON.stringify(enrolment.list());
  assert.equal(list.includes('tokenHash'), false);
  if (result.ok) assert.equal(list.includes(result.cookieValue.split('.')[1]), false);
  assert.equal(enrolment.list().devices[0].label, '<b>Hall</b>', 'control characters stripped, HTML escaped at render time');
});

test('only token hashes are persisted, with restrictive permissions, and survive restarts', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'domuframe-devices-'));
  try {
    const file = path.join(dir, 'displays.json');
    const a = setup(file);
    const result = await a.enrolment.redeem(a.enrolment.createCode('flur').code, 'Tablet');
    assert.ok(result.ok);
    if (!result.ok) return;
    const stored = readFileSync(file, 'utf8');
    assert.equal(stored.includes(result.cookieValue.split('.')[1]), false, 'raw token never stored');
    assert.match(stored, /"tokenHash": "[0-9a-f]{64}"/);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
    const b = setup(file);
    await b.enrolment.load();
    assert.equal(b.enrolment.verify(cookie(result.cookieValue), 'flur').ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a corrupt device store locks all displays instead of guessing', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'domuframe-devices-'));
  try {
    const file = path.join(dir, 'displays.json');
    writeFileSync(file, '{not json');
    const { enrolment } = setup(file);
    await enrolment.load();
    assert.equal(enrolment.loadError, true);
    assert.equal(enrolment.list().devices.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
