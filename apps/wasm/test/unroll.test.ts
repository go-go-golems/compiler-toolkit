// Loop unrolling (opt/unroll.ts) at its edges: trip counts divisible by 8, 4 and 2 only, an odd one, a short loop,
// one whose trip count depends on the argument, and a body too large; values used after the loop (they come from the
// last copy); a rotation of carried values; memory loops whose checks are versioned in the checked build, with
// out-of-bounds accesses in the middle of the loop. The outcomes are compared with the reference interpreter's on the
// interpreter after the passes (unroll, bounds, checks) and natively in both builds (differential.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile } from '../src/runtime.ts';
import { unrollLoops } from '@go-go-golems/ctk-mid';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

const { get, set, tee } = I;
const op = (n: string) => I[n as keyof typeof I] as number[];
const loop = (...body: number[][]): number[] => [...I.loop(), ...body.flat(), ...I.end];
const x = get(0);
/** s = s * m + n, n counting down from `from` to 1 (locals 1 = n, 2 = s) */
const countdown = (from: number[], m: number) => [
  ...from, ...set(1), ...x, ...set(2),
  ...loop([...get(2), ...I.i32(m), ...op('i32.mul'), ...get(1), ...op('i32.add'), ...set(2), ...get(1), ...I.i32(1), ...op('i32.sub'), ...tee(1), ...I.br_if(0)]),
  ...get(2),
];
const funcs: [name: string, body: number[], loops: number[]][] = [
  // 64 trips, (a, b, c, d) = (b, c, d, (a + b) ^ i): a rotation; all four and i used after the loop (locals 1 = i, 2..5)
  ['rot', [
    ...I.i32(0), ...set(1), ...x, ...set(2), ...x, ...I.i32(3), ...op('i32.mul'), ...set(3), ...x, ...I.i32(0x5555), ...op('i32.xor'), ...set(4), ...I.i32(7), ...set(5),
    ...loop([...get(2), ...get(3), ...op('i32.add'), ...get(1), ...op('i32.xor'), ...get(3), ...set(2), ...get(4), ...set(3), ...get(5), ...set(4), ...set(5),
      ...get(1), ...I.i32(1), ...op('i32.add'), ...tee(1), ...I.i32(64), ...op('i32.ne'), ...I.br_if(0)]),
    ...get(2), ...get(3), ...op('i32.xor'), ...get(4), ...op('i32.xor'), ...get(5), ...op('i32.xor'), ...get(1), ...op('i32.add'),
  ], [8]],
  // i = 0, 4, …, 140 (36 trips, < 144 unsigned): by 4
  ['by4', [
    ...I.i32(0), ...set(1), ...x, ...set(2),
    ...loop([...get(2), ...I.i32(3), ...op('i32.mul'), ...get(1), ...x, ...op('i32.add'), ...op('i32.xor'), ...set(2), ...get(1), ...I.i32(4), ...op('i32.add'), ...tee(1), ...I.i32(144), ...op('i32.lt_u'), ...I.br_if(0)]),
    ...get(2),
  ], [4]],
  ['by2', countdown(I.i32(50), 5), [2]],
  ['odd', countdown(I.i32(63), 5), [1]],
  ['short', countdown(I.i32(8), 5), [1]],
  ['dyn', countdown([...x, ...I.i32(31), ...op('i32.and'), ...I.i32(1), ...op('i32.add')], 5), [1]],
  // 32 trips, a body of more than 64 values: not unrolled
  ['big', [
    ...I.i32(32), ...set(1), ...x, ...set(2),
    ...loop([...Array.from({ length: 24 }, (_, k) => [...get(2), ...I.i32(k + 3), ...op('i32.mul'), ...get(1), ...op('i32.xor'), ...set(2)]).flat(),
      ...get(1), ...I.i32(1), ...op('i32.sub'), ...tee(1), ...I.br_if(0)]),
    ...get(2),
  ], [1]],
  // mem[i] = i * x for i = 0, 4, …, 508; then s += mem[(x << 2) + j] for j = 0, 4, …, 508 (traps for large x)
  ['mem', [
    ...I.i32(0), ...set(1),
    ...loop([...get(1), ...get(1), ...x, ...op('i32.mul'), ...I.store(), ...get(1), ...I.i32(4), ...op('i32.add'), ...tee(1), ...I.i32(512), ...op('i32.ne'), ...I.br_if(0)]),
    ...I.i32(0), ...set(1), ...I.i32(0), ...set(2),
    ...loop([...get(2), ...x, ...I.i32(2), ...op('i32.shl'), ...get(1), ...op('i32.add'), ...I.load(), ...op('i32.add'), ...set(2), ...get(1), ...I.i32(4), ...op('i32.add'), ...tee(1), ...I.i32(512), ...op('i32.ne'), ...I.br_if(0)]),
    ...get(2),
  ], [8, 8]],
];
const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: funcs.map(([name, body]) => ({ type: 0, locals: ['i32', 'i32', 'i32', 'i32', 'i32'], export: name, body: [body] })),
  memory: 1,
});
const calls: Calls = [
  ['rot', 0], ['rot', 1], ['rot', -7], ['by4', 0], ['by4', 99], ['by2', 3], ['odd', 3], ['short', 3], ['dyn', 0], ['dyn', 30], ['dyn', 31],
  ['big', 5], ['mem', 1], ['mem', 100], ['mem', 16256], ['mem', 16257], ['mem', 16300], ['mem', -1], ['mem', 3],
];
const reference = outcomes(compile(bytes), calls);

test('unroll: the loops that qualify are unrolled by the largest factor that divides their trip count', () => {
  const c = compile(bytes);
  c.ir.apply(unrollLoops);
  c.ir.apply(tk.std.verifySSA);
  const bodies = (c.ir.fns as any[]).map(fn => tk.std.loops(fn).all.map((L: any) => L.body.length));
  assert.deepEqual(bodies, funcs.map(([, , loops]) => loops));
  assert.ok(reference.filter(o => 'trap' in o).length >= 2, 'out-of-bounds cases trap');
  assert.equal(new Set(reference.map(o => JSON.stringify(o))).size, calls.length - 2); // mem 16257, 16300 and -1 trap alike
});

test('unroll: same outcomes on the interpreter after the passes and natively, both builds', () =>
  scriptAgrees('unroll', bytes, calls, reference, ['unroll', 'bounds', 'checks']));
