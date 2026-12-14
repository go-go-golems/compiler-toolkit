// Run via lab/replay from the repository root. No new toolkit API.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile } from '../../../../../../apps/typed/src/project.ts';
import { readProject } from '../../../../../../apps/typed/src/read-project.ts';
import { optimize, PIPELINES } from '../../../../../../apps/typed/src/passes/pipelines.ts';
import { checkTrees } from '../../../../../../apps/typed/src/passes/pass.ts';
import { programAgrees } from '../../../../../../apps/typed/src/check.ts';

const input = compile(readProject('apps/typed/corpus/constants'));
const a = PIPELINES.O1;
const live = input.clone();
const saved = [live.clone()];
a.applyTo(live, () => saved.push(live.clone()));
console.log('baseline', a.steps.map(p => p.name).join(' '), 'states', saved.length);
for (const drop of [a.steps.findLastIndex(p => p.name === 'fold'), 0]) {
  const b = a.steps.filter((_, i) => i !== drop);
  let k = 0;
  while (k < b.length && b[k] === a.steps[k]) k++;
  const fork = saved[k].clone();
  const ran = [];
  PIPELINES.r0.use(...b.slice(k)).applyTo(fork, p => ran.push(p.name));
  const clean = optimize(input, b.map(p => p.name));
  assert.deepEqual(checkTrees(fork), []);
  const comparison = programAgrees(clean.module, fork);
  assert.equal(comparison.agree, comparison.cases);
  assert.ok(comparison.cases > 0);
  console.log(JSON.stringify({ drop, reused: k, ran, clean: clean.steps.length, comparison }));
}
const tag = tk.attr('lab-probe');
const first = input.fns[0].values()[0];
tag.set(first, { score: 1 });
const twin = input.clone().fns[0].values()[0];
assert.notEqual(first, twin);
console.log('different value objects, same attribute payload:', tag.get(first) === tag.get(twin));
