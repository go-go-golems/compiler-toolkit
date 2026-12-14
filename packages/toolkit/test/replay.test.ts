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

test('a branch replaces side data on remapped keys and edits its own plain metadata', () => {
  const ir = tk.ir('branch').use(tk.frag.cfg);
  const input = ir.module();
  const source = input.fn('f', ['x'], (b, x) => b.ret(x)).params[0]!;
  input.meta.info = { labels: ['input'] };
  const labels = tk.attr<readonly string[]>('labels');
  labels.set(source, Object.freeze(['input']));
  const mark = tk.pass('mark').module(m => {
    const x = m.fn('f').params[0]!;
    labels.set(x, Object.freeze([...labels.get(x)!, 'branch']));
    m.meta.info.labels.push('branch');
    return true;
  });
  const owner = tk.replay(input), plan = tk.pipeline('mark', ir).use(mark);
  const first = owner.run(plan, { keep: 'all' }).module;
  const result = first.fn('f').params[0]!;
  assert.notEqual(result, source);
  assert.deepEqual(labels.get(result), ['input', 'branch']);
  labels.set(result, ['outside']);
  first.meta.info.labels.push('outside');
  const next = owner.run(plan, { keep: 'all' });
  assert.equal(next.executed, 0);
  assert.deepEqual(labels.get(next.module.fn('f').params[0]!), ['input', 'branch']);
  assert.deepEqual(next.module.meta.info.labels, ['input', 'branch']);
  assert.deepEqual(labels.get(source), ['input']);
  assert.deepEqual(input.meta.info.labels, ['input']);
});
