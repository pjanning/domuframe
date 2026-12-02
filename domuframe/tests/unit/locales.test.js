// de/en UI completeness (ROADMAP M5): every key exists in both languages,
// placeholders match, and every key used in the code exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { APP_ROOT } from '../helpers.js';

const load = (/** @type {string} */ l) => JSON.parse(readFileSync(path.join(APP_ROOT, 'locales', `${l}.json`), 'utf8'));
const de = load('de');
const en = load('en');
const placeholders = (/** @type {string} */ s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('both languages define the same keys', () => {
  const missingInEn = Object.keys(de.strings).filter((k) => !(k in en.strings));
  const missingInDe = Object.keys(en.strings).filter((k) => !(k in de.strings));
  assert.deepEqual(missingInEn, []);
  assert.deepEqual(missingInDe, []);
  for (const list of ['months', 'monthsShort']) assert.equal(de[list].length, 12);
  for (const list of ['weekdays', 'weekdaysShort']) assert.equal(en[list].length, 7);
});

test('placeholders match between languages and no value is empty', () => {
  for (const key of Object.keys(de.strings)) {
    assert.deepEqual(placeholders(de.strings[key]), placeholders(en.strings[key]), key);
    assert.ok(de.strings[key].trim() && en.strings[key].trim(), key);
  }
});

test('every literal translation key used in the code exists', () => {
  /** @type {string[]} */
  const files = [];
  const walk = (/** @type {string} */ dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.endsWith('.js')) files.push(p);
    }
  };
  walk(path.join(APP_ROOT, 'src'));
  /** @type {string[]} */
  const missing = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\bt\(\s*'([a-zA-Z]+\.[\w.-]+)'/g)) {
      if (!(m[1] in de.strings)) missing.push(`${path.basename(file)}: ${m[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});
