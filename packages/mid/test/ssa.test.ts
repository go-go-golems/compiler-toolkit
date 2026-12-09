// The SSA builder without a Wasm module: a front end's view. Variables are numbered, blocks come from the builder,
// edges are reported after each terminator, and a block is sealed once its predecessors are known.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { SsaBuilder, V128_ZERO, Mid } from '@go-go-golems/ctk-mid';
import type { ValType } from '@go-go-golems/ctk-mid';

/** a module with one function of the IR, built by `body` with an SSA builder over `vars` */
function build(params: ValType[], results: ValType[], vars: ValType[], body: (b: AnyBuilder, ssa: SsaBuilder) => void) {
  const mod = Mid.module();
  const fn = mod.fn('f', params.map(() => null), (b0, ...ps) => {
    const b = b0 as unknown as AnyBuilder;
    const ssa = new SsaBuilder(b, vars);
    ps.forEach((p, i) => ssa.writeVar(i, ssa.entry, p));
    body(b, ssa);
  });
  Object.assign(fn.meta, { index: 0, params, results, locals: vars.slice(params.length) });
  Object.assign(mod.meta, { fnNames: ['f'] });
  fn.apply(tk.std.verifySSA);
  return { mod, fn };
}

test('a loop header gets parameters for the variables the loop changes, and no others', () => {
  // f(n): i = 0; s = 0; while (i < n) { s += i; i += 1 } return s      (variables: 0 n, 1 i, 2 s)
  const { mod, fn } = build(['i32'], ['i32'], ['i32', 'i32', 'i32'], (b, ssa) => {
    const head = ssa.newBlock('loop'),
      body = ssa.newBlock('body'),
      exit = ssa.newBlock('exit');
    b.jump(head.to());
    ssa.edgesOut();
    b.at(head);
    b.br(b['i32.lt_s'](ssa.readVar(1, head), ssa.readVar(0, head)), body.to(), exit.to());
    ssa.edgesOut();
    ssa.seal(body);
    ssa.seal(exit);
    b.at(body);
    ssa.writeVar(2, body, b['i32.add'](ssa.readVar(2, body), ssa.readVar(1, body)));
    ssa.writeVar(1, body, b['i32.add'](ssa.readVar(1, body), b['i32.const'](1)));
    b.jump(head.to());
    ssa.edgesOut();
    ssa.seal(head); // the back edge is known: n's parameter is trivial and goes, i's and s's stay
    b.at(exit);
    b.ret(ssa.readVar(2, exit));
  });
  const head = fn.blocks.find(blk => blk.name.startsWith('loop'))!;
  assert.deepEqual(
    head.params.map(p => p.type),
    ['i32', 'i32'],
  );
  assert.deepEqual(mod.run('f', [10]), [45]);
  assert.deepEqual(mod.run('f', [0]), [0]);
});

test('blocks a front end makes itself and adopts give the same function as blocks from newBlock', () => {
  // the loop above, with the blocks made by the builder `b` (a front end's labels: its own names, a parameter of its own)
  const { mod, fn } = build(['i32'], ['i32'], ['i32', 'i32', 'i32'], (b, ssa) => {
    const head = b.block('head');
    const body = b.block('body');
    const exit = b.block('exit');
    const [r] = b.params(exit, 1);
    for (const blk of [head, body, exit]) ssa.adopt(blk);
    b.jump(head.to());
    ssa.edgesOut();
    b.at(head);
    b.br(b['i32.lt_s'](ssa.readVar(1, head), ssa.readVar(0, head)), body.to(), exit.to(ssa.readVar(2, head)));
    ssa.edgesOut();
    ssa.seal(body);
    ssa.seal(exit);
    b.at(body);
    ssa.writeVar(2, body, b['i32.add'](ssa.readVar(2, body), ssa.readVar(1, body)));
    ssa.writeVar(1, body, b['i32.add'](ssa.readVar(1, body), b['i32.const'](1)));
    b.jump(head.to());
    ssa.edgesOut();
    ssa.seal(head);
    b.at(exit);
    b.ret(r);
  });
  // the header's parameters are i and s, appended to none of its own; exit keeps its own parameter only
  assert.equal(fn.blocks.find(blk => blk.name === 'head')!.params.length, 2);
  assert.equal(fn.blocks.find(blk => blk.name === 'exit')!.params.length, 1);
  assert.deepEqual(mod.run('f', [10]), [45]);
  assert.deepEqual(mod.run('f', [0]), [0]);
});

test('a variable read before any write is the zero of its type, made in the entry block', () => {
  const vars: ValType[] = ['i32', 'i64', 'f32', 'f64', 'v128', 'funcref'];
  const { mod, fn } = build([], vars, vars, (b, ssa) => {
    const next = ssa.newBlock('next');
    b.jump(next.to());
    ssa.edgesOut();
    ssa.seal(next);
    b.at(next);
    b.ret(...vars.map((_, x) => ssa.readVar(x, next)));
  });
  assert.equal(fn.entry.values().length, vars.length + 1); // the zeros, then the jump
  assert.deepEqual(mod.run('f', []), [0, 0n, 0, 0n, V128_ZERO, null]);
});

test('a join of two different values is a parameter; of the same value, none', () => {
  // f(c): x = c ? 1 : 2; y = 7 on both arms; return x + y         (variables: 0 c, 1 x, 2 y)
  const { mod, fn } = build(['i32'], ['i32'], ['i32', 'i32', 'i32'], (b, ssa) => {
    const seven = b['i32.const'](7);
    const then = ssa.newBlock('then'),
      other = ssa.newBlock('else'),
      join = ssa.newBlock('join');
    b.br(ssa.readVar(0, ssa.entry), then.to(), other.to());
    ssa.edgesOut();
    ssa.seal(then);
    ssa.seal(other);
    for (const [blk, k] of [[then, 1], [other, 2]] as const) {
      b.at(blk);
      ssa.writeVar(1, blk, b['i32.const'](k));
      ssa.writeVar(2, blk, seven);
      b.jump(join.to());
      ssa.edgesOut();
    }
    ssa.seal(join);
    b.at(join);
    b.ret(b['i32.add'](ssa.readVar(1, join), ssa.readVar(2, join)));
  });
  assert.equal(fn.blocks.find(blk => blk.name.startsWith('join'))!.params.length, 1);
  assert.deepEqual(mod.run('f', [1]), [8]);
  assert.deepEqual(mod.run('f', [0]), [9]);
});

test('as an updater on a finished function: a second definition of a value, read where the value was used', () => {
  // f(x, c): if (c) { y = x + 1 } ; return x * 2      — then y becomes a second definition of x on the `then` path
  const mod = Mid.module();
  const fn = mod.fn('f', [null, null], (b0, x, c) => {
    const b = b0 as unknown as AnyBuilder & Record<string, any>;
    const fnv = b.fn;
    const [then, join] = [fnv.addBlock('then'), fnv.addBlock('join')];
    b.br(c, then.to(), join.to());
    b.at(then);
    b['i32.add'](x, b['i32.const'](1));
    b.jump(join.to());
    b.at(join);
    b.ret(b['i32.mul'](x, b['i32.const'](2)));
  });
  Object.assign(fn.meta, { index: 0, params: ['i32', 'i32'], results: ['i32'] });
  const x = fn.params[0];
  const y = fn.block('then').values()[1];
  const ssa = SsaBuilder.updater(fn);
  const v = ssa.addVar('i32');
  ssa.writeVar(v, fn.entry, x);
  ssa.writeVar(v, fn.block('then'), y);
  const mul = fn.block('join').values().find(u => u.kind === 'i32.mul')!;
  mul.setArg(0, ssa.readVar(v, fn.block('join')));
  fn.apply(tk.std.verifySSA);
  assert.equal(fn.block('join').params.length, 1);
  assert.deepEqual([mod.run('f', [5, 0]), mod.run('f', [5, 1])], [[10], [12]]);
});
