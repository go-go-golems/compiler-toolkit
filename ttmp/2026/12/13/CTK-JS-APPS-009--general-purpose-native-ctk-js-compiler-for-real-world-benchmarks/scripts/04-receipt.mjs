// Snapshot completed rows for this build, keeping earlier compiler runs separate.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JS_WORKLOADS } from '../../../../../../tools/bench-js/js.ts';

const w = join(import.meta.dirname, 'work');
const compiler = join(w, 'compiler.so');
const compilerSHA = createHash('sha256').update(readFileSync(compiler)).digest('hex');
const build = JSON.parse(readFileSync(join(w, 'build.json')));
const cases = ['unicode', ...JS_WORKLOADS.filter(w => w.kind === 'program').map(w => w.name),
  'mustache', 'preact', 'markdown', 'typescript'];
const results = [], pending = [];
for (const name of cases) {
  const file = join(w, name, 'result.json');
  const row = existsSync(file) && JSON.parse(readFileSync(file));
  if (!row || row.compilerSHA !== compilerSHA) pending.push(name);
  else results.push(row);
}
const receipt = { compilerSHA, compilerBytes: statSync(compiler).size, build, results, pending };
writeFileSync(join(import.meta.dirname, '../sources/04-streaming.json'), JSON.stringify(receipt, null, 2) + '\n');
console.log('Matched', results.filter(r => r.stage === 'pass').length, 'failed', results.filter(r => r.stage !== 'pass').map(r => r.name), 'pending', pending);
