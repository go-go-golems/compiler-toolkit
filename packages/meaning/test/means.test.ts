// Meanings on numbers, and an op's `eval` made from its meaning.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Mid, POISON, Trap } from '@go-go-golems/ctk-mid';
import { checkOps, means, meaningOf, numbers, words } from '@go-go-golems/ctk-meaning';
import type { ValType } from '@go-go-golems/ctk-meaning';
import { brokenFact } from '../src/mid.ts';
import { random, sample } from '../src/compare.ts';
import { Dsp, makeDsp } from './dsp.ts';

test('an op runs by its meaning, and the library uses it', () => {
  const mod = Dsp.module();
  mod.fn('f', ['x'], (b, x) => b.ret(b.clamp(b.q31(x, b.const(1 << 30)), { lo: -5, hi: 5 })));
  mod.fn('k', [], b => b.ret(b.sat16(b.const(30000), b.const(3000))));
  assert.deepEqual([3, -3, 100, -100].map(x => mod.run('f', [x])), [2, -1, 5, -5]);
  mod.apply(tk.std.fold).apply(tk.std.dce);
  assert.deepEqual(mod.fn('k').values().map(v => v.kind), ['const', 'ret']);
  assert.equal(mod.run('k'), 32767);
  assert.throws(() => (mod.fn('i', ['x'], (b, x) => b.ret(b.index(x, 4))), mod.run('i', [4])), (e: unknown) => e instanceof Trap && /out of range/.test(e.message));
});

test('plain numbers stand for integer constants, of the type of the place they are in', () => {
  const { i32, i64, f32, select } = numbers;
  assert.equal(i32.add(0xffffffff, 2), 1);
  assert.equal(i64.add(5, 1n << 63n), -(1n << 63n) + 5n);
  assert.equal(i64.shl(1, 40), 1n << 40n);
  assert.equal(i32.wrap_i64(select(1, 5n, 7n)), 5);
  assert.equal(f32.add(f32.const(1.5), f32.const(2.25)), f32.const(3.75));
  assert.equal(select(0, f32.const(-1), f32.const(-0)), 0x80000000, 'a float stays its bits');
  // where a value is not a number, a plain number cannot be mistaken for a float
  const m = words<{ v: string }>({
    const: (t, n) => ({ v: `${t}:${n}` }), op: (name, args) => ({ v: `${name}(${args.map(a => a.v)})` }),
    select: (c, a, b) => ({ v: `${c.v} ? ${a.v} : ${b.v}` }), trapIf() {}, typeOf: () => 'i64',
  });
  assert.equal(m.i64.max_u({ v: 'x' }, 3).v, 'i64.gt_u(x,i64:3) ? x : i64:3');
  assert.equal(m.select({ v: 'c' }, { v: 'x' }, 0).v, 'c ? x : i64:0');
  assert.throws(() => m.f32.add({ v: 'x' }, 0.5 as never), /f32.const\(0.5\)/);
});

test('a spec keeps its own eval, and an op that exists gets a meaning with extend', () => {
  const ir = tk.ir('mini').use(tk.frag.cfg).op('twice', { args: 1, eval: ([x]) => Math.imul(x, 2) }).op('half', means({ args: 1, eval: ([x]) => x / 2 }, ({ i32 }, [x]) => i32.div_s(x, 2)));
  assert.equal(meaningOf(ir.ops().get('twice')), undefined);
  ir.extend('twice', { means: ({ i32 }: typeof numbers, [x]: number[]) => i32.shl(x, 1) });
  const report = checkOps(ir);
  assert.deepEqual(report.results.map(r => [r.name, r.verdict]), [['twice', 'equal'], ['half', 'different']]);
  assert.match(String(report), /half: WRONG for \d+ of 500 inputs, its meaning on numbers and its eval disagree\n    half\(x\) for x = -1: 0 by its meaning, -0.5 by its eval$/);
});

test('every way to read an op agrees, for the test IR and for all of Mid that has a meaning', () => {
  assert.equal(String(checkOps(Dsp)), 'dsp: 14 right');
  const values = { 'global.addr.sym': ['g'], 'f32.const.bits': [0, 0x3f800000, 0x7fc00000], 'f64.const.bits': [0n, 0x3ff0000000000000n] };
  assert.equal(String(checkOps(Mid, { values })), 'mid: 152 right');
});

test('a meaning that looks at a value is caught, and so is a trap without an effect', () => {
  const ir = makeDsp()
    .op('positive', means({ args: 1 }, (_, [x]) => ((x as unknown as number) > 0 ? x : 0)))
    .op('inverse', means({ args: 1 }, ({ i32 }, [x]) => i32.div_u(1000, x)));
  const { wrong, open } = checkOps(ir);
  assert.deepEqual([wrong.map(r => r.name), open.map(r => r.name)], [['positive'], ['inverse']]);
  assert.match(wrong[0].reason!, /on numbers and its (term|range|Mid code) disagree/);
  assert.match(open[0].reason!, /can trap and has no effect/);
});

test("a broken fact is where Mid's own eval gives poison", () => {
  const pick = random(9);
  let broken = 0;
  for (const op of Mid.ops())
    for (const fact of ['nsw', 'nuw', 'exact'].filter(f => op.attrNames.includes(f)))
      for (let k = 0; k < 300; k++) {
        const o = meaningOf(op)!, types = o.takes as ValType[], args = [types[0], types[1] ?? types[0]].map(t => sample(t, pick)), attrs = { [fact]: true };
        let r: unknown;
        try {
          r = op.spec.eval!(args, attrs as never, {});
        } catch {
          continue; // a division by zero
        }
        const says = brokenFact(numbers, op.name, attrs, args, op.spec.eval!(args, {} as never, {}));
        assert.equal(!!says, r === POISON, `${op.name} {${fact}} of ${args}`);
        if (says) broken++;
      }
  assert.ok(broken > 1000);
});
