// The CLI and the corpus driver each decode a plan at their input boundary.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const invoke = (...args) => execFileSync(process.execPath, ['--conditions=ctk-source', ...args], { encoding: 'utf8' });
const typed = (...args) => invoke('apps/typed/src/cli.ts', ...args);
assert.match(typed('--pipelines'), /^O1\s+cfg fold simplify constprop fold simplify dce cfg$/m);
assert.match(typed('--passes'), /^fold\s+/m);
for (const option of ['O1', 'cfg,fold,dce']) {
  const result = typed('apps/typed/corpus/constants', '-p', option, '--ir');
  assert.ok(result.includes('after ' + option));
  console.log('Typed CLI compiled constants with', option);
}
const corpus = invoke('apps/typed/scripts/corpus.ts', '--only', 'constants', '--pipelines', 'O1,cfg:fold:dce');
assert.match(corpus, /^O1: 1 projects,/m);
assert.match(corpus, /^cfg:fold:dce: 1 projects,/m);
console.log(corpus.trim());
