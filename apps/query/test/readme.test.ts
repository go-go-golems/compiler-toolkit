// readme.test.ts — the README's output blocks and code excerpts are what the code prints and contains now. The
// checker, scripts/readme-blocks.mjs, also regenerates them (`--write`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/readme-blocks.mjs', import.meta.url));

test('every output block and code excerpt of the README is current', () => {
  const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^\d+ blocks, 0 stale$/m);
});
