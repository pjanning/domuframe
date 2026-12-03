// Supply-chain guards for the GitHub workflows (docs/development/release.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { APP_ROOT } from '../helpers.js';

const WORKFLOWS = path.join(APP_ROOT, '..', '.github', 'workflows');

test('every third-party action is pinned to a full commit SHA with its tag noted', () => {
  const files = readdirSync(WORKFLOWS).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'));
  assert.ok(files.length >= 2, 'workflows found');
  for (const file of files) {
    const text = readFileSync(path.join(WORKFLOWS, file), 'utf8');
    const uses = [...text.matchAll(/^\s*(?:-\s*)?uses:\s*(.+)$/gm)].map((m) => m[1].trim());
    assert.ok(uses.length > 0, `${file} uses actions`);
    for (const ref of uses) {
      assert.match(ref, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/, `${file}: ${ref}`);
    }
  }
});

test('release publishing stays locked behind a variable and a protected environment', () => {
  const text = readFileSync(path.join(WORKFLOWS, 'release.yaml'), 'utf8');
  assert.match(text, /if: vars\.RELEASE_ENABLED == 'true'/);
  assert.match(text, /environment: release/);
  assert.doesNotMatch(text, /TODO/);
});
