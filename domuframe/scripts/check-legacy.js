#!/usr/bin/env node
/**
 * Legacy compatibility gate for the display client (ADR 0002).
 *
 * 1. Parses every display script and the served bundle with acorn in strict
 *    ECMAScript 5 mode (no ES2015+ syntax can slip through).
 * 2. Rejects APIs that are not guaranteed on old Android WebViews.
 * 3. Rejects CSS features the display must not depend on.
 * 4. Rejects inline scripts/styles in server-rendered display HTML.
 *
 * Exit code 1 on any finding. This is a static check; it does not replace
 * testing on a real Android WebView.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as acorn from 'acorn';
import { loadAssets } from '../src/http/assets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DISPLAY = path.join(ROOT, 'public', 'display');
const VIEWS = path.join(ROOT, 'src', 'views', 'display.js');

const FORBIDDEN_JS = [
  [/\bfetch\s*\(/, 'fetch()'],
  // Feature detection (typeof window.Promise) is allowed; any other use is not.
  [/(?<!typeof window\.)\bPromise\b/, 'Promise'],
  [/\.classList\b/, 'classList'],
  [/\.dataset\b/, 'dataset'],
  [/\brequestAnimationFrame\b/, 'requestAnimationFrame'],
  [/\bIntl\./, 'Intl (dates are formatted on the server)'],
  [/\.toLocale(Date|Time)?String\b/, 'toLocale*String'],
  [/\bWebSocket\b/, 'WebSocket'],
  [/\beval\s*\(/, 'eval'],
  [/\bnew\s+Function\b/, 'new Function'],
  [/\.insertAdjacentHTML\b/, 'insertAdjacentHTML'],
  [/\bdocument\.write\b/, 'document.write'],
];

const FORBIDDEN_CSS = [
  [/display\s*:\s*(inline-)?grid\b/, 'CSS grid'],
  [/\bgrid-template/, 'CSS grid'],
  [/var\(\s*--/, 'custom properties'],
  [/^\s*--[\w-]+\s*:/m, 'custom properties'],
  [/(^|[;{\s])(row-|column-)?gap\s*:/, 'gap (flex/grid gap)'],
  [/@supports\b/, '@supports'],
  [/\bclamp\(|\bmin\(|\bmax\(/, 'CSS math functions'],
  [/position\s*:\s*sticky/, 'position: sticky'],
  [/:is\(|:where\(|:has\(/, 'modern selectors'],
  [/backdrop-filter|filter\s*:\s*blur|box-shadow|text-shadow/, 'shadows/blur (design rule)'],
  [/@keyframes|animation\s*:|transition\s*:/, 'animation/transition (design rule)'],
  [/@import\b|url\(\s*['"]?https?:/, 'external resources'],
];

/** @type {string[]} */
const failures = [];

/**
 * @param {string} name
 * @param {string} source
 */
function checkScript(name, source) {
  try {
    acorn.parse(source, { ecmaVersion: 5, sourceType: 'script', allowReserved: false });
  } catch (err) {
    failures.push(`${name}: not valid ES5 — ${err instanceof Error ? err.message : String(err)}`);
  }
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const [re, label] of FORBIDDEN_JS) {
    if (re.test(code)) failures.push(`${name}: uses ${label}`);
  }
}

const scripts = readdirSync(DISPLAY).filter((f) => f.endsWith('.js'));
for (const file of scripts) checkScript(`public/display/${file}`, readFileSync(path.join(DISPLAY, file), 'utf8'));
const assets = loadAssets();
checkScript(`bundle ${assets.display.js.name}`, assets.display.js.body.toString('utf8'));

const css = readFileSync(path.join(DISPLAY, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
for (const [re, label] of FORBIDDEN_CSS) {
  if (re.test(css)) failures.push(`public/display/styles.css: uses ${label}`);
}

const views = readFileSync(VIEWS, 'utf8');
if (/<script>|<script\s+(?!src=)/.test(views)) failures.push('src/views/display.js: inline <script>');
if (/<style\b|\sstyle="/.test(views)) failures.push('src/views/display.js: inline style');

if (failures.length) {
  process.stderr.write(`Legacy check failed:\n${failures.map((f) => `  - ${f}`).join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(`Legacy check passed: ${scripts.length} scripts + bundle parsed as ES5, CSS and views clean.\n`);
