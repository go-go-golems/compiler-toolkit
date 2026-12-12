// Native differential. Datasets are JS scripts whose printed result is the oracle.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileSource, translate, compileWhole, recordProfile, runWhole } from '@go-go-golems/ctk-js';
import type { WholeOptions } from '@go-go-golems/ctk-js';
import { execFileSync } from 'node:child_process';
const [policy, file] = process.argv.slice(2);
const ssrExperiments = [policy] as WholeOptions['ssrExperiments'];
const expected = execFileSync(process.execPath, [file], { encoding: 'utf8' });
const text = readFileSync(file, 'utf8');
const compile = (source: string) => {
  const input = compileSource(source);
  assert.deepEqual(input.refused, []);
  return translate(input.program).module;
};
const profile = policy === 'dispatch' ? recordProfile(compile(text.split('// after training')[0]), {write: () => {}}) : undefined;
const p = compileWhole(compile(text), { ssrEnumeration: 'separate', ssrExperiments, profile });
assert.deepEqual([...p.rejected], []);
console.log(policy, p.ssrSelections);
const got = runWhole(p, 'native');
assert.equal(got.code, 0, got.stderr);
assert.equal(got.stdout, expected);
console.log(policy, 'matches Node', JSON.stringify(expected), p.names.filter(n => n.startsWith('SSR')));
