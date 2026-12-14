// All Typed projects using the ordinary argument generator (Candela uses a custom driver).
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { O1, compiler } from '../../../../../../apps/typed/src/browser.ts';
import { readProject } from '../../../../../../apps/typed/src/read-project.ts';
import { programAgrees } from '../../../../../../apps/typed/src/check.ts';
import { checkTrees } from '../../../../../../apps/typed/src/passes/pass.ts';

const root = fileURLToPath(new URL('../../../../../../apps/typed/corpus/', import.meta.url));
const projects = readdirSync(root).filter(name => name !== 'candela').sort();
const folds = O1.steps().filter(s => s.name === 'fold').map(s => s.id);
assert.deepEqual(folds, ['1:fold', '4:fold']);
const disable = id => plan => plan.steps().get(id).disable();
const results = [];
for (const removed of [[], [folds[0]], [folds[1]], folds]) {
  const plan = O1.derive('remove ' + removed.join(',')).use(...removed.map(disable));
  let reused = 0, executed = 0, agreed = 0, inconclusive = 0, grows = 0, shrinks = 0, delta = 0;
  for (const name of projects) {
    const project = readProject(root + name);
    const g = compiler(project, O1);
    const source = g.get('r0');
    const baseline = g.get('image').code.byteLength;
    const next = g.stages().get('pipeline').set(plan);
    assert.equal(next.get(), plan);
    const run = g.get('optimized');
    assert.deepEqual(run.steps.map(s => s.slot), plan.active().map(s => s.id));
    assert.deepEqual(checkTrees(run.module), []);
    const report = programAgrees(source, run.module, { fns: project.meta.entries ?? source.fns.map(f => f.name) });
    assert.deepEqual(report.failures, [], name);
    assert.equal(report.cases, report.agree + report.inconclusive);
    assert.ok(report.cases > 0);
    agreed += report.agree;
    inconclusive += report.inconclusive;
    const bytes = g.get('image').code.byteLength - baseline;
    grows += Number(bytes > 0);
    shrinks += Number(bytes < 0);
    delta += bytes;
    reused += run.reused;
    executed += run.executed;
  }
  results.push({ projects: projects.length, removed, reused, executed, agreed, inconclusive, grows, shrinks, delta });
}
assert.ok(O1.steps().every(s => s.enabled));
for (const result of results) console.log(JSON.stringify(result));
