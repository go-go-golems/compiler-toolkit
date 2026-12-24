// Computed goto (goto.ts) in Mid itself: what the interpreter does with it, one goto per function, and the passes that
// must leave such a function alone. apps/wasm's goto.test.ts has random control flow and the backends; ctk-run's
// tail-goto.test.ts the tail calls by address.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Value } from '@go-go-golems/compiler-toolkit';
import { Mid, UBError, computedGoto, createMid, inlineCalls, joinGotos, legalizeMid, mid, typedParams, unrollLoops, verifyMid } from '@go-go-golems/ctk-mid';

const Mine = createMid().use(computedGoto);

/** f(n) = n - (n - 1) + (n - 2) - …: two handlers that take turns, each with a goto of its own */
function turns(into = mid.program({ ir: Mine })) {
  const f = into.declare('f', ['i32'], ['i32']);
  into.define(f, (b, n) => {
    const [even, odd, done] = ['even', 'odd', 'done'].map(x => b.block(x));
    const [i, s] = typedParams(b, even, ['i32', 'i32']), [j, t] = typedParams(b, odd, ['i32', 'i32']), [r] = typedParams(b, done, ['i32']);
    const label = (k: number) => b['goto.label']({ case: k }), one = b['i32.const'](1);
    const next = (to: number, x: AnyValue, y: AnyValue) =>
      b.goto(b.select(label(2), label(to), b['i32.eqz'](x)), [[0, even.to(x, y)], [1, odd.to(x, y)], [2, done.to(y)]]);
    next(0, n, b['i32.const'](0));
    b.at(even), next(1, b['i32.sub'](i, one), b['i32.add'](s, i));
    b.at(odd), next(0, b['i32.sub'](j, one), b['i32.sub'](t, j));
    b.at(done).ret(r);
  });
  into.exportFunction('f', f);
  return into;
}
const inputs = [0, 1, 2, 7, 10], wanted = [0, 1, 1, 4, 5];
const run = (ir: any) => inputs.map(n => ir.run('f', [n], {})[0]);
const verified = (ir: any) => (ir.apply(tk.std.verifySSA), ir.apply(verifyMid), ir);

test('a goto goes to the case whose label it gets', () => assert.deepEqual(run(verified(turns().finish().ir)), wanted));

test('standard Mid has no computed goto', () => {
  assert.ok(!Mid.ops().has('goto') && !Mid.ops().has('tail.goto'));
  assert.throws(() => turns(mid.program()), TypeError);
});

test('an address that is no label of the goto is undefined behaviour', () => {
  const p = mid.program({ ir: Mine }), g = p.declare('g', ['i32'], ['i32']);
  p.define(g, (b, x) => {
    const [one, two] = [b.block('one'), b.block('two')];
    b.goto(x, [[1, one.to()], [2, two.to()]]);
    b.at(one).ret(b['i32.const'](1));
    b.at(two).ret(b['goto.label']({ case: 7 }));
  });
  const { ir } = p.finish();
  for (const x of [1, 0, -1, (ir as any).fn('g').ir.ops().get('goto.label').spec.eval([], { case: 7 })]) assert.throws(() => ir.run('g', [x], {}), UBError);
});

test('joinGotos leaves one goto, which takes each value once', () => {
  const { ir } = turns().finish(), f = ir.fn('f');
  assert.equal(f.values('goto' as any).length, 3);
  joinGotos(f as any);
  const [g, ...more] = f.values('goto' as any) as AnyValue[];
  assert.equal(more.length, 0);
  assert.equal((g.block as any).params.length, 3); // the address, x and y: every edge passes those
  assert.deepEqual(run(verified(ir)), wanted);
});

test('legalizeMid writes a switch, and labels are the numbers of the cases', () => {
  const { ir } = turns().finish();
  ir.apply(legalizeMid);
  const kinds = new Set((verified(ir).fn('f').values() as AnyValue[]).map(v => v.kind));
  assert.ok(kinds.has('switch') && !kinds.has('goto') && !kinds.has('goto.label'));
  assert.deepEqual(run(ir), wanted);
});

test('a goto with one target becomes a jump', () => {
  const p = mid.program({ ir: Mine }), g = p.declare('f', ['i32'], ['i32']);
  p.define(g, (b, x) => {
    const only = b.block('only'), [y] = typedParams(b, only, ['i32']);
    b.goto(b['goto.label']({ case: 3 }), [[3, only.to(x)]]);
    b.at(only).ret(y);
  });
  const { ir } = p.finish();
  joinGotos(ir.fn('f') as any);
  assert.deepEqual((ir.fn('f').entry as any).terminator.kind, 'jump');
  assert.deepEqual(run(verified(ir)), inputs);
});

test('gotos that disagree on a case are refused: its label would be two places', () => {
  const p = mid.program({ ir: Mine }), g = p.declare('g', ['i32'], ['i32']);
  p.define(g, (b, x) => {
    const [one, two] = [b.block('one'), b.block('two')], go = (l: Value<any>, first: any, second: any) => b.goto(l, [[0, first.to()], [1, second.to()]]);
    go(b['goto.label']({ case: 0 }), one, two);
    b.at(one), go(b['goto.label']({ case: 1 }), two, one);
    b.at(two).ret(x);
  });
  const { ir } = p.finish();
  assert.throws(() => ir.apply(legalizeMid), /g: its gotos have different cases/);
});

test('a function with a goto is not inlined, and its loops are not copied', () => {
  const p = turns(), outer = p.declare('outer', ['i32'], ['i32']);
  p.define(outer, (b, n) => b.ret(b.call(n, { func: p.index('f'), ty: 'i32' })));
  p.exportFunction('outer', outer);
  const { ir } = p.finish();
  ir.fn('f').meta.alwaysInline = true;
  inlineCalls(ir);
  assert.equal(ir.fn('outer').values('call').length, 1);
  const before = ir.fn('f').values('goto' as any).length;
  ir.apply(unrollLoops);
  mid.standard.run(ir, {});
  assert.ok(ir.fn('f').values('goto' as any).length <= before);
  assert.deepEqual(run(verified(ir)), wanted);
});
