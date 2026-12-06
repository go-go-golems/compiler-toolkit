// Signed ranges (opt/ranges.ts, analyzeSignedRanges), the sign-extended register form of x86-64 (x64/forms.ts,
// x64/select.ts) and the checks they let opt/checks.ts hoist (CTK-013), at their edges:
//   - the analysis: induction variables through zero (up and down, `ne` and signed orders), the no-signed-wrap facts,
//     and what it refuses (a step that skips the bound, a bound next to 2^31);
//   - addresses: a sum that really wraps as unsigned (an unknown base plus a negative counter) must still address low
//     memory; a small base plus a negative counter folds sign-extended; a negative final address must trap, not fold;
//   - every 64-bit reader of a sign-extended value gets it zero-extended: i64.extend_i32_u, f32/f64.convert_i32_u, a
//     call argument in a register and on the stack, a return value, an edge into a block parameter that is not
//     sign-extended, br_table, call_indirect's index, a runtime call (memory.fill), the 64-bit lea of an offset >= 2^31;
//     and a 32-bit reader that writes a zero-extended result (select);
//   - loops counting up and down through zero fold their addresses, and the checked build versions them.
// Memory holds distinct words (`init`), so a wrong address gives a wrong value. Outcomes are compared with the reference
// interpreter's on the interpreter after the passes and natively in both builds (differential.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile } from '../src/runtime.ts';
import { compileWasm } from '../src/backend/compile.ts';
import { boundsChecks } from '../src/backend/legalize.ts';
import { checkOpt } from '../src/opt/index.ts';
import { analyzeSignedRanges, inductionRangeSigned } from '../src/opt/ranges.ts';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

const op = (...bytes: number[]) => bytes;
const OP = {
  'i32.eq': op(0x46),
  'i32.gt_s': op(0x4a),
  'i64.extend_i32_u': op(0xad),
  'f64.convert_i32_u': op(0xb8),
  'i64.shr_u': op(0x88),
  'f32.convert_i32_u': op(0xb3),
  'i32.reinterpret_f32': op(0xbc),
  call_indirect0: op(0x11, 0x00, 0x00),
  'memory.fill': op(0xfc, 0x0b, 0x00),
};
const add = (k: number) => [...I.i32(k), ...I['i32.add']];
const and = (k: number) => [...I.i32(k), ...I['i32.and']];
const loop = (...body: number[][]): number[] => [...I.loop(), ...body.flat(), ...I.end];
const x = I.get(0),
  i = I.get(1),
  s = I.get(2);
/** s += load(address) */
const acc = (address: number[]) => [...address, ...I.load(), ...s, ...I['i32.add'], ...I.set(2)];
/** i from `init`, i += step, continue while `test` (locals: 1 = i, 2 = s, 3 = t); returns `result` */
const counted = (init: number, step: number, test: number[], body: number[], result: number[] = s) => [
  ...I.i32(init), ...I.set(1),
  ...loop(body, [...i, ...add(step), ...I.tee(1), ...test, ...I.br_if(0)]),
  ...result,
];
const ne = (k: number) => [...I.i32(k), ...I['i32.ne']];
/** the high word of i64.extend_i32_u(v): 0 when v was zero-extended */
const highU = (v: number[]) => [...v, ...OP['i64.extend_i32_u'], ...I.i64(32n), ...OP['i64.shr_u'], ...I['i32.wrap_i64']];

/** t = (x & 0xffff) + i; s += load(t + a) + load(t + b) (t used twice, so its sum stays one register) */
const two = (a: number, b: number) => [...x, ...and(0xffff), ...i, ...I['i32.add'], ...I.set(3), ...acc([...I.get(3), ...add(a)]), ...acc([...I.get(3), ...add(b)])];

/** s += the counter's loads; then an arm per br_table target on i: entries 0 and 64 add 1, entry 8 adds 100, every other
 * value (the negative ones too) 10000 */
const sw = [
  ...I.block(), ...I.block(), ...I.block(), ...I.block(),
  ...i, ...I.br_table(Array.from({ length: 65 }, (_, k) => (k === 0 || k === 64 ? 0 : k === 8 ? 1 : 2)), 2),
  ...I.end, ...s, ...add(1), ...I.set(2), ...I.br(2),
  ...I.end, ...s, ...add(100), ...I.set(2), ...I.br(1),
  ...I.end, ...s, ...add(10000), ...I.set(2),
  ...I.end,
];
const SEVENTH = 22; // the index of `seventh`, after `funcs`
const sacc = (v: number[]) => [...v, ...s, ...I['i32.add'], ...I.set(2)];

const funcs: [name: string, locals: number, body: number[]][] = [
  // mem[a] = a * 0x9e3779b1 for every word
  ['init', 1, [...I.i32(0), ...I.set(1), ...loop([...i, ...i, ...I.i32(-1640531535), ...I['i32.mul'], ...I.store(), ...i, ...add(4), ...I.tee(1), ...I.i32(65536), ...I['i32.ne'], ...I.br_if(0)]), ...I.i32(0)]],
  // t = x + i; load(t + 512) + load(t + 1024) for i = -256, -240, …, -16: x unknown, so t may wrap as unsigned and the
  // addresses must be computed modulo 2^32 (low memory for x = -100)
  ['wrapx', 3, counted(-256, 16, ne(0), [...x, ...i, ...I['i32.add'], ...I.set(3), ...acc([...I.get(3), ...add(512)]), ...acc([...I.get(3), ...add(1024)])])],
  // t = (x & 255) + i; load(t + 512) + load(t + 1024): no signed wrap, t lies in [-256, 239], the addresses in
  // [256, 1263]: both fold sign-extended (with one use, t's lea would take the 512 itself, in 32 bits)
  ['small', 3, counted(-256, 16, ne(0), [...x, ...and(255), ...i, ...I['i32.add'], ...I.set(3), ...acc([...I.get(3), ...add(512)]), ...acc([...I.get(3), ...add(1024)])])],
  // i + 64: the first address is -192, which must trap (out of bounds at 2^32 - 192), not read below the memory
  ['negaddr', 3, counted(-256, 16, ne(0), acc([...i, ...add(64)]))],
  // ((x & 255) + i) + 128: in bounds for x >= 128, a negative address (a trap) below
  ['negaddr2', 3, counted(-256, 16, ne(0), acc([...x, ...and(255), ...i, ...I['i32.add'], ...add(128)]))],
  // the counter sign-extended for load(i + 4096), and also read by i64.extend_i32_u: the high words must be 0
  ['extu', 3, counted(-256, 16, ne(0), [...acc([...i, ...add(4096)]), ...I.get(3), ...highU(i), ...I['i32.add'], ...I.set(3)], [...s, ...I.get(3), ...I.i32(1000), ...I['i32.mul'], ...I['i32.xor']])],
  // f64.convert_i32_u of the counter: 2^32 + i, not i; summed, the low bits of the sum's bits
  ['cvtu', 3, counted(-256, 16, ne(0), [...acc([...i, ...add(4096)]), ...I.get(3), ...i, ...OP['f64.convert_i32_u'], ...I.f64bits(1 / 16), ...I['f64.mul'], ...I['i64.reinterpret_f64'], ...I['i32.wrap_i64'], ...I['i32.xor'], ...I.set(3)], [...s, ...I.get(3), ...I['i32.xor']])],
  // the counter passed to a call whose parameter goes through i64.extend_i32_u (callee: function 10, `high`)
  ['callarg', 3, counted(-256, 16, ne(0), [...acc([...i, ...add(4096)]), ...I.get(3), ...i, ...I.call(10), ...I['i32.add'], ...I.set(3)], [...s, ...I.get(3), ...I['i32.xor']])],
  // the counter leaves the loop through a block parameter (br_if with a value) and meets i64.extend_i32_u there
  ['exitedge', 3, [
    ...I.i32(-256), ...I.set(1),
    ...I.block('i32'),
    ...loop([...acc([...i, ...add(4096)]), ...i, ...i, ...x, ...OP['i32.eq'], ...I.br_if(1), ...I.drop], [...i, ...add(16), ...I.tee(1), ...ne(0), ...I.br_if(0)]),
    ...I.i32(7),
    ...I.end,
    ...I.set(3), ...highU(I.get(3)), ...I.i32(100000), ...I['i32.mul'], ...I.get(3), ...I['i32.add'], ...s, ...I['i32.xor'],
  ]],
  // up through zero: i = -64, -56, …, 64 (continue while i < 72, signed); two loads at t = (x & 0xffff) + i (traps in
  // the last iterations for x near the end of the memory)
  ['up', 3, counted(-64, 8, [...I.i32(72), ...I['i32.lt_s']], two(1024, 2048))],
  // high(a): the high word of i64.extend_i32_u(a), plus a
  ['high', 0, [...highU(x), ...x, ...I['i32.add']]],
  // down through zero: i = 64, 56, …, -64 (continue while i > -72, signed)
  ['down', 3, counted(64, -8, [...I.i32(-72), ...OP['i32.gt_s']], two(1024, 2048))],
  // through zero with `ne`: i = -64 … 64, stop at 72
  ['upne', 3, counted(-64, 8, ne(72), two(1024, 2048))],
  // retneg(x): returns i from the loop when i == x (a negative i32 in rax must be zero-extended for the caller)
  ['retneg', 3, counted(-256, 16, ne(0), [...acc([...i, ...add(4096)]), ...i, ...x, ...OP['i32.eq'], ...I.if(), ...i, ...I.return, ...I.end], I.i32(1))],
  // callret(x): the high word of i64.extend_i32_u(retneg(x)), plus retneg(x)
  ['callret', 0, [...highU([...x, ...I.call(13)]), ...x, ...I.call(13), ...I['i32.add']]],
  // the counter as the seventh argument of a call (a stack argument) whose callee extends it unsigned (`seventh`)
  ['manyargs', 3, counted(-256, 16, ne(0), [...acc([...i, ...add(4096)]), ...I.get(3), ...[1, 2, 3, 4, 5, 6].flatMap(k => I.i32(k)), ...i, ...I.call(SEVENTH), ...I['i32.add'], ...I.set(3)], [...s, ...I.get(3), ...I['i32.xor']])],
  // f32.convert_i32_u of the counter (cvtsi2ss from a 64-bit register)
  ['cvtu32', 3, counted(-256, 16, ne(0), [...acc([...i, ...add(4096)]), ...sacc([...i, ...OP['f32.convert_i32_u'], ...OP['i32.reinterpret_f32']])])],
  // br_table on the counter, through zero (a jump table indexed by a 64-bit register)
  ['switch', 3, counted(-64, 8, ne(72), [...acc([...i, ...add(4096)]), ...sw])],
  // call_indirect with the counter as the table index: -256 is beyond the table, a trap
  ['callind', 3, counted(-256, 16, ne(0), [...acc([...i, ...add(4096)]), ...sacc([...x, ...i, ...OP.call_indirect0])])],
  // memory.fill(i, 0, 0), a runtime call: i = -256 is beyond the memory, a trap
  ['fill', 3, counted(-256, 16, ne(0), [...acc([...i, ...add(4096)]), ...i, ...I.i32(0), ...I.i32(0), ...OP['memory.fill']])],
  // t = (x & 255) + i, folded sign-extended at 512 and 1024, and loaded at offset 2^31 (the 64-bit lea path): a trap
  ['bigoff', 3, counted(-256, 16, ne(0), [...x, ...and(255), ...i, ...I['i32.add'], ...I.set(3), ...acc([...I.get(3), ...add(512)]), ...acc([...I.get(3), ...add(1024)]), ...sacc([...I.get(3), ...I.load(2 ** 31)])])],
  // select(i, 5, x) (a 32-bit cmov), extended unsigned: high word 0
  ['sel', 3, counted(-256, 16, ne(0), [...acc([...i, ...add(4096)]), ...sacc(highU([...i, ...I.i32(5), ...x, ...I.select])), ...sacc([...i, ...I.i32(5), ...x, ...I.select])])],
];
assert.equal(funcs.length, SEVENTH);
/** seventh(a..g): the high word of i64.extend_i32_u(g), plus g (function 16, of type 1) */
const seventh = [...highU(I.get(6)), ...I.get(6), ...I['i32.add']];
const bytes = wasm({
  types: [[['i32'], ['i32']], [['i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32'], ['i32']]],
  funcs: [
    ...funcs.map(([name, locals, body]) => ({ type: 0, locals: Array(locals).fill('i32'), export: name, body: [body] })),
    { type: 1, body: [seventh] },
  ],
  memory: 1,
  table: [funcs.findIndex(f => f[0] === 'high')],
});
const index = (name: string) => funcs.findIndex(f => f[0] === name);

const calls: Calls = [
  ['init', 0],
  ['wrapx', 16], ['wrapx', 0], ['wrapx', 300], ['wrapx', 64000], ['wrapx', 64600], ['wrapx', -100], ['wrapx', -300],
  ['small', 0], ['small', 100], ['small', 255], ['small', 256],
  ['negaddr', 0],
  ['negaddr2', 0], ['negaddr2', 127], ['negaddr2', 128], ['negaddr2', 255],
  ['extu', 0], ['cvtu', 0], ['callarg', 0], ['high', -5],
  ['exitedge', -128], ['exitedge', 5], ['exitedge', -16],
  ['retneg', -128], ['retneg', 5], ['callret', -128], ['callret', -16], ['callret', 3], ['manyargs', 0],
  ['cvtu32', 0], ['switch', 0], ['callind', 0], ['fill', 0], ['bigoff', 0], ['sel', 1], ['sel', 0],
  ['up', 0], ['up', 1000], ['up', 63400], ['up', 63460], ['down', 7], ['down', 63400], ['down', 63460], ['upne', 3], ['upne', 63460],
];
const reference = outcomes(compile(bytes), calls);

test('signed ranges: induction variables through zero, and what is refused', () => {
  // ne: -4080 by 16 up to 0 (on the next value): the header sees -4080 … -16, 255 times
  assert.deepEqual(inductionRangeSigned({ lo: -4080, hi: -4080 }, 16, 'ne', 0, true), { r: { lo: -4080, hi: -16 }, trips: 255 });
  assert.deepEqual(inductionRangeSigned({ lo: 64, hi: 64 }, -8, 'gt_s', -72 >>> 0, true), { r: { lo: -64, hi: 64 }, trips: 17 });
  assert.deepEqual(inductionRangeSigned({ lo: -64, hi: -64 }, 8, 'lt_s', 72, true), { r: { lo: -64, hi: 64 }, trips: 17 });
  assert.deepEqual(inductionRangeSigned({ lo: -64, hi: -64 }, 8, 'le_s', 64, false), { r: { lo: -64, hi: 72 }, trips: 18 });
  assert.equal(inductionRangeSigned({ lo: -64, hi: -64 }, 24, 'ne', 0, true), null, 'the step skips the bound');
  assert.equal(inductionRangeSigned({ lo: 0, hi: 0 }, 16, 'lt_s', 0x7ffffff8, true), null, 'the last step would wrap past 2^31 - 1');
  assert.equal(inductionRangeSigned({ lo: 0, hi: 0 }, 16, 'lt_u', 64, true), null, 'unsigned orders are the unsigned analysis');
  // in a function: the counter of `small`, the sum and its no-signed-wrap fact; `wrapx`'s sum is unknown
  const c = compile(bytes);
  for (const [name, sum] of [['small', { lo: -256, hi: 239 }], ['wrapx', null]] as const) {
    const fn = c.ir.fn(`f${index(name)}`) as any;
    const S = analyzeSignedRanges(fn);
    const inc = (fn.values() as any[]).find(v => v.kind === 'i32.add' && v.args.some((a: any) => a.kind === 'i32.const' && a.attrs.value === 16));
    const p = inc.args.find((a: any) => a.kind === 'arg');
    assert.deepEqual(S.of(p), { lo: -256, hi: -16 }, `${name}: the counter`);
    const adds = (fn.values() as any[]).filter(v => v.kind === 'i32.add' && v.args.includes(p) && !v.args.some((a: any) => a.kind === 'i32.const'));
    assert.equal(adds.length, 1);
    assert.deepEqual(S.of(adds[0]), sum, `${name}: x + i`);
    assert.equal(S.nsw(adds[0]), sum !== null);
  }
});

test('signed ranges: the outcomes trap where expected and read distinct words', () => {
  assert.ok(reference.filter(o => 'trap' in o).length >= 8, 'negaddr, negaddr2 below 128, wrapx 64600 and -300, up/down/upne 63460 trap');
  assert.ok(new Set(reference.flatMap(o => ('value' in o ? [o.value] : []))).size > 15);
  for (const n of ['extu', 'callarg', 'exitedge', 'callret', 'manyargs', 'cvtu32', 'switch', 'sel']) assert.ok(calls.some(([f], k) => f === n && 'value' in reference[k]), `${n} returns`);
  for (const n of ['callind', 'fill', 'bigoff']) assert.ok(calls.some(([f], k) => f === n && 'trap' in reference[k]), `${n} traps`);
});

/** the assembler text of one function of the module */
function fnAsm(asm: string, name: string): string {
  const k = index(name);
  const start = asm.indexOf(`\n__ctkw_f${k}:`);
  const end = asm.indexOf(`\n__ctkw_f${k + 1}:`);
  assert.ok(start >= 0, `no function ${name}`);
  return asm.slice(start, end < 0 ? undefined : end);
}

test('sign-extended form: addresses fold where the signed range allows, 64-bit readers get zero-extended values', () => {
  const asm = compileWasm(bytes, { verify: true }).asm;
  // small: the counter starts as a 64-bit -256, the sum is a 64-bit lea, the load folds 512
  const small = fnAsm(asm, 'small');
  assert.match(small, /\n  mov r\w+, -256\n/, 'small: a 64-bit counter');
  assert.match(small, /\n  lea r\w+, \[r\w+ \+ r\w+\]\n/, 'small: a 64-bit sum');
  assert.match(small, /PTR \[r15 \+ r\w+ \+ 512\]/, 'small: [r15 + t + 512]');
  assert.match(small, /PTR \[r15 \+ r\w+ \+ 1024\]/, 'small: [r15 + t + 1024]');
  // wrapx: x is unknown, nothing is sign-extended, the sum stays a 32-bit lea and 512 is not folded
  const wrapx = fnAsm(asm, 'wrapx');
  assert.doesNotMatch(wrapx, /\n  lea r\w+, \[r\w+ \+ r\w+\]\n/, 'wrapx: no 64-bit sum');
  assert.doesNotMatch(wrapx, /PTR \[r15 \+ r\w+ \+ (512|1024)\]/, 'wrapx: 512 and 1024 not folded');
  // negaddr: i + 64 can be negative, so the counter is not sign-extended: an address folds only where the unsigned
  // range makes it exact (i + 64 >= 2^32 - 192 in the unrolled loop's first copies, which the guard region traps)
  assert.doesNotMatch(fnAsm(asm, 'negaddr'), /\n  mov r\w+, -256\n/, 'negaddr: no sign-extended counter');
  // extu, cvtu, callarg, exitedge: the counter folds sign-extended, and its 64-bit reader gets `mov r32, r32`
  for (const n of ['extu', 'cvtu', 'callarg', 'exitedge', 'retneg', 'manyargs', 'cvtu32', 'switch', 'callind', 'fill']) {
    const f = fnAsm(asm, n);
    assert.match(f, /PTR \[r15 \+ r\w+ \+ 4096\]/, `${n}: [r15 + i + 4096]`);
    assert.match(f, /\n  mov (e\w+|r\d+d), (e\w+|r\d+d)\n/, `${n}: a zero-extension`);
  }
  // up, down, upne: through zero, the address folds
  for (const n of ['up', 'down', 'upne']) assert.match(fnAsm(asm, n), /PTR \[r15 \+ r\w+ \+ 2048\]/, `${n}: [r15 + t + 2048]`);
});

test('signed ranges: the checked build versions loops through zero', () => {
  const c = compile(bytes);
  c.ir.apply(boundsChecks);
  c.ir.apply(checkOpt);
  c.ir.apply(tk.std.verifySSA);
  // (wrapx is versioned by the unsigned analysis already: base x plus a part that all wraps, [256, 496])
  for (const n of ['up', 'down', 'upne', 'small'])
    assert.ok((c.ir.fn(`f${index(n)}`).values() as any[]).some(v => v.kind === 'mem.inbounds'), `${n}: versioned`);
});

test('signed ranges: same outcomes on the interpreter after the passes and natively, both builds', () =>
  scriptAgrees('signed', bytes, calls, reference, ['unroll', 'bounds', 'checks']));
