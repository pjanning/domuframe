#!/usr/bin/env node
/**
 * Captures screenshots of all display modes at the specified test viewports
 * using mock data and a fixed clock. Output: docs/screenshots/ (or argv[2]).
 *
 *   npm run screenshots [-- <outDir>]
 *
 * Requires a Playwright Chromium (`npx playwright install chromium`).
 * These are emulated viewports; they do not replace tests on real devices.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createApp } from '../src/app.js';
import { parseSettings } from '../src/config/loader.js';
import { createLogger } from '../src/lib/log.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, '..', 'docs', 'screenshots'));
const FIXED_NOW = Date.parse('2026-12-01T17:26:00+01:00');

const SHOTS = [
  { display: 'flur', width: 600, height: 960 },
  { display: 'flur', width: 1200, height: 1920 },
  { display: 'kueche', width: 1024, height: 600 },
  { display: 'kueche', width: 1280, height: 800 },
];
const MODES = ['month', 'week', 'standby'];

const config = parseSettings(readFileSync(path.join(ROOT, 'examples', 'settings.example.yaml'), 'utf8'));
const app = createApp({
  config,
  runtime: {
    runtime: 'dev', dataDir: '', settingsFile: 'examples/settings.example.yaml', settingsExplicit: true,
    displayHost: '127.0.0.1', adminHost: '127.0.0.1', displayPort: 0, adminPort: 0, adminAllow: 'loopback', fakeNow: FIXED_NOW, logLevel: 'warn',
  },
  logger: createLogger({ level: 'warn' }),
  clock: { now: () => FIXED_NOW },
  version: 'screenshots',
});
const { displayPort } = await app.start();
await app.ready();
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
try {
  for (const shot of SHOTS) {
    const context = await browser.newContext({ viewport: { width: shot.width, height: shot.height }, hasTouch: true });
    const page = await context.newPage();
    for (const mode of MODES) {
      await page.goto(`http://127.0.0.1:${displayPort}/display/${shot.display}?mode=${mode}`);
      const file = path.join(OUT, `${shot.display}-${mode}-${shot.width}x${shot.height}.png`);
      await page.screenshot({ path: file });
      process.stdout.write(`${path.relative(process.cwd(), file)}\n`);
    }
    await context.close();
  }
  // Day agenda overlay and night mode, portrait reference size.
  const context = await browser.newContext({ viewport: { width: 600, height: 960 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${displayPort}/display/flur`);
  await page.click('td[data-v="2026-12-10"]');
  await page.waitForSelector('#r-day .dh');
  await page.screenshot({ path: path.join(OUT, 'flur-day-600x960.png') });
  process.stdout.write('flur-day-600x960.png\n');
  await context.close();
} finally {
  await browser.close();
  await app.stop();
}
