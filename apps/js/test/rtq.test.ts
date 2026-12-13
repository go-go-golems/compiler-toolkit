// The rtq library layer (src/rtq): NumberAdd, built by hand as the rtq compiler is to emit it, runs on mid's
// interpreter and as WebAssembly, and agrees with the host's `+` on every pair of a grid of numbers that crosses the
// Smi range, the boxed numbers and the special values; under each tagging (heap.ts: an i32 with 31-bit Smis, an i64
// with 32-bit Smis), since the same source builds both.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { GLOBAL, HeapView, LAYOUT, RuntimeModule, SIZE, TAGGINGS, defineNumberAdd, interpreterContext, isSmiNumber } from '../src/index.ts';
import type { Tagged, Tagging } from '../src/index.ts';

/** the host's WebAssembly, typed for what this test uses (the package compiles without the DOM library) */
const W = (globalThis as unknown as { WebAssembly: { Module: new (b: Uint8Array) => object; Instance: new (m: object) => { exports: Record<string, unknown> } } }).WebAssembly;

/** the grid: both Smi ranges' bounds and their neighbours, boxed numbers, the special values */
const GRID = [0, 1, -1, 3, 2 ** 30 - 1, -(2 ** 30), 2 ** 30, -(2 ** 30) - 1, 2 ** 31 - 1, -(2 ** 31), 2 ** 31, -(2 ** 31) - 1, 0.5, -2.25, -0, NaN, Infinity, -Infinity, 1e308, Number.MIN_VALUE];

function build(tagging: Tagging) {
  const m = new RuntimeModule(tagging);
  defineNumberAdd(m);
  const out = m.finish();
  out.ir.apply(tk.std.verifySSA);
  return out;
}

function checkGrid(heap: HeapView, add: (a: Tagged, b: Tagged) => Tagged) {
  const t = heap.tagging;
  const tagged = GRID.map(x => heap.number(x));
  for (const [i, x] of GRID.entries())
    for (const [j, y] of GRID.entries()) {
      const r = add(tagged[i], tagged[j]);
      assert.ok(Object.is(heap.read(r), x + y), `${t.name}: ${x} + ${y}: got ${heap.describe(r)}, want ${x + y}`);
      // V8's rule: a Smi when both operands are Smis and the sum stays in range, else a new HeapNumber
      assert.equal(heap.isSmi(r), isSmiNumber(x, t) && isSmiNumber(y, t) && isSmiNumber(x + y, t), `${t.name}: ${x} + ${y}: ${heap.describe(r)}`);
    }
}

for (const tagging of Object.values(TAGGINGS)) {
  const n = tagging.name;
  test(`${n} tagging: NumberAdd on mid's interpreter agrees with the host's + on the grid`, () => {
    const { ir, names } = build(tagging);
    const ctx = interpreterContext(ir, names);
    checkGrid(new HeapView(ctx.dv, tagging).init(), (a, b) => ir.run('NumberAdd', [a, b], ctx)[0] as Tagged);
  });

  test(`${n} tagging: NumberAdd as WebAssembly agrees with the host's + on the grid`, () => {
    const { ir, module: shell } = build(tagging);
    const inst = new W.Instance(new W.Module(encode(emitModule(shell, ir).module)));
    const heap = new HeapView(new DataView((inst.exports.memory as { buffer: ArrayBuffer }).buffer), tagging).init();
    checkGrid(heap, inst.exports.NumberAdd as (a: Tagged, b: Tagged) => Tagged);
  });

  test(`${n} tagging: a boxed result takes 16 bytes of the allocation space; a full space traps`, () => {
    const { ir, names } = build(tagging);
    const ctx = interpreterContext(ir, names);
    const heap = new HeapView(ctx.dv, tagging).init();
    const top = ctx.globals[GLOBAL.top];
    const half = heap.number(0.5);
    assert.equal(heap.address(ir.run('NumberAdd', [half, half], ctx)[0] as Tagged), LAYOUT.allocationStart);
    assert.equal(top.value, LAYOUT.allocationStart + SIZE.heapNumber);
    // a Smi result allocates nothing
    ir.run('NumberAdd', [heap.number(1), heap.number(2)], ctx);
    assert.equal(top.value, LAYOUT.allocationStart + SIZE.heapNumber);
    ctx.globals[GLOBAL.limit].value = (top.value as number) + SIZE.heapNumber - 1;
    assert.throws(() => ir.run('NumberAdd', [half, half], ctx), /unreachable/);
  });

  test(`${n} tagging: the typeswitch's last case costs no test: NumberAdd loads no map`, () => {
    const { ir } = build(tagging);
    const kinds = [...ir.fn('NumberAdd').values()].map(v => v.kind as string);
    assert.equal(kinds.filter(k => k === `${n}.load` || k === 'i32.load').length, 0);
    // the four combinations of Smi and HeapNumber take two Smi tests on each path, three tests in all
    assert.equal(kinds.filter(k => k === `${n}.eqz`).length, 3);
  });
}
