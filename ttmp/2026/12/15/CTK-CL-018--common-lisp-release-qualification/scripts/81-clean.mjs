import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { controls, qualify, roots } from './81-roots.mjs';
if (process.argv[3]) {
  const { release } = JSON.parse(readFileSync('apps/js/tools/node22.json','utf8'));
  assert.equal(execFileSync(process.argv[3],['-v'],{encoding:'utf8'}).trim(),release);
}
const [a,b] = roots(process.argv[2],process.argv[3]);
qualify(a);
qualify(b);
controls(b);
