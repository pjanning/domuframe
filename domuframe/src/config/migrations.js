/**
 * Settings schema migrations. Each step upgrades a raw document from
 * version N to N+1 and must be pure and covered by tests. Migrations never
 * run destructively on disk: the store keeps the previous file as backup.
 * @module config/migrations
 */
import { SCHEMA_VERSION } from './schema.js';

/** @type {Record<number, (doc: Record<string, unknown>) => Record<string, unknown>>} */
export const MIGRATIONS = {
  // Example for future versions:
  // 1: (doc) => ({ ...doc, version: 2 }),
};

/**
 * @param {unknown} doc
 * @param {{migrations?: typeof MIGRATIONS, target?: number}} [options]
 * @returns {{ok: true, doc: Record<string, unknown>, migrated: boolean, from: number} | {ok: false, error: string}}
 */
export function migrate(doc, options = {}) {
  const migrations = options.migrations ?? MIGRATIONS;
  const target = options.target ?? SCHEMA_VERSION;
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    return { ok: false, error: 'settings must be a YAML mapping' };
  }
  let current = /** @type {Record<string, unknown>} */ (doc);
  const from = current.version;
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 1) {
    return { ok: false, error: 'settings.version must be a positive integer' };
  }
  if (from > target) {
    return { ok: false, error: `settings version ${from} is newer than supported version ${target}; update DomuFrame or restore a backup` };
  }
  for (let v = from; v < target; v += 1) {
    const step = migrations[v];
    if (!step) return { ok: false, error: `no migration available from version ${v}` };
    current = step(structuredClone(current));
    if (current.version !== v + 1) return { ok: false, error: `migration from version ${v} did not produce version ${v + 1}` };
  }
  return { ok: true, doc: current, migrated: from !== target, from };
}
