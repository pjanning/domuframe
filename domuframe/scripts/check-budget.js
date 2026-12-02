#!/usr/bin/env node
/**
 * Asset budget gate (PRODUCT.md §9, ROADMAP M1): initial display load
 * (HTML + CSS + theme CSS + JS, icons are inline) must stay at or below
 * 50 KiB gzip with representative fixture data. Prints raw and compressed
 * sizes per display profile.
 *
 * Measures what the server actually sends: the page is fetched from an
 * in-process app with the mock adapter and a fixed clock.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createApp } from '../src/app.js';
import { parseSettings } from '../src/config/loader.js';
import { createLogger } from '../src/lib/log.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUDGET_BYTES = 50 * 1024;
const FIXED_NOW = Date.parse('2026-12-10T17:30:00+01:00'); // busy fixture day

const config = parseSettings(readFileSync(path.join(ROOT, 'examples', 'settings.example.yaml'), 'utf8'));
if (!config.ok) throw new Error('example settings invalid');
const app = createApp({
  config,
  runtime: {
    runtime: 'dev', dataDir: '', settingsFile: '', settingsExplicit: true, displayHost: '127.0.0.1', adminHost: '127.0.0.1',
    displayPort: 0, adminPort: 0, adminAllow: 'loopback', fakeNow: FIXED_NOW, logLevel: 'warn',
  },
  logger: createLogger({ level: 'warn' }),
  clock: { now: () => FIXED_NOW },
  version: 'budget',
});
const { displayPort } = await app.start();
await app.ready();

/**
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
async function get(url) {
  const res = await fetch(`http://127.0.0.1:${displayPort}${url}`);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

let failed = false;
const kib = (/** @type {number} */ n) => `${(n / 1024).toFixed(1).padStart(6)} KiB`;
try {
  for (const id of Object.keys(config.settings.displays)) {
    const html = await get(`/display/${id}`);
    const text = html.toString('utf8');
    const refs = [...text.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    /** @type {Array<[string, Buffer]>} */
    const parts = [['html', html]];
    for (const ref of refs) parts.push([ref.split('?')[0], await get(new URL(ref, `http://x/display/${id}`).pathname)]);
    let raw = 0;
    let gz = 0;
    process.stdout.write(`Display "${id}":\n`);
    for (const [name, body] of parts) {
      const z = gzipSync(body, { level: 9 }).length;
      raw += body.length;
      gz += z;
      process.stdout.write(`  ${name.padEnd(34)} raw ${kib(body.length)}  gzip ${kib(z)}\n`);
    }
    const ok = gz <= BUDGET_BYTES;
    failed = failed || !ok;
    process.stdout.write(`  ${'total'.padEnd(34)} raw ${kib(raw)}  gzip ${kib(gz)}  budget ${kib(BUDGET_BYTES)}  ${ok ? 'OK' : 'OVER BUDGET'}\n`);
    const external = refs.filter((r) => /^(https?:)?\/\//.test(r));
    if (external.length) {
      failed = true;
      process.stdout.write(`  external references found: ${external.join(', ')}\n`);
    }
  }
} finally {
  await app.stop();
}
// exitCode instead of process.exit(): avoids a libuv assertion on Windows
// when keep-alive sockets are still closing.
process.exitCode = failed ? 1 : 0;
