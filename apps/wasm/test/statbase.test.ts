// Static-data bases on RV32 (ctk-backend's rv32/statbase.ts, CTK-015 phase 4c): accesses at constant addresses above
// 2047 go through a register holding s11 + their upper part, made before a call-free loop or shared by the accesses
// one makes reach, and never kept across a call or memory.grow, which can move memory and so s11.
//   - `loop`: a call-free loop reads and writes two words at 4096 and 4100: one base, made before the loop; the loop
//     has no access at a constant address left (without the pass: five).
//   - `moves`: writes a word at 8000, grows memory past the emulator's reservation (16 MiB, so the memory moves), then
//     reads and writes it again. A base kept across memory.grow would point into the old, unmapped memory and fault.
// The outcomes are the reference interpreter's, on the RV32 emulator and natively in both builds (differential.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/runtime.ts';
import { compileRv32Image } from '../src/rv32/compile.ts';
import { EmuRuntime } from '@go-go-golems/ctk-backend/rv32';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Fn } from '@go-go-golems/compiler-toolkit';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

const get = I.get,
  set = I.set;
const at = (off: number) => [...I.i32(0), ...I.load(off)];
const put = (off: number, value: number[]) => [...I.i32(0), ...value, ...I.store(off)];
const GROW = [0x40, 0x00];

const loop = [
  ...put(4096, get(0)), ...put(4100, I.i32(1)),
  ...get(0), ...I.i32(7), ...I['i32.and'], ...I.i32(2), ...I['i32.add'], ...set(1),
  ...I.loop(),
  // g1 = g1 * 3 + x; g2 = rotl(g2 ^ g1, 5)
  ...put(4096, [...at(4096), ...I.i32(3), ...I['i32.mul'], ...get(0), ...I['i32.add']]),
  ...put(4100, [...at(4100), ...at(4096), ...I['i32.xor'], ...I.i32(5), ...I['i32.rotl']]),
  ...get(1), ...I.i32(1), ...I['i32.sub'], ...I.tee(1), ...I.br_if(0), ...I.end,
  ...at(4096), ...at(4100), ...I['i32.add'],
];
const moves = [
  ...put(8000, get(0)),
  ...I.i32(260), ...GROW, ...I.drop,
  ...put(8000, [...at(8000), ...I.i32(0x9e3779b1 | 0), ...I['i32.mul']]),
  ...put(8004, [...at(8000), ...I.i32(17), ...I['i32.rotl']]),
  ...at(8000), ...at(8004), ...I['i32.xor'],
];
const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: [
    { type: 0, locals: ['i32'], export: 'loop', body: [loop] },
    { type: 0, export: 'moves', body: [moves] },
  ],
  memory: 1,
});
const calls: Calls = [['loop', 0], ['loop', 1], ['loop', 6], ['loop', -1], ['loop', 0x7fffffff], ['moves', 5], ['moves', 12345]];
const reference = outcomes(compile(bytes), calls);

/** the accesses at constant addresses above 2047 of a machine function, and its bases (natk), each with its loop depth */
function accesses(fn: Fn<any>): { far: number[]; bases: number[] } {
  const lp = tk.std.loops(fn);
  const far: number[] = [],
    bases: number[] = [];
  for (const v of fn.values() as AnyValue[]) {
    const depth = lp.depthOf(v.block!);
    if (['loadk', 'storek', 'storekz'].includes(v.kind) && (v.attrs.off < -2048 || v.attrs.off > 2047)) far.push(depth);
    if (v.kind === 'natk') bases.push(depth);
  }
  return { far, bases };
}

test('static-data bases: one base before the call-free loop, no constant address left in it', () => {
  assert.equal(new Set(reference.map(o => ('value' in o ? o.value : NaN))).size, calls.length);
  const on = compileRv32Image(bytes, { verify: true });
  const off = compileRv32Image(bytes, { verify: true, statBase: false });
  const fn = (c: typeof on) => (c.mir.fns as Fn<any>[]).find(f => f.meta.index === 0)!;
  const before = accesses(fn(off)).far.filter(d => d > 0).length;
  assert.ok(before >= 4, `without the pass: the loop's accesses at constant addresses (${before})`);
  assert.deepEqual(accesses(fn(on)), { far: [], bases: [0] });
});

test('static-data bases: the emulator gives the interpreter\'s outcomes, also when memory.grow moves memory', () => {
  const rt = new EmuRuntime();
  const image = compileRv32Image(bytes).image;
  const inst = rt.instantiate(image, () => undefined);
  // a second instance's memory reserved right after the first's: the first, grown past its reservation, has to move
  rt.instantiate(image, () => undefined);
  calls.forEach(([f, x], i) => {
    const e = inst.exports.get(f);
    assert.ok(e && e.kind === 'func');
    const o = reference[i]!;
    assert.ok('value' in o);
    assert.equal(Number(rt.call(e.value as number, [BigInt(x >>> 0)])[0]) | 0, (o.value as number) | 0, `${f}(${x})`);
  });
});

test('static-data bases: same outcomes natively, both builds', () => scriptAgrees('statbase', bytes, calls, reference));
