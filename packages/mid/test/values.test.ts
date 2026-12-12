// Facts keyed to SSA values (values.ts, CTK-045): a range fact on a `refine` folds the comparisons and overflow tests it
// decides in simplify (and is reported), a fact never moves to a replacement, `legalizeMid` drops `refine` and the
// specializer's markers, `assertFacts` traps where a fact is false; simplify merges two block parameters every edge
// gives the same value.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { Mid, VALUE_FACTS, assertFacts, legalizeMid, rangeOf, simplifyFunction, typedParams, verifyMid } from '@go-go-golems/ctk-mid';
import type { ModuleMeta } from '@go-go-golems/ctk-mid';

type V = AnyValue;

/** f(x) = x < 100 ? (the overflow test of x + 1 in 64 bits: 1 if it overflows) : 7, with a refine of x on the edge */
function overflowTest(withFact: boolean) {
  const mod = Mid.module();
  const f = mod.fn('f', [null], (b0, x0) => {
    const b = b0 as unknown as AnyBuilder,
      x = x0 as V;
    const body = b.block('body'),
      out = b.block('out');
    b.br(b['i32.lt_s'](x, b['i32.const'](100)), body.to(), out.to());
    b.at(body);
    const x2 = b.refine(x);
    if (withFact) VALUE_FACTS.set(x2, { range: { lo: -(2n ** 31n), hi: 99n } });
    const r = b['i64.add'](b['i64.extend_i32_s'](x2), b['i64.const'](1n));
    const back = b['i64.extend_i32_s'](b['i32.wrap_i64'](r));
    b.ret(b['i64.ne'](back, r));
    b.at(out);
    b.ret(b['i32.const'](7));
  });
  Object.assign(f.meta, { index: 0, params: ['i32'], results: ['i32'] });
  Object.assign(mod.meta, { fnNames: ['f'], funcTypes: [{ params: ['i32'], results: ['i32'] }], types: [], imports: 0, globals: [], tables: [] } satisfies ModuleMeta);
  return { mod, f };
}

test('a range fact folds the overflow test it decides, and says so', () => {
  const { mod, f } = overflowTest(true);
  mod.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const used: V[][] = [];
  simplifyFunction(f as never, { onFact: (_v, from) => used.push(from) });
  assert.ok(!String(f).includes('i64.ne'), String(f));
  assert.ok(used.length >= 1 && used[0]!.some(v => v.kind === 'refine'));
  assert.deepEqual(mod.run('f', [5]), [0]);
  assert.deepEqual(mod.run('f', [500]), [7]);
});

test('without the fact the test stays', () => {
  const { f } = overflowTest(false);
  simplifyFunction(f as never, {});
  assert.ok(String(f).includes('i64.ne'), String(f));
});

test('a fact does not follow its value to a replacement, and rangeOf reads through refine and extend', () => {
  const { f } = overflowTest(true);
  const x2 = (f.values('refine') as V[])[0]!;
  const ext = x2.uses.find((u: V) => u.kind === 'i64.extend_i32_s')!;
  assert.deepEqual(rangeOf(ext), { lo: -(2n ** 31n), hi: 99n });
  const y = x2.replaceWith(b => (b as any)['i32.add'](x2.args[0], (b as any)['i32.const'](0)));
  assert.equal(VALUE_FACTS.get(y), undefined);
});

test('assertFacts traps where a fact is false; legalizeMid drops refine', () => {
  const { mod, f } = overflowTest(true);
  const bad = (f.values('refine') as V[])[0]!;
  VALUE_FACTS.set(bad, { range: { lo: 0n, hi: 10n } });
  const checked = mod.clone();
  assert.equal(assertFacts(checked.fn('f') as never), 1);
  assert.deepEqual(checked.run('f', [5]), [0]);
  assert.throws(() => checked.run('f', [50]), /trap|unreachable/);
  mod.apply(legalizeMid as never);
  assert.equal((mod.fn('f').values() as V[]).filter(v => v.kind === 'refine').length, 0);
  assert.deepEqual(mod.run('f', [50]), [0]);
});

test('two block parameters every edge gives the same value are one', () => {
  const mod = Mid.module();
  const f = mod.fn('g', [null], (b0, n0) => {
    const b = b0 as unknown as AnyBuilder,
      n = n0 as V;
    const head = b.block('head'),
      body = b.block('body'),
      exit = b.block('exit');
    const [i, j] = typedParams(b, head, ['i32', 'i32']);
    const z = b['i32.const'](0);
    b.jump(head.to(z, z));
    b.at(head);
    b.br(b['i32.lt_s'](i!, n), body.to(), exit.to());
    b.at(body);
    const i1 = b['i32.add'](j!, b['i32.const'](1));
    b.jump(head.to(i1, i1));
    b.at(exit);
    b.ret(b['i32.add'](i!, j!));
  });
  Object.assign(f.meta, { index: 0, params: ['i32'], results: ['i32'] });
  simplifyFunction(f as never, {});
  assert.equal((f.block('head').params as V[]).length, 1, String(f));
  assert.deepEqual(mod.run('g', [5]), [10]);
});
