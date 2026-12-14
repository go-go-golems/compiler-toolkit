// All Typed projects using the ordinary argument generator (Candela uses a custom driver).
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { O1, compiler, casesFrom, evaluate } from '../../../../../../apps/typed/src/browser.ts';
import { readProject } from '../../../../../../apps/typed/src/read-project.ts';
import { programAgrees } from '../../../../../../apps/typed/src/check.ts';
import { checkTrees } from '../../../../../../apps/typed/src/passes/pass.ts';

const root = fileURLToPath(new URL('../../../../../../apps/typed/corpus/', import.meta.url));
const projects = readdirSync(root).filter(name => name !== 'candela').sort();
const folds = O1.steps().filter(s => s.name === 'fold').map(s => s.id);
assert.deepEqual(folds, ['1:fold', '4:fold']);
const disable = id => plan => plan.steps().get(id).disable();
const results = [];
const deltas = new Map(projects.map(name => [name, []]));
for (const removed of [[], [folds[0]], [folds[1]], folds]) {
  const plan = O1.derive('remove ' + removed.join(',')).use(...removed.map(disable));
  let reused = 0, executed = 0, agreed = 0, inconclusive = 0, remaining = 0, grows = 0, shrinks = 0, delta = 0;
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
    const fns = project.meta.entries ?? source.fns.map(f => f.name);
    assert.ok(fns.every(fn => run.module.fns.some(f => f.name === fn)));
    const report = programAgrees(source, run.module, { fns });
    if (report.inconclusive) {
      // Use evaluate's standard statement budget for diagnostics on the same seeded inputs.
      const extended = programAgrees(source, run.module, { fns, limit: 2e5 });
      assert.equal(extended.cases, report.cases);
      assert.deepEqual(extended.failures, [], name);
      remaining += extended.inconclusive;
      // Mirror programAgrees' case count and seed to locate both sides of the indeterminate cases.
      const limits = [];
      for (const fn of fns) for (const c of casesFrom(source, fn, { count: 40, seed: 7 })) {
        const before = evaluate(source, fn, c.args, c.memory);
        const after = evaluate(run.module, fn, c.args, c.memory);
        if (before.limit || after.limit)
          limits.push({ fn, n: c.n, args: c.args, before: before.trap, after: after.trap });
      }
      assert.equal(limits.length, extended.inconclusive);
      console.log(JSON.stringify({ name, removed, limited: report.inconclusive, extended, limits }));
    }
    assert.deepEqual(report.failures, [], name);
    assert.equal(report.cases, report.agree + report.inconclusive);
    assert.ok(report.cases > 0);
    agreed += report.agree;
    inconclusive += report.inconclusive;
    const bytes = g.get('image').code.byteLength - baseline;
    deltas.get(name).push(bytes);
    grows += Number(bytes > 0);
    shrinks += Number(bytes < 0);
    delta += bytes;
    reused += run.reused;
    executed += run.executed;
  }
  results.push({ projects: projects.length, removed, reused, executed, agreed, inconclusive, remaining, grows, shrinks, delta });
}
assert.ok(O1.steps().every(s => s.enabled));
for (const result of results) console.log(JSON.stringify(result));
for (const [name, sizes] of deltas) if (sizes.some(delta => delta !== 0)) console.log(JSON.stringify({ name, sizes }));
