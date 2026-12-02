/**
 * Process entry point: environment, settings, lifecycle and signals only.
 * @module main
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadSettingsFile } from './config/loader.js';
import { seedIfMissing } from './config/store.js';
import { createLogger } from './lib/log.js';
import { createClock, haCredentials, resolveRuntime } from './runtime/env.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE_SETTINGS = path.join(ROOT, 'examples', 'settings.example.yaml');
const SHUTDOWN_TIMEOUT_MS = 5000;

async function main() {
  const version = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  let runtime;
  try {
    runtime = resolveRuntime(process.env, { cwd: process.cwd() });
  } catch (err) {
    process.stderr.write(`DomuFrame: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  const logger = createLogger({ level: runtime.logLevel });
  logger.info('starting DomuFrame', { version, runtime: runtime.runtime, node: process.version });

  if (!runtime.settingsExplicit) {
    try {
      const seeded = await seedIfMissing(runtime.settingsFile, EXAMPLE_SETTINGS, runtime.legacySettingsFile ? [runtime.legacySettingsFile] : []);
      if (seeded) logger.info('created settings', { file: runtime.settingsFile, from: seeded === 'template' ? 'example' : seeded });
    } catch (err) {
      logger.error('cannot create settings file', { file: runtime.settingsFile, error: err instanceof Error ? err.message : 'unknown' });
    }
  }

  const config = await loadSettingsFile(runtime.settingsFile);
  if (!config.ok) {
    for (const e of config.errors) logger.error('invalid settings', { at: e.path, reason: e.message });
  }

  const ha = haCredentials(process.env, runtime);
  const app = createApp({ config, runtime, logger, clock: createClock(runtime.fakeNow), version, ha });
  logger.info('data source', { mode: app.config.ok ? app.config.settings.homeAssistant.mode : 'none', auth: ha ? ha.kind : 'none' });
  if (!app.config.ok && config.ok) {
    for (const e of app.config.errors) logger.error('invalid settings', { at: e.path, reason: e.message });
  }
  const ports = await app.start();
  logger.info('display listener ready', { host: runtime.displayHost, port: ports.displayPort });
  logger.info('admin listener ready', { host: runtime.adminHost, port: ports.adminPort, allow: runtime.adminAllow });
  if (app.config.ok) {
    for (const id of Object.keys(app.config.settings.displays)) {
      logger.info('display profile', { id, path: `/display/${id}` });
    }
  }

  let stopping = false;
  const shutdown = async (/** @type {string} */ signal) => {
    if (stopping) return;
    stopping = true;
    logger.info('shutting down', { signal });
    const force = setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS);
    force.unref();
    await app.stop();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  process.stderr.write(`DomuFrame failed to start: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
