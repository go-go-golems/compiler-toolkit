// An occurrence study over the regular Typed frontend corpus, using its default
// differential cases. No profiler or checkpoints survive between builds.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compiler, resolvePlan } from '../../../../../../apps/typed/src/browser.ts';
import { readProject } from '../../../../../../apps/typed/src/read-project.ts';
import { programAgrees } from '../../../../../../apps/typed/src/check.ts';
import { checkTrees } from '../../../../../../apps/typed/src/passes/pass.ts';
import { summarize } from '../../../../../../tools/bench/stats.ts';

const root = fileURLToPath(new URL('../../../../../../apps/typed/corpus/', import.meta.url));
// Match apps/typed/test/frontend.test.ts. Candela has a separate input generator.
const projects = readdirSync(root).filter(name => name !== 'candela').sort().map(name => readProject(root + name));
const folds = resolvePlan('O1').occurrences.filter(o => o.pass.name === 'fold').map(o => o.id);
assert.deepEqual(folds, ['1:fold', '4:fold']);
const plans = [[], [folds[0]], [folds[1]], folds].map(disabled => ({ name: 'O1', disabled }));
const start = (project, plan) => compiler(project, plan, { keep: 0 });
const qualify = process.argv[2] === '--qualify';
const emit = row => { if (!qualify) console.log(JSON.stringify(row)); };

// The observer itself uses only the toolkit. Preserve nested events separately
// from their enclosing occurrence to avoid counting a rewrite twice.
function profile(build) {
  const instrument = tk.instruments.time()
    .groupBy(e => JSON.stringify([e.slot ?? null, e.name]));
  const result = tk.instrument(instrument, build);
  const visits = [];
  for (const [key, { runs, changed, self }] of instrument.passes) {
    const [slot, pass] = JSON.parse(key);
    if (slot !== null) visits.push({ slot, pass, runs, changed, self });
  }
  return { result, visits };
}

for (const project of projects) for (const plan of plans) {
  const graph = start(project, plan);
  const input = graph.get('r0');
  const { result, visits } = profile(() => graph.get('optimized'));
  assert.equal(result.reused, 0);
  assert.deepEqual(checkTrees(result.module), []);
  const entries = project.meta.entries ?? input.fns.map(f => f.name);
  assert.ok(entries.every(name => result.module.fns.some(f => f.name === name)));
  const check = programAgrees(input, result.module, { fns: entries });
  assert.deepEqual(check.failures, [], project.id);
  assert.equal(check.agree + check.inconclusive, check.cases);
  assert.ok(check.cases > 0);
  const size = graph.get('image').code.byteLength;
  emit({ project: project.id, disabled: plan.disabled, size, check, visits });
}

if (qualify) {
  console.log('Qualified', projects.length, 'projects ×', plans.length, 'plans');
  process.exit(0);
}

// The census also warms the JS runtime. Rotate the four variants through every
// position. Each time covers a fresh graph per project from parsed project
// inputs to image, including the frontend, with no observation or checking.
const rounds = plans.map(() => []);
for (let first = 0; first < plans.length; first++) {
  for (let offset = 0; offset < plans.length; offset++) {
    const index = (first + offset) % plans.length;
    let size = 0;
    const t = performance.now();
    for (const project of projects) size += start(project, plans[index]).get('image').code.byteLength;
    const ms = performance.now() - t;
    rounds[index].push(ms);
    emit({ first, index, ms, size });
  }
}
emit({ commit: process.argv[2], projects: projects.length, milliseconds: rounds.map(summarize) });
