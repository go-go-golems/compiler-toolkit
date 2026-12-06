// readme.test.ts — the README's output blocks and code excerpts are what the code prints and contains now. The
// checker is the ticket script that also regenerates them (`--write`); when the ticket's folder is not there (a copy
// of the package alone), the test is skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL(
    '../../../ttmp/2026/12/05/CTK-003--apps-query-q1-a-sql-subset-compiled-to-physical-plans-and-executed-on-the-toolkit/scripts/03-readme-blocks.mjs',
    import.meta.url,
  ),
);

test('every output block and code excerpt of the README is current', { skip: !existsSync(script) && 'no ticket script' }, () => {
  const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^\d+ blocks, 0 stale$/m);
});
