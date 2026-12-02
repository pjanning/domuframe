/**
 * Settings editor for the admin UI (ADR 0010).
 *
 * - `read`: current file text plus a content hash.
 * - `check`: parse + validate without side effects.
 * - `save`: optimistic concurrency (the hash the editor loaded must still
 *   match the file, so parallel edits via Samba/SSH are never overwritten),
 *   validate, atomic write with `.previous` backup, then apply in memory.
 * - `reload`: re-read the file (after external edits) and apply it.
 *
 * Invalid content is never written and never activated. Operations are
 * serialized so two saves cannot interleave.
 *
 * @module services/config-editor
 */
import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseSettings } from '../config/loader.js';
import { MAX_SETTINGS_BYTES, writeAtomic } from '../config/store.js';

/**
 * @typedef {import('../config/loader.js').LoadResult} LoadResult
 * @typedef {import('../config/schema.js').ConfigError} ConfigError
 */

/**
 * @param {string} text
 * @returns {string}
 */
export const contentHash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 32);

/**
 * @param {object} deps
 * @param {string} deps.file
 * @param {(result: LoadResult) => LoadResult} deps.validate runtime checks (data-source gate)
 * @param {(result: LoadResult) => Promise<{ok: true} | {ok: false, errors: ConfigError[]}>} deps.apply
 */
export function createConfigEditor(deps) {
  let queue = Promise.resolve();
  /**
   * @template T
   * @param {() => Promise<T>} fn
   * @returns {Promise<T>}
   */
  const serialized = (fn) => {
    const run = queue.then(fn, fn);
    queue = run.then(() => undefined, () => undefined);
    return run;
  };

  /** @returns {Promise<{text: string, hash: string}>} */
  async function read() {
    let text = '';
    try {
      text = await fs.readFile(deps.file, 'utf8');
    } catch (err) {
      if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'ENOENT') throw err;
    }
    return { text, hash: contentHash(text) };
  }

  /**
   * @param {unknown} text
   * @returns {LoadResult}
   */
  function check(text) {
    if (typeof text !== 'string') return { ok: false, errors: [{ path: '$', message: 'YAML text required' }] };
    if (Buffer.byteLength(text) > MAX_SETTINGS_BYTES) return { ok: false, errors: [{ path: '$', message: 'settings exceed 256 KiB' }] };
    const parsed = parseSettings(text);
    return parsed.ok ? deps.validate(parsed) : parsed;
  }

  return {
    read,
    check,

    /**
     * @param {unknown} text
     * @param {unknown} baseHash hash of the version the editor started from
     * @returns {Promise<{ok: true, hash: string} | {ok: false, conflict: true, hash: string} | {ok: false, errors: ConfigError[]}>}
     */
    save(text, baseHash) {
      return serialized(async () => {
        const current = await read();
        if (baseHash !== current.hash) return { ok: false, conflict: true, hash: current.hash };
        const result = check(text);
        if (!result.ok) return { ok: false, errors: result.errors };
        await writeAtomic(deps.file, /** @type {string} */ (text));
        const applied = await deps.apply(result);
        if (!applied.ok) return applied;
        return { ok: true, hash: contentHash(/** @type {string} */ (text)) };
      });
    },

    /** @returns {Promise<{ok: true, hash: string} | {ok: false, errors: ConfigError[]}>} */
    reload() {
      return serialized(async () => {
        const current = await read();
        const result = check(current.text);
        if (!result.ok) return { ok: false, errors: result.errors };
        const applied = await deps.apply(result);
        return applied.ok ? { ok: true, hash: current.hash } : applied;
      });
    },
  };
}

/** @typedef {ReturnType<typeof createConfigEditor>} ConfigEditor */
