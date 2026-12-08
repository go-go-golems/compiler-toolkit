// The rtq library layer (src/rtq): NumberAdd, built by hand as the rtq compiler is to emit it, runs on mid's
// interpreter and as WebAssembly, and agrees with the host's `+` on every pair of a grid of numbers that crosses the
// Smi range, the boxed numbers and the special values.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { GLOBAL, HeapView, LAYOUT, RuntimeModule, SIZE, SMI_MAX, SMI_MIN, defineNumberAdd, interpreterContext } from '../src/index.ts';

/** the host's WebAssembly, typed for what this test uses (the package compiles without the DOM library) */
const W = (globalThis as unknown as { WebAssembly: { Module: new (b: Uint8Array) => object; Instance: new (m: object) => { exports: Record<string, unknown> } } }).WebAssembly;

const GRID = [0, 1, -1, 3, SMI_MAX, SMI_MIN, 2 ** 30, SMI_MIN - 1, 0.5, -2.25, -0, NaN, Infinity, -Infinity, 1e308, Number.MIN_VALUE];

function build() {
  const m = new RuntimeModule();
  defineNumberAdd(m);
  const out = m.finish();
  out.ir.apply(tk.std.verifySSA);
  return out;
}

/** a JS number is held as a Smi exactly when it is an integer in the Smi range and not -0 */
const isSmiNumber = (x: number) => Number.isInteger(x) && x >= SMI_MIN && x <= SMI_MAX && !Object.is(x, -0);

function checkGrid(heap: HeapView, add: (a: number, b: number) => number) {
  const tagged = GRID.map(x => heap.number(x));
  for (const [i, x] of GRID.entries())
    for (const [j, y] of GRID.entries()) {
      const r = add(tagged[i], tagged[j]);
      assert.ok(Object.is(heap.read(r), x + y), `${x} + ${y}: got ${heap.describe(r)}, want ${x + y}`);
      // V8's rule: a Smi when both operands are Smis and the sum stays in range, else a new HeapNumber
      assert.equal(heap.isSmi(r), isSmiNumber(x) && isSmiNumber(y) && isSmiNumber(x + y), `${x} + ${y}: ${heap.describe(r)}`);
    }
}

test("NumberAdd on mid's interpreter agrees with the host's + on the grid", () => {
  const { ir, names } = build();
  const ctx = interpreterContext(ir, names);
  checkGrid(new HeapView(ctx.dv).init(), (a, b) => ir.run('NumberAdd', [a, b], ctx)[0] as number);
});

test("NumberAdd as WebAssembly agrees with the host's + on the grid", () => {
  const { ir, shell } = build();
  const inst = new W.Instance(new W.Module(encode(emitModule(shell, ir).module)));
  const heap = new HeapView(new DataView((inst.exports.memory as { buffer: ArrayBuffer }).buffer)).init();
  checkGrid(heap, inst.exports.NumberAdd as (a: number, b: number) => number);
});

test('a boxed result takes 16 bytes of the allocation space; a full space traps', () => {
  const { ir, names } = build();
  const ctx = interpreterContext(ir, names);
  const heap = new HeapView(ctx.dv).init();
  const top = ctx.globals[GLOBAL.top];
  const half = heap.number(0.5);
  assert.equal(ir.run('NumberAdd', [half, half], ctx)[0], LAYOUT.allocationStart + 1);
  assert.equal(top.value, LAYOUT.allocationStart + SIZE.heapNumber);
  // a Smi result allocates nothing
  ir.run('NumberAdd', [heap.number(1), heap.number(2)], ctx);
  assert.equal(top.value, LAYOUT.allocationStart + SIZE.heapNumber);
  ctx.globals[GLOBAL.limit].value = (top.value as number) + SIZE.heapNumber - 1;
  assert.throws(() => ir.run('NumberAdd', [half, half], ctx), /unreachable/);
});

test("the typeswitch's last case costs no test: NumberAdd loads no map", () => {
  const { ir } = build();
  const kinds = [...ir.fn('NumberAdd').values()].map(v => v.kind as string);
  assert.equal(kinds.filter(k => k === 'i32.load').length, 0);
  // the four combinations of Smi and HeapNumber take two Smi tests on each path, three tests in all
  assert.equal(kinds.filter(k => k === 'i32.eqz').length, 3);
});
