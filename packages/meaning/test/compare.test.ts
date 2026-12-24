// `compare`: whether two functions do the same for every input, with branches, loops, traps, facts and black boxes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, BuilderOfIR, ValueOf } from '@go-go-golems/compiler-toolkit';
import { gvnFunction, licmFunction, mid, simplifyFunction } from '@go-go-golems/ctk-mid';
import { compare, means } from '@go-go-golems/ctk-meaning';
import type { Comparison } from '@go-go-golems/ctk-meaning';
import { random, sample } from '../src/compare.ts';
import { Dsp } from './dsp.ts';
import { randomMid } from './programs.ts';

type B = BuilderOfIR<typeof Dsp>;
type V = ValueOf<typeof Dsp>;
/** two functions of x and y, compared */
function both(f: (b: B, x: V, y: V) => unknown, g: (b: B, x: V, y: V) => unknown): Comparison {
  const mod = Dsp.module();
  return compare(mod.fn('f', ['x', 'y'], f), mod.fn('g', ['x', 'y'], g), { ms: 3000 });
}
const equal = (c: Comparison) => assert.equal(c.verdict, 'equal', JSON.stringify(c));
/** the function that returns this */
const ret = (f: (b: B, x: V, y: V) => V) => (b: B, x: V, y: V) => b.ret(f(b, x, y));

test('straight-line code: equal by algebra, equal by the solver, and different with a small input that shows it', () => {
  assert.deepEqual(both(ret((b, x) => b.mul(x, b.const(8))), ret((b, x) => b.shl(x, b.const(3)))), { verdict: 'equal', by: 'algebra' });
  assert.deepEqual(both(ret((b, x, y) => b.lt(b.clamp(x, { lo: 0, hi: 9 }), b.const(10))), ret(b => b.const(1))), { verdict: 'equal', by: 'solver' });
  assert.deepEqual(both(ret((b, x) => b.abs(b.abs(x))), ret((b, x) => b.abs(x))).verdict, 'equal');
  // the one number that has no opposite
  assert.deepEqual(both(ret((b, x) => b.lt(b.abs(x), b.const(0))), ret(b => b.const(0))), { verdict: 'different', inputs: [-0x80000000, 0], before: '1', after: '0' });
  assert.deepEqual(both(ret((b, x, y) => b.sub(x, y)), ret((b, x, y) => b.sub(y, x))), { verdict: 'different', inputs: [0, 1], before: '-1', after: '1' });
});

test('branches, and a value that only one side sets', () => {
  const branchy = (b: B, x: V, y: V) => {
    const [neg, pos, end] = ['neg', 'pos', 'end'].map(n => b.block(n)), [r] = b.params(end, 1);
    b.br(b.lt(x, b.const(0)), neg.to(), pos.to());
    b.at(neg).jump(end.to(b.sub(b.const(0), x)));
    b.at(pos).jump(end.to(x));
    b.at(end).ret(r);
  };
  equal(both(branchy, ret((b, x) => b.abs(x))));
  const early = (b: B, x: V, y: V) => {
    const [a, c] = [b.block('a'), b.block('c')];
    b.br(b.lt(x, y), a.to(), c.to());
    b.at(a).ret(x);
    b.at(c).ret(y);
  };
  const least = (b: B, x: V, y: V) => {
    const [a, c, end] = ['a', 'c', 'end'].map(n => b.block(n)), [r] = b.params(end, 1);
    b.br(b.lt(y, x), a.to(), c.to());
    b.at(a).jump(end.to(y));
    b.at(c).jump(end.to(x));
    b.at(end).ret(r);
  };
  equal(both(early, least));
});

/** for (i = 0, s = start; i < bound; i++) s = body(s) */
const loop = (bound: (b: B, x: V, y: V) => V, body: (b: B, s: V, x: V) => V, extra = false) => (b: B, x: V, y: V) => {
  const [head, in_, exit] = ['head', 'in', 'exit'].map(n => b.block(n)), [i, s] = b.params(head, 2), dead = extra ? b.params(head, 1) : [], zero = b.const(0), n = bound(b, x, y);
  b.jump(head.to(zero, zero, ...(extra ? [x] : [])));
  b.at(head).br(b.lt(i, n), in_.to(), exit.to());
  b.at(in_);
  const next = body(b, s, x);
  b.jump(head.to(b.add(i, b.const(1)), next, ...dead.map(d => b.add(d, i))));
  b.at(exit).ret(s);
};

test('loops: any number of turns when both have the same, else as many as are walked', () => {
  const times8 = (b: B, s: V, x: V) => b.add(s, b.mul(x, b.const(8))), shifted = (b: B, s: V, x: V) => b.add(b.shl(x, b.const(3)), s);
  const y = (_: B, __: V, y: V) => y, k = (n: number) => (b: B) => b.const(n);
  equal(both(loop(y, times8), loop(y, shifted)));
  equal(both(loop(y, times8, true), loop(y, shifted))); // the first has a parameter more, which nothing reads
  equal(both(loop(k(5), times8), ret((b, x) => b.mul(x, b.const(40)))));
  // the second clamp does nothing: the ranges know that for every turn, and one turn alone would not show it
  const twice = (b: B, s: V, x: V) => b.clamp(b.add(b.clamp(s, { lo: -500, hi: 500 }), x), { lo: -500, hi: 500 });
  equal(both(loop(y, twice), loop(y, (b, s, x) => b.clamp(b.add(s, x), { lo: -500, hi: 500 }))));
  // nine turns are more than are walked; the answer says so
  const nine = both(loop(k(9), times8), ret((b, x) => b.mul(x, b.const(72))));
  assert.match((nine as { reason: string }).reason, /at most 8 turns/);
  const off = both(loop(y, times8), loop((b, _, y) => b.add(y, b.const(1)), times8));
  assert.deepEqual(off, { verdict: 'different', inputs: [1, 0], before: '0', after: '8' });
});

test('traps count, whatever they say; a division by a constant that is not zero has none', () => {
  equal(both(ret((b, x) => b.div(x, b.const(1))), ret((_, x) => x)));
  assert.deepEqual(both(ret((b, x) => b.div(x, x)), ret(b => b.const(1))), { verdict: 'different', inputs: [0, 0], before: 'a trap', after: '1' });
  assert.deepEqual(both(ret((b, x) => b.div(x, b.const(-1))), ret((b, x) => b.sub(b.const(0), x))), { verdict: 'different', inputs: [-0x80000000, 0], before: 'a trap', after: '-2147483648' });
  equal(both(ret((b, x) => b.add(b.index(x, 8), b.index(x, 4))), ret((b, x) => b.shl(b.index(x, 4), b.const(1)))));
});

test('black boxes: the same one with the same arguments gives the same, reads see writes, effects keep their order', () => {
  const s = (b: B, x: V, y: V) => b.sample(x);
  equal(both(ret((b, x, y) => b.sub(s(b, x, y), s(b, x, y))), ret((b, x) => b.mul(b.sample(x), b.const(0)))));
  const between = (b: B, x: V) => (b.sample(x), b.send(x), b.ret(b.sample(x))), before = (b: B, x: V) => {
    const v = b.sample(x);
    b.send(x);
    b.ret(v);
  };
  assert.equal(both(between, before).verdict, 'unknown', 'what was sent may change what is read');
  equal(both(between, between));
  const two = (first: number, second: number) => (b: B, x: V) => (b.send(b.const(first)), b.send(b.const(second)), b.ret(x));
  assert.match((both(two(1, 2), (b, x) => (b.send(b.const(1)), b.ret(x))) as { reason: string }).reason, /effects differ: send before, nothing after/);
  assert.equal(both(two(1, 2), two(2, 1)).verdict, 'unknown');
  // a sample states its bounds
  equal(both(ret((b, x) => b.clamp(b.sample(x), { lo: -32768, hi: 40000 })), ret((b, x) => b.sample(x))));
  assert.match((both(ret((b, x) => b.clamp(b.sample(x), { lo: -32767, hi: 40000 })), ret((b, x) => b.sample(x))) as { reason: string }).reason, /depends on sample, which has none/);
});

test('black boxes with the same name in different IRs can compute different results', () => {
  const make = (offset: number) => tk.ir('same').use(tk.frag.edges)
    .op('foo', { args: 1, eval: ([x]) => (x + offset) | 0 })
    .op('send', { args: 1, effect: 'call', result: false });
  const f = (ir: ReturnType<typeof make>) => ir.module().fn('f', ['x'], (b, x) => b.ret(b.foo(x)));
  const send = (ir: ReturnType<typeof make>) => ir.module().fn('f', ['x'], (b, x) => { b.send(x); b.ret(x); });
  const a = make(0), b = make(1);
  equal(compare(f(a), f(a)));
  assert.equal(compare(f(a), f(b)).verdict, 'different');
  assert.equal(compare(send(a), send(b)).verdict, 'unknown');
});

test('black-box numeric attributes preserve signed zero, NaN and both infinities', () => {
  const values = [-0, 0, NaN, Infinity, -Infinity];
  const ir = tk.ir('numbers').use(tk.frag.edges)
    .op('tag', { args: 1, attrs: { k: 'num' }, eval: (_, { k }) => values.findIndex(v => Object.is(v, k)) });
  const f = (k: number) => ir.module().fn('f', ['x'], (b, x) => b.ret(b.tag(x, { k })));
  for (const a of values) for (const b of values)
    assert.equal(compare(f(a), f(b)).verdict, Object.is(a, b) ? 'equal' : 'different');
});

const inMid = (f: (b: AnyBuilder, x: AnyValue, y: AnyValue) => unknown, results: 'i32'[] = ['i32']) => {
  const p = mid.program();
  p.define(p.declare('f', ['i32', 'i32'], results), f as never);
  return p.finish().ir.fn('f');
};

test("Mid's facts: one may be dropped, and added only where it holds", () => {
  const add = (facts: object, mask = -1) => inMid((b, x, y) => b.ret(b['i32.add'](b['i32.and'](x, b['i32.const'](mask)), b['i32.const'](1), facts)));
  equal(compare(add({ nsw: true }), add({})));
  assert.deepEqual(compare(add({}), add({ nsw: true })), { verdict: 'different', inputs: [0x7fffffff, 0], before: '-2147483648', after: 'a broken fact (nsw, nuw or exact)' });
  equal(compare(add({}, 0xffff), add({ nsw: true, nuw: true }, 0xffff)));
  // a broken fact that nothing uses, or that a choice leaves out, does no harm
  const chosen = (facts: object) => inMid((b, x, y) => b.ret(b.select(b['i32.add'](x, b['i32.const'](1), facts), y, b['i32.lt_s'](x, b['i32.const'](5)))));
  equal(compare(chosen({}), chosen({ nsw: true })));
  assert.match((compare(add({}), inMid((b, x) => b.ret(b['ptr.toint'](b['ptr.add'](b['ptr.fromint'](x), b['i32.const'](1), { inbounds: true })))))  as { reason: string }).reason, /inbounds/);
});

test('several results, floats as black boxes, and an op whose eval is wrong', () => {
  const pair = (swap: boolean) => inMid((b, x, y) => b.ret(...(swap ? [b['i32.add'](y, x), x] : [b['i32.add'](x, y), x])), ['i32', 'i32']);
  equal(compare(pair(false), pair(true)));
  const f = (g: (b: AnyBuilder, x: AnyValue, y: AnyValue) => AnyValue) => inMid((b, x, y) => b.ret(b['i32.reinterpret_f32'](g(b, b['f32.reinterpret_i32'](x), b['f32.reinterpret_i32'](y)))));
  equal(compare(f((b, x, y) => b['f32.neg'](b['f32.neg'](b['f32.mul'](x, y)))), f((b, x, y) => b['f32.mul'](x, y))));
  // x + 0 is x but for -0 and for the bits of a NaN: found by running both
  assert.equal(compare(f((b, x) => b['f32.add'](x, b['f32.const']({ bits: 0 }))), f((_, x) => x)).verdict, 'different');
  assert.equal(compare(f((b, x, y) => b['f32.add'](x, y)), f((b, x, y) => b['f32.add'](y, x))).verdict, 'unknown');
  const bad = tk.ir('bad').use(tk.frag.edges).op('next', means({ args: 1, eval: ([x]) => x }, ({ i32 }, [x]) => i32.add(x, 1))), mod = bad.module();
  const c = compare(mod.fn('f', ['x'], (b, x) => b.ret(b.next(x))), mod.fn('g', ['x'], (b, x) => b.ret(x)));
  assert.match((c as { reason: string }).reason, /eval and its meaning disagree/);
});

test("Mid's passes on random functions: what is called equal gives equal results, and little is left open", () => {
  const pick = random(77), passes = { simplify: simplifyFunction, gvn: gvnFunction, licm: licmFunction };
  const count = { equal: 0, different: 0, unknown: 0 };
  for (let n = 0; n < 60; n++) {
    const mod = randomMid(pick, { loops: n % 2 > 0, wide: n % 3 > 0 }), f = mod.fn('f');
    for (const [name, pass] of Object.entries(passes)) {
      const after = mod.clone().apply(tk.pass(name).run(fn => void pass(fn as never, {}))), c = compare(f, after.fn('f'), { ms: 1000, conflicts: 5000 });
      count[c.verdict]++;
      if (c.verdict === 'different') assert.fail(`${name}: ${JSON.stringify(c)}\n${f}\n${after.fn('f')}`);
      if (c.verdict === 'equal')
        for (let k = 0; k < 20; k++) {
          const xs = f.params.map((_, i) => sample(i < 2 ? 'i32' : 'i64', pick)), run = (m: typeof mod) => {
            try {
              return String(m.run('f', xs, { fuel: 20_000 }));
            } catch (e) {
              return (e as Error).message;
            }
          };
          const [a, b] = [run(mod), run(after)];
          if (!/fuel/.test(a + b)) assert.equal(a, b, `${name} of ${xs}\n${f}\n${after.fn('f')}`);
        }
    }
  }
  assert.ok(count.equal > 165, JSON.stringify(count));
});

test('one instruction changed in a random function: settled every time, and both runs say the same', () => {
  const pick = random(31), count = { equal: 0, different: 0, unknown: 0 };
  const OTHER: Record<string, string> = {
    add: 'sub', sub: 'xor', mul: 'add', and: 'or', or: 'xor', xor: 'or', shl: 'rotl', rotl: 'shl', shr_s: 'shr_u', shr_u: 'shr_s', eq: 'ne', ne: 'eq',
    lt_s: 'le_s', lt_u: 'lt_s', gt_s: 'ge_s', le_u: 'lt_u', ge_s: 'gt_s', div_s: 'div_u', div_u: 'div_s', rem_s: 'rem_u', rem_u: 'rem_s',
  };
  for (let n = 0; n < 150; n++) {
    const mod = randomMid(pick, { wide: n % 2 > 0 }), copy = mod.clone(), [f, g] = [mod.fn('f'), copy.fn('f')];
    const some = (g.values() as AnyValue[]).filter(v => v.kind.startsWith('i32.') && OTHER[v.kind.slice(4)]);
    if (!some.length) continue;
    const v = some[pick(some.length)];
    v.replaceWith((b: any) => b[`i32.${OTHER[v.kind.slice(4)]}`](v.arg(0), v.arg(1)));
    const c = compare(f, g), run = (m: typeof mod, xs: unknown[]) => {
      try {
        return String(m.run('f', xs));
      } catch {
        return 'a trap';
      }
    };
    count[c.verdict]++;
    if (c.verdict === 'different') assert.deepEqual([run(mod, c.inputs), run(copy, c.inputs)], [c.before, c.after]);
    if (c.verdict === 'equal')
      for (let k = 0; k < 40; k++) {
        const xs = f.params.map((_, i) => sample(i < 2 ? 'i32' : 'i64', pick));
        assert.equal(run(copy, xs), run(mod, xs), `${xs}\n${f}\n${g}`);
      }
  }
  assert.ok(count.unknown === 0 && count.different > 30, JSON.stringify(count));
});
