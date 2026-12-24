import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, writeMid } from '@go-go-golems/ctk-mid';
import { planStops } from '@go-go-golems/ctk-continuations';

function example() {
  const m = mid.program({ mems: [{ limits: { min: 1 } }] });
  const wait = m.importFunction('test', 'wait', [], []);
  const f = m.declare('read', [], ['i32']);
  m.define(f, b => {
    const pages = b['memory.size']();
    b.call({ func: wait, ty: '' });
    b.ret(pages);
  });
  m.exportFunction('read', f);
  return m.finish();
}

test('both compilation orders own their descriptors and function graphs', () => {
  const input = example();
  input.features = { ...input.features, exceptionHandling: false };
  const before = writeMid(input.module, input.ir);
  const plan = planStops(input);
  const first = plan.lower();
  first.program.module.exports.length = 0;
  input.features.exceptionHandling = true;
  const second = planStops(plan.text).lower();
  assert.equal(second.program.features.exceptionHandling, false);
  assert.ok(second.program.module.exports.length);
  assert.equal(writeMid(input.module, input.ir), before);
});

test('normalize memory.size before capturing uses', () => {
  const plan = planStops(example());
  assert.deepEqual(plan.describe().sites[0].keeps, []);
  plan.lower();
});

test('static signatures are checked against the actual imports', () => {
  const p = example();
  const req = { module: 'test', name: 'wait', params: [], results: [] };
  assert.equal(planStops(p, { requests: [req] }).describe().sites[0].requestIndex, 0);
  assert.throws(() => planStops(p, { requests: [{ ...req, results: ['i32'] }] }), /undeclared request test.wait/);
});

test('a graph may inspect without lowering or mutating the source', () => {
  let runs = 0;
  const g = tk.graph('inspect')
    .node('program', () => { runs++; return example(); })
    .node('plan', ['program'], p => planStops(p))
    .node('emit', ['plan'], p => { runs++; return p.lower(); });
  g.stages().describe();
  assert.equal(runs, 0);
  const plan = g.get('plan');
  plan.describe().sites.length = 0;
  assert.equal(plan.describe().sites.length, 1);
  assert.equal(runs, 1);
  assert.match(plan.help(), /test.wait/);
});
