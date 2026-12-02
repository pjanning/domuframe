// User documentation exists in English and German (ADR 0013).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { APP_ROOT } from '../helpers.js';

const USER_DOCS = path.join(APP_ROOT, '..', 'docs', 'user');

test('every user doc exists in English and German', () => {
  const en = readdirSync(USER_DOCS).filter((f) => f.endsWith('.md'));
  const de = readdirSync(path.join(USER_DOCS, 'de')).filter((f) => f.endsWith('.md') && f !== 'README.md');
  assert.deepEqual(en.filter((f) => !de.includes(f)), [], 'missing German translation');
  assert.deepEqual(de.filter((f) => !en.includes(f)), [], 'German doc without English original');
});

test('DOCS.md shown in Home Assistant is bilingual', () => {
  const docs = readFileSync(path.join(APP_ROOT, 'DOCS.md'), 'utf8');
  assert.match(docs, /## Tablet anmelden/);
  assert.match(docs, /## Enrol a tablet/);
  assert.ok(existsSync(path.join(USER_DOCS, 'de', 'README.md')));
});
