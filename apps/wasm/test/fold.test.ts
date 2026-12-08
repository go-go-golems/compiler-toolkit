// Folding in x86-64 selection, at its edges.
// - Addresses (x64/select.ts, memOperand): `i32.add x, k` and `i32.shl y, 1..3` fold into [r15 + y*s + k + offset]
//   only where the range analysis proves that they do not wrap modulo 2^32: a negative constant that wraps for small
//   x, a shift that wraps, an offset that does not fit a displacement, an induction variable whose sum with a
//   constant wraps, merged checks with a scaled index.
// - Loads into arithmetic (x64/fold.ts): not past a store (the value read changes) nor past a division (the trap
//   changes); only the right operand of a subtraction or division; f64 add, sub, mul, div with either operand order.
// - Stored constants as immediates (x64/select.ts): cut to the store's width (8, 16, 32 bits), sign-extended for a
//   64-bit store; an i64 constant that does not fit 32 bits is not an immediate.
// Memory holds distinct words (`init`, `finit`), so an access to the wrong address or at the wrong time gives a wrong
// value, and the outcomes are compared with the reference interpreter's, natively in both builds (differential.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/runtime.ts';
import { compileWasm } from '../src/compile.ts';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

const add = (k: number) => [...I.i32(k), ...I['i32.add']];
const and = (k: number) => [...I.i32(k), ...I['i32.and']];
const shl = (k: number) => [...I.i32(k), ...I['i32.shl']];
const loop = (...body: number[][]): number[] => [...I.loop(), ...body.flat(), ...I.end];
/** s += load(address); i += step; continue while i != stop (locals: 1 = i, 2 = s) */
const sumLoop = (init: number, step: number, stop: number, address: number[]) => [
  ...I.i32(init),
  ...I.set(1),
  ...loop(
    [...address, ...I.load(), ...I.get(2), ...I['i32.add'], ...I.set(2)],
    [...I.get(1), ...add(step), ...I.tee(1), ...I.i32(stop), ...I['i32.ne'], ...I.br_if(0)],
  ),
  ...I.get(2),
];
const x = I.get(0),
  i = I.get(1);
const slot = [...x, ...and(1023), ...shl(2)];
/** an f64 at 4096 + 8 * (x & 511) */
const fslot = (k: number) => [...x, ...add(k), ...and(511), ...shl(3), ...I.f64load(4096)];
/** an f64's bits, folded to an i32 */
const bits = [...I['i64.reinterpret_f64'], ...I.i64(32n), ...I['i64.shr_u'], ...I['i32.wrap_i64']];
const lowbits = [...I['i64.reinterpret_f64'], ...I['i32.wrap_i64']];

const funcs: [name: string, locals: number, body: number[]][] = [
  // mem[a] = a * 0x9e3779b1 for every word
  ['init', 1, [...I.i32(0), ...I.set(1), ...loop([...i, ...i, ...I.i32(-1640531535), ...I['i32.mul'], ...I.store(), ...i, ...add(4), ...I.tee(1), ...I.i32(65536), ...I['i32.ne'], ...I.br_if(0)]), ...I.i32(0)]],
  // (x & 0xffff) - 8: wraps for x < 8, so no fold
  ['neg', 0, [...x, ...and(0xffff), ...add(-8), ...I.load()]],
  // (x & 0xfff0) + 8: folds
  ['pos', 0, [...x, ...and(0xfff0), ...add(8), ...I.load()]],
  // ((x & 1023) << 2) + 64: folds to [r15 + y*4 + 64]
  ['scaled', 0, [...x, ...and(1023), ...shl(2), ...add(64), ...I.load()]],
  // ((x & 0x3fffffff) << 3) + 16: the shift wraps (x = 2^29 reads address 16), so no fold of the shift
  ['shwrap', 0, [...x, ...and(0x3fffffff), ...shl(3), ...add(16), ...I.load()]],
  // ((x & 0xffff) + 16) with offset 0x7ffffff0: the sum of the two does not fit a displacement
  ['bigoff', 0, [...x, ...and(0xffff), ...add(16), ...I.load(0x7ffffff0)]],
  // two loads of one scaled base: a merged check (checked build) with a scaled index; x = 2 is out of bounds
  ['pair', 0, [...x, ...and(1023), ...shl(2), ...add(4), ...I.load(), ...x, ...and(1023), ...shl(2), ...add(65528), ...I.load(), ...I['i32.add']]],
  // store and load back through a folded address
  ['st', 0, [...x, ...and(1023), ...shl(2), ...add(4), ...x, ...I.store(), ...x, ...and(1023), ...shl(2), ...add(4), ...I.load()]],
  // i from 16 to 252: i - 16 folds as [r15 + i - 16]
  ['ivneg', 2, sumLoop(16, 4, 256, [...i, ...add(-16)])],
  // i from 0 to 63: (i << 3) + 8 folds as [r15 + i*8 + 8]
  ['ivscaled', 2, sumLoop(0, 1, 64, [...i, ...shl(3), ...add(8)])],
  // i from 2^32 - 256 to 2^32 - 16: i + 512 wraps to 256..496, so no fold with i zero-extended; i is kept
  // sign-extended instead (CTK-013, x64/forms.ts), -256 … -16, and the fold is exact
  ['ivwrap', 2, sumLoop(-256, 16, 0, [...i, ...add(512)])],
  // f64 at 4096 + 8 * i, i < 512: i / 4 - 3
  ['finit', 1, [...I.i32(0), ...I.set(1), ...loop([...i, ...shl(3), ...i, ...I['f64.convert_i32_s'], ...I.f64bits(0.25), ...I['f64.mul'], ...I.f64bits(-3), ...I['f64.add'], ...I.f64store(4096), ...i, ...add(1), ...I.tee(1), ...I.i32(512), ...I['i32.ne'], ...I.br_if(0)]), ...I.i32(0)]],
  // a = load(slot); store(slot, 5); a ^ x and a + x: the load must not move past the store
  ['ldst', 1, [...slot, ...I.load(), ...I.set(1), ...slot, ...I.i32(5), ...I.store(), ...I.get(1), ...x, ...I['i32.xor']]],
  ['ldsta', 1, [...slot, ...I.load(), ...I.set(1), ...slot, ...I.i32(5), ...I.store(), ...I.get(1), ...x, ...I['i32.add']]],
  // load(slot) + x: folds into add r, [m]
  ['ldadd', 0, [...slot, ...I.load(), ...x, ...I['i32.add']]],
  // x - load(slot) folds (sub r, [m]); load(slot) - x must not swap the operands
  ['subr', 0, [...x, ...slot, ...I.load(), ...I['i32.sub']]],
  ['subl', 0, [...slot, ...I.load(), ...x, ...I['i32.sub']]],
  // a = load(x - 1); q = 100 / x; a + q: for x = 0 the load traps (out of bounds) before the division would
  ['lddiv', 2, [...x, ...add(-1), ...I.load(), ...I.set(1), ...I.i32(100), ...x, ...I['i32.div_s'], ...I.set(2), ...I.get(1), ...I.get(2), ...I['i32.xor']]],
  // (m1 * f + m2) - m3 / f - (m4 - f), f = x: every f64 op with a load on either side
  ['fops', 0, [...fslot(0), ...x, ...I['f64.convert_i32_s'], ...I['f64.mul'], ...fslot(1), ...I['f64.add'], ...fslot(2), ...x, ...I['f64.convert_i32_s'], ...I['f64.div'], ...I['f64.sub'], ...fslot(3), ...x, ...I['f64.convert_i32_s'], ...I['f64.sub'], ...I['f64.sub'], ...bits]],
  // constants stored at slot, read back as the word there
  ['sti8', 0, [...slot, ...I.i32(0x1ff), ...I.store8(), ...slot, ...I.load()]],
  ['sti16', 0, [...slot, ...I.i32(-2), ...I.store16(), ...slot, ...I.load()]],
  ['sti32', 0, [...slot, ...I.i32(-2147483647), ...I.store(), ...slot, ...I.load()]],
  ['sti64', 0, [...slot, ...I.i64(-3n), ...I.i64store(), ...slot, ...I.load(4)]],
  ['sti6432', 0, [...slot, ...I.i64(0x123456789n), ...I.i64store32(), ...slot, ...I.load(), ...slot, ...I.i64(-5n), ...I.i64store32(4), ...slot, ...I.load(4), ...I['i32.xor']]],
  ['fopsl', 0, [...x, ...I['f64.convert_i32_s'], ...fslot(5), ...I['f64.div'], ...x, ...I['f64.convert_i32_s'], ...fslot(6), ...I['f64.sub'], ...I['f64.add'], ...lowbits]],
];
const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: funcs.map(([name, locals, body]) => ({ type: 0, locals: Array(locals).fill('i32'), export: name, body: [body] })),
  memory: 1,
});

const calls: Calls = [
  ['init', 0],
  ['neg', 100], ['neg', 4], ['neg', 8], ['neg', 7], ['neg', 0xffff],
  ['pos', 0], ['pos', 0xfff8], ['pos', 0xffff], ['pos', 0x12345],
  ['scaled', 0], ['scaled', 1023], ['scaled', 5000], ['scaled', -1],
  ['shwrap', 0], ['shwrap', 0x20000000], ['shwrap', 0x20000001], ['shwrap', 0x1ffd], ['shwrap', 0x1fff], ['shwrap', 0x2000],
  ['bigoff', 0], ['bigoff', 5],
  ['pair', 0], ['pair', 1], ['pair', 2], ['pair', 1023],
  ['st', 7], ['st', 1023], ['st', -1], ['scaled', 0x3fd],
  ['ivneg', 0], ['ivscaled', 0], ['ivwrap', 0],
  ['finit', 0], ['ldst', 9], ['scaled', 0x3fd], ['ldst', 9], ['ldsta', 21], ['ldsta', 21], ['ldadd', 33], ['subr', 77], ['subl', 77], ['subr', 3], ['subl', -1],
  ['lddiv', 5], ['lddiv', 0], ['lddiv', 65536], ['lddiv', 65533],
  ['fops', 3], ['fops', 7], ['fops', -5], ['fops', 600], ['fopsl', 3], ['fopsl', 12], ['fopsl', -2],
  ['sti8', 5], ['sti16', 6], ['sti32', 7], ['sti64', 8], ['sti6432', 9], ['sti64', 1023], ['sti8', 1023],
];

const reference = outcomes(compile(bytes), calls);

test('address folding: the cases trap where expected and read distinct words', () => {
  assert.ok(reference.filter(o => 'trap' in o).length >= 5);
  const values = reference.flatMap(o => ('value' in o ? [o.value] : []));
  assert.ok(new Set(values).size > 15);
});

test('folding happens where it may', () => {
  // the scalar loops' addresses: the vectorizer (which takes ivneg's and ivscaled's sums since CTK-015 phase 4c) is off
  const asm = compileWasm(bytes, { checked: false, verify: true, vectorize: false }).asm;
  assert.match(asm, /PTR \[r15 \+ \w+\*4 \+ 64\]/, 'scaled: [r15 + y*4 + 64]');
  assert.match(asm, /PTR \[r15 \+ \w+\*8 \+ 8\]/, 'ivscaled: [r15 + i*8 + 8]');
  assert.match(asm, /PTR \[r15 \+ \w+ - 16\]/, 'ivneg: [r15 + i - 16]');
  assert.match(asm, /\n  mov r\w+, -256\n(.*\n){1,3}.*PTR \[r15 \+ r\w+ \+ 512\]/, 'ivwrap: i sign-extended, [r15 + i + 512]');
  assert.match(asm, /\n  sub e\w+, DWORD PTR \[r15 /, 'subr: sub r, [m]');
  assert.match(asm, /\n  add e\w+, DWORD PTR \[r15 /, 'ldadd: add r, [m]');
  for (const o of ['add', 'sub', 'mul', 'div']) assert.match(asm, new RegExp(`\\n  ${o}sd xmm\\d+, QWORD PTR \\[r15 `), `fops: ${o}sd x, [m]`);
  for (const [w, k] of [['BYTE', 255], ['WORD', 65534], ['DWORD', -2147483647], ['QWORD', -3], ['DWORD', -5]] as const)
    assert.match(asm, new RegExp(`\\n  mov ${w} PTR \\[r15 [^\\]]*\\], ${k}\\n`), `sti: mov ${w} PTR [m], ${k}`);
  assert.doesNotMatch(asm, /PTR \[r15 [^\]]*\], (4886718345|591751049)\n/, 'sti6432: no immediate beyond 32 bits');
});

test('address folding: same outcomes natively, both builds', () => scriptAgrees('fold', bytes, calls, reference));
