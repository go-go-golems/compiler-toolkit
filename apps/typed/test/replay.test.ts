import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { tk } from '@go-go-golems/compiler-toolkit';
import { readProject } from '../src/read-project.ts';
import { O1, compiler, observeDecisions, type TypedModule } from '../src/browser.ts';
import { checkTrees } from '../src/passes/pass.ts';
import { programAgrees, imageAgrees } from '../src/check.ts';

const project = (name: string) => readProject(fileURLToPath(new URL('../corpus/' + name, import.meta.url)));
const agrees = (before: TypedModule, after: TypedModule) => {
  const report = programAgrees(before, after);
  assert.deepEqual(report.failures, []);
  assert.equal(report.inconclusive, 0);
  assert.equal(report.cases, report.agree);
  assert.ok(report.cases > 0);
};

test('editing the second fold reuses the first, its evidence and r0', () => {
  const input = project('constants');
  const seen: string[] = [];
  const graph = compiler(input, 'O1', {
    capture(mod, pass, _i, run) {
      seen.push(pass.name);
      const facts: string[] = [];
      observeDecisions(mod, d => facts.push(d.outcome + ' ' + d.facts.result), run);
      return facts;
    },
  });
  const stages = graph.stages();
  assert.deepEqual(stages.filter(s => s.label !== undefined).map(s => s.name), ['r0', 'optimized', 'rv32', 'image', 'listing']);
  assert.ok(stages.every(s => s.help().summary && s.runs === 0));
  assert.match(graph.stages().get('pipeline').help().detail!, /O1/);
  const time = tk.instruments.time().groupBy(e => e.slot ?? e.name);
  const first = tk.instrument(time, () => graph.get('optimized'));
  assert.ok(time.passes.has('1:fold'));
  assert.ok(time.passes.has('4:fold'));
  assert.equal(first, graph.get('optimized'));
  assert.equal(graph.runs('optimized'), 1);
  assert.equal(first.executed, 8);
  assert.ok(first.steps.some(s => s.evidence.includes('folded 9')));
  const r0 = graph.get('r0');
  const text = String(r0);
  const edit = O1.derive('without late fold').use(p => p.steps().get('4:fold').disable());
  assert.ok(O1.steps().get('4:fold').enabled);
  assert.ok(edit.steps().get('1:fold').enabled);
  seen.length = 0;
  const replayed = graph.set('pipeline', edit).get('optimized');
  assert.equal(replayed.reused, 4);
  assert.equal(replayed.executed, 3);
  assert.deepEqual(seen, ['simplify', 'dce', 'cfg']);
  assert.equal(first.steps[1].evidence, replayed.steps[1].evidence);
  assert.equal(graph.get('r0'), r0);
  assert.equal(String(r0), text);
  assert.deepEqual(checkTrees(replayed.module), []);
  agrees(r0, replayed.module);
  agrees(compiler(input, { name: 'O1', disabled: ['4:fold'] }).get('optimized').module, replayed.module);
  for (const name of ['rv32', 'machine', 'image', 'listing'] as const) assert.equal(graph.stages().get(name).runs, 0);
  assert.equal(graph.runs('optimizer'), 1);
  const image = graph.get('image');
  assert.equal(graph.get('image'), image);
  const report = imageAgrees(replayed.module, image);
  assert.deepEqual(report.failures, []);
  assert.equal(report.agree, report.cases);
  assert.ok(report.cases > 0);
  assert.equal(graph.runs('listing'), 0);
  assert.equal(graph.set('pipeline', 'O1').get('optimized').reused, 4);
  const replacement = project('strength');
  const changed = graph.set('project', replacement).get('optimized');
  assert.equal(changed.reused, 0);
  assert.equal(graph.runs('optimizer'), 2);
  assert.equal(graph.runs('image'), 1);
  agrees(compiler(replacement, 'O1').get('optimized').module, changed.module);
  assert.deepEqual(imageAgrees(changed.module, graph.get('image')).failures, []);
  assert.equal(graph.runs('image'), 2);
});

test('the range proof records positive and negative outcomes, and a bad transformation remains detectable', () => {
  const graph = compiler(project('strength'), 'O2', {
    capture(mod, _pass, _i, run) {
      const records: { fn: string; outcome: string; min: string | number }[] = [];
      observeDecisions(mod, d => records.push({ fn: d.value.fn.name, outcome: d.outcome, min: d.facts.min }), run);
      return records;
    },
  });
  const r0 = graph.get('r0');
  const { module, steps } = graph.get('optimized');
  const records = steps.find(s => s.pass === 'strength')!.evidence;
  assert.ok(records.some(d => d.fn === 'meter' && d.outcome === 'rewritten' && d.min === 0));
  assert.ok(records.some(d => d.fn === 'signed' && d.outcome === 'retained' && Number(d.min) < 0));
  agrees(r0, module);
  const broken = graph.set('pipeline', 'broken').get('optimized');
  assert.equal(broken.reused, 0);
  assert.ok(programAgrees(r0, broken.module).failures.length > 0);
});

test('a graph with no capture consumer still reuses the O1 prefix of O2', () => {
  const graph = compiler(project('constants'), 'O1');
  const first = graph.get('optimized');
  const next = graph.set('pipeline', 'O2').get('optimized');
  assert.equal(next.reused, first.steps.length);
  assert.equal(next.executed, next.steps.length - first.steps.length);
  agrees(graph.get('r0'), next.module);
});
