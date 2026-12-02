/**
 * Action audit log (ACTIONS.md): timestamp, display, device, action and
 * outcome — never tokens, cookies or calendar data. Appended as JSON lines
 * to `/data/audit.log` (mode 0600) with a simple size-based rotation, plus a
 * small in-memory ring for the admin page.
 * @module services/audit
 */
import { promises as fs } from 'node:fs';

export const MAX_AUDIT_BYTES = 512 * 1024;
export const RECENT_ENTRIES = 50;

/**
 * @typedef {object} AuditEntry
 * @property {string} at ISO timestamp
 * @property {string} display
 * @property {string | null} device enrolled device id (no secret)
 * @property {string} action
 * @property {string} outcome e.g. accepted, duplicate, cooldown, ha_error
 * @property {boolean | null} desired toggles only
 */

/**
 * @param {{file: string | null, clock: {now: () => number}, logger: import('../lib/log.js').Logger}} deps
 */
export function createAuditLog(deps) {
  /** @type {AuditEntry[]} */
  const recent = [];
  let writes = Promise.resolve();

  async function persist(/** @type {string} */ line) {
    if (!deps.file) return;
    const file = deps.file;
    try {
      const stat = await fs.stat(file).catch(() => null);
      if (stat && stat.size + line.length > MAX_AUDIT_BYTES) await fs.rename(file, `${file}.1`);
      await fs.appendFile(file, line, { mode: 0o600 });
    } catch (err) {
      deps.logger.warn('audit log write failed', { error: err instanceof Error ? err.message : 'unknown' });
    }
  }

  return {
    /**
     * @param {Omit<AuditEntry, 'at'>} entry
     * @returns {Promise<void>}
     */
    record(entry) {
      /** @type {AuditEntry} */
      const full = { at: new Date(deps.clock.now()).toISOString(), ...entry };
      recent.push(full);
      if (recent.length > RECENT_ENTRIES) recent.shift();
      deps.logger.info('action', { display: full.display, action: full.action, outcome: full.outcome });
      writes = writes.then(() => persist(`${JSON.stringify(full)}\n`));
      return writes;
    },

    /** Newest first. */
    recent() {
      return recent.slice().reverse();
    },
  };
}

/** @typedef {ReturnType<typeof createAuditLog>} AuditLog */
