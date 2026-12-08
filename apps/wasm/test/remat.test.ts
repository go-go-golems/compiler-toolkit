// Rematerialization in the register allocator (ctk-backend's common/regalloc.ts, CTK-015 phase 4c): a constant that
// is live across a loop and does not fit in the registers is recomputed where it is read instead of stored to a slot
// and reloaded. The functions below set 18 constants that need more than one instruction each (lui + addi on RV32,
// movabs on x86-64) before a loop and read them all in every iteration, beside 8 accumulators the loop carries: more
// values than either target has registers. With rematerialization the constants go first (half the spill weight) and
// no slot is needed; without it they are spilled like any value. The outcomes are the reference interpreter's, on the
// RV32 emulator and natively in both builds (differential.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/runtime.ts';
import { compileWasm } from '../src/compile.ts';
import { compileRv32Image } from '../src/rv32/compile.ts';
import { EmuRuntime } from '@go-go-golems/ctk-backend/rv32';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

const get = I.get,
  set = I.set;
const C = 18,
  A = 8;
// locals: 0 x, 1..C the constants, C+1..C+A the accumulators, C+A+1 the count
const K = (i: number) => 1 + i,
  ACC = (j: number) => 1 + C + j,
  N = 1 + C + A;

/** (i32) -> i32: 32-bit constants that need lui + addi on RV32 */
const body32 = [
  ...Array.from({ length: C }, (_, i) => [...I.i32(Math.imul(i + 3, 0x01234567) | 0x100800), ...set(K(i))]).flat(),
  ...Array.from({ length: A }, (_, j) => [...get(0), ...I.i32(j), ...I['i32.add'], ...set(ACC(j))]).flat(),
  ...get(0), ...I.i32(7), ...I['i32.and'], ...I.i32(2), ...I['i32.add'], ...set(N),
  ...I.loop(),
  // acc[i % A] = rotl(acc[i % A] ^ k[i], i % 31 + 1) + acc[(i + 1) % A], for every constant i
  ...Array.from({ length: C }, (_, i) => [
    ...get(ACC(i % A)), ...get(K(i)), ...I['i32.xor'], ...I.i32((i % 31) + 1), ...I['i32.rotl'], ...get(ACC((i + 1) % A)), ...I['i32.add'], ...set(ACC(i % A)),
  ]).flat(),
  ...get(N), ...I.i32(1), ...I['i32.sub'], ...I.tee(N), ...I.br_if(0), ...I.end,
  ...get(ACC(0)), ...Array.from({ length: A - 1 }, (_, j) => [...get(ACC(j + 1)), ...I.i32(j + 1), ...I['i32.rotl'], ...I['i32.xor']]).flat(),
];

const I64_ADD = [0x7c],
  I64_ROTL = [0x89],
  I64_EXTEND_U = [0xad];
/** (i32) -> i32 computed in i64: 64-bit constants that need movabs on x86-64 */
const body64 = [
  ...Array.from({ length: C }, (_, i) => [...I.i64(BigInt.asIntN(64, 0x0123456789abcdefn * BigInt(i + 3))), ...set(K(i))]).flat(),
  ...Array.from({ length: A }, (_, j) => [...get(0), ...I64_EXTEND_U, ...I.i64(BigInt(j) << 33n), ...I64_ADD, ...set(ACC(j))]).flat(),
  ...get(0), ...I.i32(7), ...I['i32.and'], ...I.i32(2), ...I['i32.add'], ...set(N),
  ...I.loop(),
  ...Array.from({ length: C }, (_, i) => [
    ...get(ACC(i % A)), ...get(K(i)), ...I['i64.xor'], ...I.i64(BigInt((i % 63) + 1)), ...I64_ROTL, ...get(ACC((i + 1) % A)), ...I64_ADD, ...set(ACC(i % A)),
  ]).flat(),
  ...get(N), ...I.i32(1), ...I['i32.sub'], ...I.tee(N), ...I.br_if(0), ...I.end,
  ...get(ACC(0)), ...Array.from({ length: A - 1 }, (_, j) => [...get(ACC(j + 1)), ...I.i64(BigInt(j + 1)), ...I64_ROTL, ...I['i64.xor']]).flat(),
  ...get(ACC(0)), ...I.i64(32n), ...I['i64.shr_u'], ...I['i64.xor'], ...I['i32.wrap_i64'],
];

const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: [
    { type: 0, locals: [...Array(C).fill('i32'), ...Array(A).fill('i32'), 'i32'], export: 'k32', body: [body32] },
    { type: 0, locals: [...Array(C).fill('i64'), ...Array(A).fill('i64'), 'i32'], export: 'k64', body: [body64] },
  ],
  memory: 1,
});
const calls: Calls = [0, 1, 6, 7, 12345, -1, 0x7fffffff].flatMap(x => [['k32', x], ['k64', x]] as Calls);
const reference = outcomes(compile(bytes), calls);

test('remat: the reference outcomes differ from call to call', () => {
  assert.equal(new Set(reference.map(o => ('value' in o ? o.value : NaN))).size, calls.length);
});

test('remat on RV32: the loop\'s constants are recomputed, not spilled, and the emulator gives the interpreter\'s outcomes', () => {
  const { stats } = compileRv32Image(bytes, { verify: true });
  const s = stats[0]!;
  assert.equal(s.alloc.slots, 0, 'no spill slot');
  assert.ok(s.alloc.rematerialized > 0, `constants rematerialized (${s.alloc.rematerialized})`);
  const rt = new EmuRuntime();
  const inst = rt.instantiate(compileRv32Image(bytes).image, () => undefined);
  calls.forEach(([f, x], i) => {
    const e = inst.exports.get(f);
    assert.ok(e && e.kind === 'func');
    const o = reference[i]!;
    assert.ok('value' in o);
    assert.equal(Number(rt.call(e.value as number, [BigInt((x as number) >>> 0)])[0]) | 0, (o.value as number) | 0, `${f}(${x})`);
  });
});

// The IR optimizations put constants where they are used, so x86-64 and AArch64 rematerialize them only where a loop
// keeps one live (Doom: about a hundred on x86-64); compiled without them (phase 2's way), every constant of the
// function stays where the Wasm code set it, before the loop.
test('remat on x86-64 and AArch64: the loop\'s 64-bit constants are recomputed, not spilled', () => {
  for (const target of ['x64', 'a64'] as const) {
    const { stats } = compileWasm(bytes, { checked: false, verify: true, opt: false, target });
    const s = stats[1]!;
    assert.equal(s.alloc.slots, 0, `${target}: no spill slot`);
    assert.ok(s.alloc.rematerialized > 0, `${target}: constants rematerialized (${s.alloc.rematerialized})`);
  }
});

test('remat: same outcomes natively, both builds', () => scriptAgrees('remat', bytes, calls, reference));
test('remat: same outcomes natively without the IR optimizations, both builds', () => scriptAgrees('remat-noopt', bytes, calls, reference, undefined, false));
