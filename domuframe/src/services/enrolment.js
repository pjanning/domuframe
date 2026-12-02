/**
 * Display enrolment and device credentials (SECURITY.md, ADR 0007).
 *
 * - The admin creates a one-time enrolment code for a display profile
 *   (8 characters, 10 minutes, memory only, one active code per display).
 * - A tablet exchanges the code for a random device token, delivered as an
 *   HttpOnly cookie. Only the SHA-256 hash of the token is persisted in
 *   `/data/displays.json` (mode 0600, atomic writes).
 * - Each device is bound to exactly one display profile and can be revoked.
 *
 * @module services/enrolment
 */
import { promises as fs } from 'node:fs';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { writeAtomic } from '../config/store.js';

export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_DEVICES = 50;
export const COOKIE_NAME = 'domuframe_device';
// No 0/O, 1/I/L: easy to type on a tablet.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DEVICE_ID_RE = /^d_[A-Za-z0-9_-]{12}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/**
 * @typedef {object} Device
 * @property {string} id
 * @property {string} display
 * @property {string} label
 * @property {string} tokenHash hex SHA-256
 * @property {string} createdAt ISO
 */

/**
 * @param {string} value
 * @returns {string}
 */
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/**
 * Normalizes user input ("abcd efgh", "ABCD-EFGH") to the canonical code.
 * @param {unknown} input
 * @returns {string | null}
 */
export function normalizeCode(input) {
  if (typeof input !== 'string' || input.length > 32) return null;
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-HJ-NP-Z2-9]{8}$/.test(code) ? code : null;
}

/**
 * Parses the device cookie value `<deviceId>.<token>`.
 * @param {string | undefined} header Cookie header
 * @returns {{deviceId: string, token: string} | null}
 */
export function readDeviceCookie(header) {
  if (typeof header !== 'string' || header.length > 4096) return null;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name !== COOKIE_NAME) continue;
    const [deviceId, token] = rest.join('=').split('.');
    if (DEVICE_ID_RE.test(deviceId ?? '') && TOKEN_RE.test(token ?? '')) return { deviceId, token };
    return null;
  }
  return null;
}

/**
 * @param {object} deps
 * @param {string | null} deps.file persistence path; null = memory only (tests)
 * @param {{now: () => number}} deps.clock
 * @param {import('../lib/log.js').Logger} deps.logger
 * @param {() => string[]} deps.displayIds currently configured display IDs
 */
export function createEnrolment(deps) {
  /** @type {Device[]} */
  let devices = [];
  /** @type {Map<string, {codeHash: string, expiresAt: number}>} display → pending code */
  const codes = new Map();
  /** @type {Map<string, number>} device id → last seen (memory only) */
  const lastSeen = new Map();
  let writes = Promise.resolve();
  let loadError = false;

  /**
   * Writes a device list. A failed write never blocks later writes (the
   * queue recovers), and the caller learns about the failure.
   * @param {Device[]} list
   */
  async function persist(list) {
    if (!deps.file) return;
    const file = deps.file;
    const content = `${JSON.stringify({ version: 1, devices: list }, null, 2)}\n`;
    const run = writes.catch(() => {}).then(() => writeAtomic(file, content)).then(() => undefined);
    writes = run;
    await run;
  }

  return {
    /** Loads devices; a corrupt file denies everyone instead of guessing. */
    async load() {
      if (!deps.file) return;
      try {
        const data = JSON.parse(await fs.readFile(deps.file, 'utf8'));
        if (data?.version !== 1 || !Array.isArray(data.devices)) throw new Error('unsupported format');
        devices = data.devices.filter((/** @type {any} */ d) => d && DEVICE_ID_RE.test(d.id) && typeof d.display === 'string'
          && /^[0-9a-f]{64}$/.test(d.tokenHash)).slice(0, MAX_DEVICES);
      } catch (err) {
        if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return;
        loadError = true;
        devices = [];
        deps.logger.error('device store unreadable; all displays are locked until devices are re-enrolled', { file: deps.file });
      }
    },

    get loadError() {
      return loadError;
    },

    /**
     * Creates (or replaces) the enrolment code of a display.
     * @param {string} display
     * @returns {{code: string, expiresAt: number}}
     */
    createCode(display) {
      if (!deps.displayIds().includes(display)) throw new RangeError('unknown display');
      let code = '';
      for (let i = 0; i < 8; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      const expiresAt = deps.clock.now() + CODE_TTL_MS;
      codes.set(display, { codeHash: sha256(code), expiresAt });
      return { code, expiresAt };
    },

    /**
     * Exchanges a code for a new device credential.
     * @param {unknown} input
     * @param {string} label
     * @returns {Promise<{ok: true, display: string, cookieValue: string, device: Device} | {ok: false, reason: 'invalid' | 'full'}>}
     */
    async redeem(input, label) {
      const code = normalizeCode(input);
      if (!code) return { ok: false, reason: 'invalid' };
      const hash = Buffer.from(sha256(code), 'hex');
      const now = deps.clock.now();
      let display = null;
      for (const [d, pending] of codes) {
        if (pending.expiresAt <= now) {
          codes.delete(d);
          continue;
        }
        if (timingSafeEqual(hash, Buffer.from(pending.codeHash, 'hex'))) display = d;
      }
      if (!display || !deps.displayIds().includes(display)) return { ok: false, reason: 'invalid' };
      if (devices.length >= MAX_DEVICES) return { ok: false, reason: 'full' };
      codes.delete(display);
      const token = randomBytes(32).toString('base64url');
      /** @type {Device} */
      const device = {
        id: `d_${randomBytes(9).toString('base64url')}`,
        display,
        label: label.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) || display,
        tokenHash: sha256(token),
        createdAt: new Date(now).toISOString(),
      };
      // A new device becomes valid only after it was stored durably.
      const next = [...devices, device];
      await persist(next);
      devices = next;
      return { ok: true, display, cookieValue: `${device.id}.${token}`, device };
    },

    /**
     * Verifies a device cookie for a display.
     * @param {string | undefined} cookieHeader
     * @param {string} display
     * @returns {{ok: true, deviceId: string} | {ok: false, status: 401 | 403, code: string}}
     */
    verify(cookieHeader, display) {
      const cookie = readDeviceCookie(cookieHeader);
      if (!cookie) return { ok: false, status: 401, code: 'enrolment_required' };
      const device = devices.find((d) => d.id === cookie.deviceId);
      const presented = Buffer.from(sha256(cookie.token), 'hex');
      if (!device || !timingSafeEqual(presented, Buffer.from(device.tokenHash, 'hex'))) {
        return { ok: false, status: 401, code: 'enrolment_required' };
      }
      if (device.display !== display) return { ok: false, status: 403, code: 'wrong_display' };
      lastSeen.set(device.id, deps.clock.now());
      return { ok: true, deviceId: device.id };
    },

    /**
     * @param {string} deviceId
     * @returns {Promise<boolean>}
     */
    async revoke(deviceId) {
      const before = devices.length;
      // Revocation takes effect in memory immediately (fail closed). If the
      // write fails, the error propagates so the admin sees it; the next
      // successful write stores the revocation.
      devices = devices.filter((d) => d.id !== deviceId);
      if (devices.length === before) return false;
      lastSeen.delete(deviceId);
      try {
        await persist(devices);
      } catch (err) {
        deps.logger.error('device revocation not persisted; it is active until restart', { device: deviceId });
        throw err;
      }
      return true;
    },

    /** Admin view: never includes token hashes. */
    list() {
      const now = deps.clock.now();
      return {
        devices: devices.map((d) => ({
          id: d.id,
          display: d.display,
          label: d.label,
          createdAt: d.createdAt,
          lastSeenAt: lastSeen.has(d.id) ? new Date(/** @type {number} */ (lastSeen.get(d.id))).toISOString() : null,
          orphaned: !deps.displayIds().includes(d.display),
        })),
        pendingCodes: [...codes].filter(([, c]) => c.expiresAt > now).map(([display, c]) => ({ display, expiresAt: new Date(c.expiresAt).toISOString() })),
      };
    },
  };
}

/** @typedef {ReturnType<typeof createEnrolment>} Enrolment */
