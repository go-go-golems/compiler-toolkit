// Translation to SSA: block parameters for exactly the locals a loop changes, unreachable code left out, multi-value
// through block parameters and projections, br_table as a switch, and a type on every value.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile, instantiate } from '../src/runtime.ts';
import { I, wasm } from './asm.ts';

test('a loop header gets parameters for the locals the loop changes, and no others', () => {
  // sum(n): s = 0; i = 0; do { s += i; i += 1 } while (i < n); return s
  const c = compile(
    wasm({
      types: [[['i32'], ['i32']]],
      funcs: [
        {
          type: 0,
          locals: ['i32', 'i32'],
          export: 'sum',
          body: [
            I.loop(),
            ...[I.get(2), I.get(1), I['i32.add'], I.set(2)],
            ...[I.get(1), I.i32(1), I['i32.add'], I.tee(1)],
            ...[I.get(0), I['i32.lt_s'], I.br_if(0)],
            I.end,
            I.get(2),
          ],
        },
      ],
    }),
  );
  const f = c.ir.fns[0];
  f.apply(tk.std.verifySSA);
  const head = f.blocks.find(b => b.name.startsWith('loop'))!;
  assert.equal(head.params.length, 2); // i and s; n is not changed in the loop
  assert.deepEqual(
    head.params.map(p => p.type),
    ['i32', 'i32'],
  );
  assert.equal(f.params[0].type, 'i32');
  assert.deepEqual(instantiate(c).invoke('sum', [10]), [45]);
});

test('a local read in a loop it is not written in is no parameter (trivial parameters are removed)', () => {
  // while (i < n) i += 1, with n read in the loop: a read of n in the unsealed header makes an incomplete parameter,
  // which becomes trivial (n on both edges) and is removed when the header is sealed
  const c = compile(
    wasm({
      types: [[['i32'], ['i32']]],
      funcs: [
        {
          type: 0,
          locals: ['i32'],
          export: 'count',
          body: [
            I.block(),
            I.loop(),
            ...[I.get(1), I.get(0), I['i32.lt_s'], I['i32.eqz'], I.br_if(1)],
            ...[I.get(1), I.i32(1), I['i32.add'], I.set(1), I.br(0)],
            I.end,
            I.end,
            I.get(1),
          ],
        },
      ],
    }),
  );
  const f = c.ir.fns[0];
  f.apply(tk.std.verifySSA);
  const head = f.blocks.find(b => b.name.startsWith('loop'))!;
  assert.equal(head.params.length, 1);
  assert.deepEqual(instantiate(c).invoke('count', [7]), [7]);
});

test('code after br is validated but not translated', () => {
  const c = compile(
    wasm({
      types: [[[], ['i32']]],
      funcs: [
        {
          type: 0,
          export: 'f',
          body: [I.block('i32'), I.i32(1), I.br(0), I.i32(2), I['i32.add'], I.end],
        },
      ],
    }),
  );
  const f = c.ir.fns[0];
  assert.equal(f.values('i32.add').length, 0);
  assert.deepEqual(
    f.values('i32.const').map(v => v.value),
    [1],
  );
  assert.deepEqual(instantiate(c).invoke('f', []), [1]);
});

test('multi-value: a block with parameters and results, a call with two results', () => {
  // type 0: [] -> [i32 i32]; type 1: [] -> [i32]; type 2: [i32] -> [i32 i32]
  const c = compile(
    wasm({
      types: [
        [[], ['i32', 'i32']],
        [[], ['i32']],
        [['i32'], ['i32', 'i32']],
      ],
      funcs: [
        { type: 0, body: [I.i32(7), I.block(2), I.i32(2), I.end] },
        { type: 1, export: 'f', body: [I.call(0), I['i32.sub']] },
      ],
    }),
  );
  const g = c.ir.fns[1];
  const call = g.values('call')[0];
  assert.equal(call.type, 'tuple');
  assert.deepEqual(
    g.values('proj').map(p => [p.index, p.type]),
    [
      [0, 'i32'],
      [1, 'i32'],
    ],
  );
  assert.deepEqual(instantiate(c).invoke('f', []), [5]);
});

test('br_table is a switch', () => {
  // f(x) = [10, 20][x] or 30
  const c = compile(
    wasm({
      types: [[['i32'], ['i32']]],
      funcs: [
        {
          type: 0,
          export: 'f',
          body: [
            ...[I.block(), I.block(), I.block()],
            ...[I.get(0), I.br_table([0, 1], 2)],
            ...[I.end, I.i32(10), I.return],
            ...[I.end, I.i32(20), I.return],
            ...[I.end, I.i32(30)],
          ],
        },
      ],
    }),
  );
  const f = c.ir.fns[0];
  assert.equal(f.values('switch').length, 1);
  const inst = instantiate(c);
  assert.deepEqual(
    [0, 1, 2, -1].map(x => inst.invoke('f', [x])[0]),
    [10, 20, 30, 30],
  );
});

test('a NaN payload survives a call, a local and reinterpret', () => {
  const c = compile(
    wasm({
      types: [[['f32'], ['i32']]],
      funcs: [{ type: 0, locals: ['f32'], export: 'f', body: [I.get(0), I['f32.neg'], I.set(1), I.get(1), I['i32.reinterpret_f32']] }],
    }),
  );
  assert.deepEqual(instantiate(c).invoke('f', [0x7fa00001]), [0xffa00001 | 0]);
});
