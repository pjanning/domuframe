/**
 * Shared test helpers. All data is synthetic.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';
import { parseSettings } from '../src/config/loader.js';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/lib/log.js';

export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const EXAMPLE_YAML = readFileSync(path.join(APP_ROOT, 'examples', 'settings.example.yaml'), 'utf8');
export const TZ = 'Europe/Berlin';

/**
 * Example settings document with optional deep modifications.
 * @param {(doc: any) => void} [mutate]
 * @returns {any}
 */
export function exampleDoc(mutate) {
  const doc = parse(EXAMPLE_YAML);
  mutate?.(doc);
  return doc;
}

/**
 * @param {(doc: any) => void} [mutate]
 * @returns {import('../src/config/schema.js').Settings}
 */
export function exampleSettings(mutate) {
  const result = parseSettings(stringify(exampleDoc(mutate)));
  if (!result.ok) throw new Error(`invalid test settings: ${JSON.stringify(result.errors)}`);
  return result.settings;
}

/** @returns {import('../src/runtime/env.js').Runtime} */
export function testRuntime(overrides = {}) {
  return {
    runtime: 'dev',
    dataDir: '',
    settingsFile: 'test.yaml',
    settingsExplicit: true,
    displayHost: '127.0.0.1',
    adminHost: '127.0.0.1',
    displayPort: 0,
    adminPort: 0,
    adminAllow: 'loopback',
    fakeNow: null,
    logLevel: 'silent',
    ...overrides,
  };
}

/**
 * Starts an app on ephemeral ports.
 * @param {{config?: import('../src/config/loader.js').LoadResult, now?: number, adapter?: any, runtime?: object, displayRateLimit?: {perMinute: number, burst: number}, actionRateLimit?: {perMinute: number, burst: number}, ha?: any}} [opts]
 */
export async function startApp(opts = {}) {
  let now = opts.now ?? Date.parse('2026-12-01T17:26:00+01:00');
  const clock = { now: () => now };
  const app = createApp({
    config: opts.config ?? { ok: true, settings: exampleSettings(), migratedFrom: null },
    runtime: testRuntime(opts.runtime),
    logger: createLogger({ level: 'silent' }),
    clock,
    version: 'test',
    adapter: opts.adapter,
    displayRateLimit: opts.displayRateLimit,
    ha: opts.ha,
    actionRateLimit: opts.actionRateLimit,
  });
  const ports = await app.start();
  await app.ready();
  return {
    app,
    ports,
    setNow: (/** @type {number} */ value) => {
      now = value;
    },
    display: (/** @type {string} */ p, /** @type {RequestInit} */ init) => fetch(`http://127.0.0.1:${ports.displayPort}${p}`, init),
    admin: (/** @type {string} */ p, /** @type {RequestInit} */ init) => fetch(`http://127.0.0.1:${ports.adminPort}${p}`, init),
    stop: () => app.stop(),
  };
}
