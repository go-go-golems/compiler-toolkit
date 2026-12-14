import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';

test('replay seals checkpoints, compares occurrence slots and keeps prefix evidence', () => {
  const ir = tk.ir('numbers');
  const source = ir.module();
  source.meta.total = 1;
  const add = tk.pass('add').params({ n: tk.param('n').integer().default(2) })
    .module((m, { n }) => { m.meta.total += n; return true; });
  const double = tk.pass('double').module(m => { m.meta.total *= 2; });
  const plan = tk.pipeline('plan', ir).use(add, double, add);
  const owner = tk.replay(source, { capture: (m, p, i, run) => {
    const before = m.meta.total;
    run();
    return [i, p.name, before, m.meta.total];
  } });
  const first = owner.run(plan, { keep: 'all' });
  assert.equal(first.module.meta.total, 8);
  first.module.meta.total = -1;
  const again = owner.run(plan, { keep: 'all' });
  assert.equal(again.executed, 0);
  assert.equal(again.module.meta.total, 8);
  const edited = tk.pipeline('variant', ir).use(add, double, add.with({ n: 4 }));
  const next = owner.run(edited, { keep: 'all' });
  assert.equal(next.reused, 2);
  assert.equal(next.module.meta.total, 10);
  assert.deepEqual(next.steps.map(s => s.evidence), [[0, 'add', 1, 3], [1, 'double', 3, 6], [2, 'add', 6, 10]]);
  assert.equal(next.steps[0].changed, true);
  const one = owner.run(plan, { stop: 1 });
  assert.equal(one.module.meta.total, 3);
  assert.equal(one.reused, 1);
  assert.equal(owner.run(plan, { slots: ['2', '1', '0'] }).reused, 0);
  owner.clear();
  assert.equal(owner.run(plan).executed, 3);
  assert.equal(source.meta.total, 1);
  assert.throws(() => owner.run(plan, { stop: 4 }), /stop/);
  assert.throws(() => owner.run(plan, { slots: ['same', 'same', 'same'] }), /distinct/);
  assert.throws(() => owner.run(tk.pipeline('other', tk.ir('other'))), /expects other/);
});

test('a graph replaces the owner on source changes and an explicit anchor bounds reuse', () => {
  const ir = tk.ir('module');
  const op = tk.pass('bump').module(m => { m.meta.n++; });
  const plan = tk.pipeline('passes', ir).use(op, op, op);
  const g = tk.graph('interactive')
    .node('input', () => 0)
    .node('owner', ['input'], input => {
      const m = ir.module();
      m.meta.n = input;
      return tk.replay(m);
    })
    .node('stop', () => 3)
    .node('output', ['owner', 'stop'], (owner, stop) => owner.run(plan, { keep: 1, stop }));
  assert.equal(g.get('output').module.meta.n, 3);
  assert.equal(g.set('stop', 2).get('output').reused, 1);
  assert.equal(g.runs('owner'), 1);
  const changed = g.set('input', 10).get('output');
  assert.equal(changed.reused, 0);
  assert.equal(changed.module.meta.n, 12);
  assert.equal(g.runs('owner'), 2);
});
