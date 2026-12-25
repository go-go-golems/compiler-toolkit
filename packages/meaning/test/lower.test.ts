// `toMid`: a module of a task-specific IR as a Mid program, run on Mid's interpreter and as Wasm.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Module } from '@go-go-golems/compiler-toolkit';
import { Mid, Trap, mid, verifyMid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compare, means, toMid } from '@go-go-golems/ctk-meaning';
import type { ToMidOptions } from '@go-go-golems/ctk-meaning';
import { random, sample } from '../src/compare.ts';
import { Dsp } from './dsp.ts';
import { randomDsp } from './programs.ts';

/** the module's functions as Wasm exports */
function wasm(mod: Module<any>, options?: ToMidOptions, imports = {}): Record<string, (...xs: any[]) => any> {
  const W = (globalThis as any).WebAssembly;
  return new W.Instance(new W.Module(wasmBinary(toMid(mod, options))), imports).exports;
}

test('straight-line code: the module, Mid and Wasm give the same', () => {
  const mod = Dsp.module();
  mod.fn('mix', ['x', 'y'], (b, x, y) => b.ret(b.clamp(b.sat16(b.q31(x, y), b.abs(y)), { lo: -100, hi: 20000 })));
  const program = toMid(mod), { mix } = wasm(mod);
  program.ir.apply(verifyMid);
  for (const x of [0, 1, -5, 1 << 30, -0x80000000, 0x7fffffff])
    for (const y of [0, 3, -9, 1 << 29, -0x80000000]) {
      const r = mod.run('mix', [x, y]);
      assert.deepEqual([program.ir.run('mix', [x, y]), mix(x, y)], [[r], r]);
    }
  assert.equal(compare(mod.fn('mix'), program.ir.fn('mix')).verdict, 'equal');
});

test('random programs: the interpreter, Mid and Wasm give the same, and compare says so', () => {
  const pick = random(6);
  let traps = 0;
  for (let n = 0; n < 200; n++) {
    const mod = randomDsp(pick), { ir } = toMid(mod), { f } = wasm(mod);
    const on = (run: () => unknown): string => {
      try {
        return String(run());
      } catch {
        return 'a trap';
      }
    };
    for (let k = 0; k < 8; k++) {
      const xs = [sample('i32', pick), sample('i32', pick)], r = on(() => mod.run('f', xs));
      assert.deepEqual([on(() => ir.run('f', xs)), on(() => f(...xs))], [r, r], `${xs}\n${mod.fn('f')}`);
      if (r === 'a trap') traps++;
    }
    assert.equal(compare(mod.fn('f'), ir.fn('f')).verdict, 'equal', String(mod.fn('f')));
  }
  assert.ok(traps > 20, `${traps} traps`);
});

test('a loop with block parameters, a switch and an early return', () => {
  const mod = Dsp.module();
  mod.fn('sum', ['n'], (b, n) => {
    const [head, body, exit] = ['head', 'body', 'exit'].map(name => b.block(name)), [i, s] = b.params(head, 2), zero = b.const(0);
    b.jump(head.to(zero, zero));
    b.at(head).br(b.lt(i, n), body.to(), exit.to());
    b.at(body).jump(head.to(b.add(i, b.const(1)), b.sat16(s, b.mul(i, i))));
    b.at(exit).ret(s);
  });
  mod.fn('pick', ['k', 'x'], (b, k, x) => {
    const [two, other] = [b.block('two'), b.block('other')], [r] = b.params(other, 1);
    b.switch(k, [[2, two.to()], [5, other.to(b.const(50))]], other.to(x));
    b.at(two).ret(b.const(20));
    b.at(other).ret(r);
  });
  const { sum, pick } = wasm(mod);
  for (const n of [-1, 0, 1, 5, 60]) assert.equal(sum(n), mod.run('sum', [n]));
  for (const k of [0, 2, 5]) assert.equal(pick(k, 7), mod.run('pick', [k, 7]));
});

test('phis become block parameters', () => {
  const ir = tk.ir('ssa').use(tk.frag.cfg, tk.frag.ssa)
    .op('const', means({ attrs: { value: 'i32' } }, (_, __, { value }) => value))
    .op('add', means({ args: 2 }, ({ i32 }, [x, y]) => i32.add(x, y)))
    .op('lt', means({ args: 2 }, ({ i32 }, [x, y]) => i32.lt_s(x, y)));
  const mod = ir.module();
  mod.fn('sum', ['n'], (b, n) => {
    const entry = b.current, head = b.block('head'), body = b.block('body'), exit = b.block('exit'), zero = b.const(0);
    b.br(head).at(head);
    const i = b.phi(), s = b.phi();
    b.cbr(b.lt(i, n), body, exit).at(body);
    const i1 = b.add(i, b.const(1)), s1 = b.add(s, i);
    b.br(head).at(exit).ret(s);
    i.incoming(entry, zero).incoming(body, i1);
    s.incoming(entry, zero).incoming(body, s1);
  });
  assert.equal(mod.run('sum', [10]), 45);
  assert.equal(wasm(mod).sum(10), 45);
  assert.deepEqual(toMid(mod).ir.fn('sum').block('head').params.map(p => p.type), ['i32', 'i32']);
});

test('types other than i32 come from what the ops take and give', () => {
  const ir = tk.ir('wide').use(tk.frag.edges)
    .op('big', means({ args: 1, gives: 'i64' }, ({ i64 }, [x]) => i64.extend_i32_s(x)))
    .op('mix', means({ args: 2, takes: ['i64', 'i32'], gives: 'i64' }, ({ i64 }, [x, k]) => i64.shl(x, i64.extend_i32_u(k))))
    .op('scale', means({ args: 2, takes: ['f64'], gives: 'f64' }, ({ f64 }, [x, y]) => f64.mul(x, y)));
  const mod = ir.module();
  mod.fn('f', ['x', 'k', 'n'], (b, x, k, n) => {
    const next = b.block('next'), [y] = b.params(next, 1);
    b.jump(next.to(b.mix(x, k)));
    b.at(next).ret(b.mix(y, n));
  });
  mod.fn('g', ['x', 'y'], (b, x, y) => b.ret(b.scale(x, y)));
  const program = toMid(mod), { f, g } = wasm(mod);
  assert.deepEqual(program.ir.fns.map(x => x.meta.params), [['i64', 'i32', 'i32'], ['f64', 'f64']]);
  assert.equal(f(3n, 4, 1), 96n);
  assert.equal(g(1.5, 4), 6);
  mod.fn('bad', ['x'], (b, x) => b.ret(b.mix(x, x)));
  assert.throws(() => toMid(mod), /bad: %x is an i64, and mix takes an i32/);
});

test('a check becomes a branch to a trap', () => {
  const mod = Dsp.module();
  mod.fn('at', ['i'], (b, i) => b.ret(b.add(b.index(i, 8), b.index(b.add(i, b.const(1)), 8))));
  const program = toMid(mod), { at } = wasm(mod);
  assert.deepEqual([0, 6].map(i => [mod.run('at', [i]), at(i)]), [[1, 1], [13, 13]]);
  for (const i of [7, 8, -1]) {
    assert.throws(() => mod.run('at', [i]), Trap);
    assert.throws(() => program.ir.run('at', [i]), Trap);
    assert.throws(() => at(i), /unreachable/);
  }
  assert.equal(compare(mod.fn('at'), program.ir.fn('at')).verdict, 'equal');
});

test('a black box needs a case; a case written by hand goes first; every value knows its origin', () => {
  const mod = Dsp.module();
  mod.fn('f', ['i'], (b, i) => {
    const s = b.sample(b.index(i, 4));
    b.send(b.mul(s, b.const(2)));
    b.ret(b.clamp(s, { lo: 0, hi: 100 }));
  });
  assert.throws(() => toMid(mod), /f: sample has no meaning and no case/);
  const p = mid.program({ mems: [{ limits: { min: 1, max: 1 } }] }), sent: number[] = [];
  const send = p.importFunction('env', 'send', ['i32'], []);
  const lowering = tk.lower(Dsp, Mid, 'samples')
    .op('sample', (v, b, [i], _blocks, inner) => {
      assert.equal(inner.get(v.arg(0)), i);
      return b['i32.load16_s'](b['i32.shl'](i, b['i32.const'](1)), { offset: 0, align: 1 });
    })
    .op('send', (v, b, [x]) => void b.call(x, { func: send, ty: '' }))
    .op('mul', (v, b, [x, y]) => (v.arg(1).is('const', { value: 2 }) ? b['i32.shl'](x, b['i32.const'](1)) : b['i32.mul'](x, y)));
  const { ir } = toMid(mod, { lowering, into: p }), fn = ir.fn('f');
  assert.deepEqual([fn.values('i32.mul').length, fn.values('i32.shl').length], [0, 2]);
  const [select] = fn.values('select').slice(-1);
  assert.equal(String(select.origin()[0]), String(mod.fn('f').values('clamp')[0]));
  const { f } = new (globalThis as any).WebAssembly.Instance(new (globalThis as any).WebAssembly.Module(wasmBinary(p.finish())), { env: { send: (x: number) => sent.push(x) } }).exports;
  assert.deepEqual([f(1), sent], [0, [0]]);
  assert.throws(() => toMid(mod, { lowering: tk.lower(Mid, Dsp) as never }), /goes from mid to dsp/);
});
