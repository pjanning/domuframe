#!/usr/bin/env node
/**
 * Soak test (ROADMAP M1/M5 "24 h stability"): runs the app in-process with
 * the mock adapter and short polling intervals while simulated displays
 * request views continuously (including month navigation and ETag
 * revalidation). Samples memory once per minute after a forced GC.
 *
 *   node --expose-gc scripts/soak.js [minutes=30] [displays=10] [outFile]
 *
 * Prints a CSV and a summary with the heap growth per hour (linear fit over
 * the second half of the run, after warm-up). This measures the server only;
 * WebView memory on a tablet must be measured on the device.
 */
import { writeFileSync } from 'node:fs';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/lib/log.js';
import { exampleSettings } from '../tests/helpers.js';

const minutes = Number(process.argv[2] ?? 30);
const clients = Number(process.argv[3] ?? 10);
const outFile = process.argv[4];
if (typeof global.gc !== 'function') {
  process.stderr.write('Run with: node --expose-gc scripts/soak.js\n');
  process.exit(1);
}

const settings = exampleSettings((d) => {
  d.homeAssistant.polling = { calendarsSeconds: 15, sensorsSeconds: 10, weatherSeconds: 60 };
});
const app = createApp({
  config: { ok: true, settings, migratedFrom: null },
  runtime: {
    runtime: 'dev', dataDir: '', settingsFile: '', settingsExplicit: true, displayHost: '127.0.0.1', adminHost: '127.0.0.1',
    displayPort: 0, adminPort: 0, adminAllow: 'loopback', fakeNow: null, logLevel: 'warn',
  },
  logger: createLogger({ level: 'warn' }),
  clock: { now: () => Date.now() },
  version: 'soak',
  displayRateLimit: { perMinute: 100000, burst: 100000 },
});
const { displayPort } = await app.start();
await app.ready();

const months = ['2026-11', '2026-12', '2027-01', '2027-02', '2027-06'];
let requests = 0;
let errors = 0;
let stopped = false;

/**
 * One simulated display: polls its view every second, keeps the ETag,
 * navigates months occasionally like a user would.
 * @param {number} index
 */
async function display(index) {
  const id = index % 2 ? 'flur' : 'kueche';
  let etag = '';
  let i = 0;
  while (!stopped) {
    i += 1;
    const month = months[Math.floor(i / 20 + index) % months.length];
    const url = `http://127.0.0.1:${displayPort}/api/v1/displays/${id}/view?month=${month}`;
    try {
      const res = await fetch(url, { headers: etag ? { 'If-None-Match': etag } : {} });
      if (res.status === 200) etag = res.headers.get('etag') ?? '';
      else if (res.status !== 304) errors += 1;
      await res.arrayBuffer();
      if (i % 30 === 0) await (await fetch(`http://127.0.0.1:${displayPort}/display/${id}`)).arrayBuffer();
      requests += 1;
    } catch {
      errors += 1;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/** @type {Array<{minute: number, rss: number, heap: number, requests: number}>} */
const samples = [];
const started = Date.now();
const workers = Array.from({ length: clients }, (_, i) => display(i));
const mib = (/** @type {number} */ n) => n / 1048576;

for (let m = 1; m <= minutes; m += 1) {
  await new Promise((r) => setTimeout(r, 60000));
  global.gc();
  const mem = process.memoryUsage();
  samples.push({ minute: m, rss: mib(mem.rss), heap: mib(mem.heapUsed), requests });
  process.stdout.write(`${m}\t${mib(mem.rss).toFixed(1)} MiB rss\t${mib(mem.heapUsed).toFixed(1)} MiB heap\t${requests} requests\t${errors} errors\n`);
}
stopped = true;
await Promise.all(workers);
await app.stop();

// Linear regression of heap over the second half (after warm-up).
const tail = samples.slice(Math.floor(samples.length / 2));
const n = tail.length;
const mx = tail.reduce((a, s) => a + s.minute, 0) / n;
const my = tail.reduce((a, s) => a + s.heap, 0) / n;
const slope = tail.reduce((a, s) => a + (s.minute - mx) * (s.heap - my), 0) / (tail.reduce((a, s) => a + (s.minute - mx) ** 2, 0) || 1);
const summary = `duration ${((Date.now() - started) / 60000).toFixed(1)} min, ${clients} displays, ${requests} requests, ${errors} errors, `
  + `heap ${samples[0].heap.toFixed(1)} → ${samples.at(-1)?.heap.toFixed(1)} MiB, rss ${samples[0].rss.toFixed(1)} → ${samples.at(-1)?.rss.toFixed(1)} MiB, `
  + `heap trend (2nd half) ${(slope * 60).toFixed(2)} MiB/h`;
process.stdout.write(`${summary}\n`);
if (outFile) writeFileSync(outFile, `minute,rss_mib,heap_mib,requests\n${samples.map((s) => `${s.minute},${s.rss.toFixed(2)},${s.heap.toFixed(2)},${s.requests}`).join('\n')}\n# ${summary}\n`);
