// RV32's i64.mul of two extended words (ctk-backend's rv32/legal/i64.ts): Doom's FixedMul, `(int64_t)a * b >> 16`,
// multiplies two sign-extended 32-bit words, whose 64-bit product's high word is one `mulh`; two zero-extended words
// give one `mulhu`. The general sequence is three multiplies, mulhu and two adds. The outcomes are the reference
// interpreter's on the RV32 emulator, with words that make every sign combination and the extremes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/runtime.ts';
import { compileRv32Image } from '../src/rv32/compile.ts';
import { EmuRuntime } from '@go-go-golems/ctk-backend/rv32';
import { I, wasm } from './asm.ts';
import { outcomes } from './differential.ts';
import type { Calls } from './differential.ts';

const get = I.get;
const I64_MUL = [0x7e],
  EXT_S = [0xac],
  EXT_U = [0xad],
  I64_SHR_S = [0x87];
// a = x, b = x * 0x5bd1e995 + 0x7fff1234 (i32): fixed = wrap((sext a * sext b) >> 16), high = wrap((zext a * zext b) >> 32)
const b32 = [...get(0), ...I.i32(0x5bd1e995), ...I['i32.mul'], ...I.i32(0x7fff1234), ...I['i32.add']];
const fixed = [...get(0), ...EXT_S, ...b32, ...EXT_S, ...I64_MUL, ...I.i64(16n), ...I64_SHR_S, ...I['i32.wrap_i64']];
const high = [...get(0), ...EXT_U, ...b32, ...EXT_U, ...I64_MUL, ...I.i64(32n), ...I['i64.shr_u'], ...I['i32.wrap_i64']];
const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: [
    { type: 0, export: 'fixed', body: [fixed] },
    { type: 0, export: 'high', body: [high] },
  ],
  memory: 1,
});
const xs = [0, 1, -1, 7, -7, 0x7fffffff, -0x80000000, 0x12345678, -0x12345678, 65536, -65536];
const calls: Calls = xs.flatMap(x => [['fixed', x], ['high', x]] as Calls);

test('rv32 i64.mul of extended words: one mulh or mulhu for the high word, the interpreter\'s outcomes', () => {
  const reference = outcomes(compile(bytes), calls);
  const c = compileRv32Image(bytes, { verify: true });
  const ops = (i: number) => c.funcs[i]!.code.flatMap(l => ('op' in l && l.op ? [l.op] : []));
  assert.deepEqual(ops(0).filter(o => o.startsWith('mul')).sort(), ['mul', 'mul', 'mulh'], 'fixed: a * b (x * k), lo and mulh');
  assert.deepEqual(ops(1).filter(o => o.startsWith('mul')).sort(), ['mul', 'mulhu'], 'high: a * b (x * k) and mulhu');
  const rt = new EmuRuntime();
  const inst = rt.instantiate(c.image, () => undefined);
  calls.forEach(([f, x], i) => {
    const e = inst.exports.get(f);
    assert.ok(e && e.kind === 'func');
    const o = reference[i]!;
    assert.ok('value' in o);
    assert.equal(Number(rt.call(e.value as number, [BigInt(x >>> 0)])[0]) | 0, (o.value as number) | 0, `${f}(${x})`);
  });
});
