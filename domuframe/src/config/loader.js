/**
 * Reads, parses, migrates and validates settings. Never throws for user
 * errors; returns a result object so the app can start in a visible
 * "configuration error" state instead of crash-looping.
 * @module config/loader
 */
import { promises as fs } from 'node:fs';
import { parse } from 'yaml';
import { migrate } from './migrations.js';
import { validateSettings } from './schema.js';
import { MAX_SETTINGS_BYTES } from './store.js';

/**
 * @typedef {import('./schema.js').Settings} Settings
 * @typedef {import('./schema.js').ConfigError} ConfigError
 * @typedef {{ok: true, settings: Settings, migratedFrom: number | null} | {ok: false, errors: ConfigError[]}} LoadResult
 */

/**
 * Parses YAML with conservative options: core schema only (no custom tags),
 * unique keys, bounded alias expansion.
 * @param {string} text
 * @returns {LoadResult}
 */
export function parseSettings(text) {
  if (Buffer.byteLength(text) > MAX_SETTINGS_BYTES) {
    return { ok: false, errors: [{ path: '$', message: 'settings file exceeds 256 KiB' }] };
  }
  let doc;
  try {
    doc = parse(text, { schema: 'core', uniqueKeys: true, maxAliasCount: 50, prettyErrors: false });
  } catch (err) {
    const message = err instanceof Error ? err.message.split('\n')[0] : 'invalid YAML';
    return { ok: false, errors: [{ path: '$', message: `YAML parse error: ${message}` }] };
  }
  const migrated = migrate(doc);
  if (!migrated.ok) return { ok: false, errors: [{ path: 'version', message: migrated.error }] };
  const result = validateSettings(migrated.doc);
  if (!result.ok) return { ok: false, errors: result.errors };
  return { ok: true, settings: result.value, migratedFrom: migrated.migrated ? migrated.from : null };
}

/**
 * @param {string} file
 * @returns {Promise<LoadResult>}
 */
export async function loadSettingsFile(file) {
  let text;
  try {
    const stat = await fs.stat(file);
    if (stat.size > MAX_SETTINGS_BYTES) {
      return { ok: false, errors: [{ path: '$', message: 'settings file exceeds 256 KiB' }] };
    }
    text = await fs.readFile(file, 'utf8');
  } catch (err) {
    const code = /** @type {NodeJS.ErrnoException} */ (err).code;
    return { ok: false, errors: [{ path: '$', message: code === 'ENOENT' ? 'settings file not found' : `cannot read settings file (${code ?? 'error'})` }] };
  }
  return parseSettings(text);
}

/**
 * Configuration view safe for the admin UI: no secrets exist in schema v1,
 * but the function is the single choke point for future redaction.
 * @param {Settings} settings
 * @returns {Record<string, unknown>}
 */
export function sanitizeSettings(settings) {
  return structuredClone(settings);
}
