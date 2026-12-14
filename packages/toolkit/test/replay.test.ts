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
  assert.equal(owner.run(tk.pipeline('renamed', ir).step('other', add).use(double, add)).reused, 0);
  owner.clear();
  assert.equal(owner.run(plan).executed, 3);
  assert.equal(source.meta.total, 1);
  assert.throws(() => owner.run(plan, { stop: 4 }), /stop/);
  assert.throws(() => plan.step('0:add', double), /duplicate step/);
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
  assert.ok(result !== source);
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

test('occurrence guards, fragments and derived documentation agree in fresh execution and replay', () => {
  const ir = tk.ir('ordered'), input = ir.module();
  input.meta.text = '';
  const append = (name: string) => tk.pass(name).module(m => { m.meta.text += name; }).doc({ summary: name });
  const a = append('a'), b = append('b');
  const original = tk.pipeline('normal', ir, { late: true }).step('first', a).step('last', a);
  let guards = 0, helps = 0;
  original.steps().get('last').when(ctx => { guards++; return ctx.late; })
    .doc(({ stage }) => { helps++; return { summary: stage ?? 'original' }; });
  original.seal();
  const variant = original.derive('trial').use(plan => {
    plan.steps().get('last').before('between', b).after('end', b).replace(append('c'));
  });
  const selected = variant.steps().filter(s => s.name !== 'b');
  assert.deepEqual(selected.describe().map(s => [s.id, s.name, s.guarded]), [['first', 'a', false], ['last', 'c', true]]);
  assert.equal(guards + helps, 0);
  assert.equal(selected.get('last').help({ stage: 'trial' }).summary, 'trial');
  selected.get('last').doc({ summary: 'different' });
  assert.equal(original.steps().get('last').help().summary, 'original');
  assert.equal(selected.get('first').help().summary, 'a');
  assert.throws(() => original.steps().get('last').disable());
  assert.throws(() => original.step('append', a));
  assert.throws(() => original.steps().get('last').doc({ summary: 'sealed' }));
  const owner = tk.replay(input);
  assert.equal(variant.run(input.clone()).meta.text, 'abcb');
  const first = owner.run(variant, { keep: 'all' });
  assert.equal(first.module.meta.text, 'abcb');
  const changed = owner.run(variant, { context: { late: false }, keep: 'all' });
  assert.equal(changed.reused, 2);
  assert.deepEqual(changed.steps.map(s => s.slot), ['first', 'between', 'end']);
  assert.equal(changed.module.meta.text, variant.run(input.clone(), { late: false }).meta.text);
  assert.equal(guards, 4);
  selected.get('last').disable();
  assert.equal(owner.run(variant).reused, 3);
  assert.equal(guards, 4);
  selected.get('last').enable();
  assert.equal(variant.run(input.clone()).meta.text, 'abcb');
  assert.equal(original.run(input.clone()).meta.text, 'aa');
});

test('nested pipelines have isolated variants and cannot hide edits behind a replay checkpoint', () => {
  const ir = tk.ir('nested'), input = ir.module();
  input.meta.n = 0;
  const inc = tk.pass('inc').module(m => { m.meta.n++; });
  const inner = tk.pipeline('inner').step('add', inc);
  const outer = tk.pipeline('outer').step('prefix', inc).step('child', inner);
  const preset = outer.derive('preset').seal();
  const owner = tk.replay(input);
  assert.equal(owner.run(outer, { keep: 'all' }).module.meta.n, 2);
  inner.steps().get('add').disable();
  const changed = owner.run(outer);
  assert.equal(changed.reused, 1);
  assert.equal(changed.module.meta.n, 1);
  assert.equal(preset.run(input.clone()).meta.n, 2);
  assert.throws(() => (preset.steps().get('child').pass as typeof inner).steps().get('add').disable());
});

test('a guard can edit a later step for the next invocation only', () => {
  const input = tk.ir('snapshot').module();
  let count = 0;
  const add = tk.pass('add').module(() => { count++; });
  const plan = tk.pipeline('snapshot').use(add, add);
  plan.steps().get('0:add').when(() => { plan.steps().get('1:add').disable(); return true; });
  plan.run(input);
  assert.equal(count, 2);
  plan.run(input);
  assert.equal(count, 3);
});
