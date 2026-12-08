// The loop vectorizer (opt/vectorize.ts, CTK-013): one function per legality rule of its header, with the verdict it
// must give (vectorized, or refused for the rule's reason), and every function's outcomes compared with the reference
// interpreter's on the interpreter after the passes and natively in both builds (differential.ts). Memory holds small
// integers as f64 (and i32 and i64 words), so float results are exact and a wrong lane or a wrong order shows in the
// checksum (`sum`, the xor of 4 KiB of words). `oob` stores past the end of the memory: the scalar loop must trap at
// the same element, with the same elements stored before it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile } from '../src/runtime.ts';
import { compileWasm } from '../src/compile.ts';
import { vectorizeFn } from '@go-go-golems/ctk-mid';
import type { VectorizeDecision } from '@go-go-golems/ctk-mid';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

const op = (...bytes: number[]) => bytes;
const OP = {
  'i32.shr_u': op(0x76),
  'i64.mul': op(0x7e),
  'i64.add': op(0x7c),
};
const i64load = (offset: number) => [0x29, 0x03, ...uleb(offset)];
const load8u = (offset: number) => [0x2d, 0x00, ...uleb(offset)];
const load16s = (offset: number) => [0x2e, 0x01, ...uleb(offset)];
const load8s = (offset: number) => [0x2c, 0x00, ...uleb(offset)];
function uleb(n: number): number[] {
  const out: number[] = [];
  do {
    let b = n & 0x7f;
    n = Math.floor(n / 128);
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return out;
}

const x = I.get(0),
  i = I.get(1);
/** do { body; i += step } while (i != end), i from init (local 1, in bytes) */
const loop = (end: number, body: number[], step = 8, init = 0) => [
  ...I.i32(init), ...I.set(1),
  ...I.loop(), ...body, ...i, ...I.i32(step), ...I['i32.add'], ...I.tee(1), ...I.i32(end), ...I['i32.ne'], ...I.br_if(0), ...I.end,
];
/** do { body; i += step } while (i REL bound), i from init (local 1): a count known only at run time */
const loopRt = (bound: number[], body: number[], step: number, rel: number[] = I['i32.lt_u'], init = 0) => [
  ...I.i32(init), ...I.set(1),
  ...I.loop(), ...body, ...i, ...I.i32(step), ...I['i32.add'], ...I.tee(1), ...bound, ...rel, ...I.br_if(0), ...I.end,
];
const f64 = (k: number) => I.f64bits(k);
/** an f64 local as an i32 result (its bits folded) */
const f64bits32 = (l: number) => [...I.get(l), ...I['i64.reinterpret_f64'], ...I.get(l), ...I['i64.reinterpret_f64'], ...I.i64(32n), ...I['i64.shr_u'], ...I['i64.xor'], ...I['i32.wrap_i64']];
const ld = (off: number, addr = i) => [...addr, ...I.f64load(off)];
const st = (off: number, value: number[], addr = i) => [...addr, ...value, ...I.f64store(off)];
const xi = [...x, ...i, ...I['i32.add']];
const i8 = [...i, ...I.i32(3), ...I['i32.shl']];
const ret0 = I.i32(0);
const MEM = 131072; // two pages

const funcs: [name: string, locals: string[], body: number[]][] = [
  // f64 small integers everywhere: mem[b] = ((b >> 3) * 37 & 1023) - 300 (not vectorized: a conversion of the counter)
  ['initf', ['i32'], [...loop(MEM, st(0, [...i, ...I.i32(3), ...OP['i32.shr_u'], ...I.i32(37), ...I['i32.mul'], ...I.i32(1023), ...I['i32.and'], ...I['f64.convert_i32_s'], ...f64(300), ...I['f64.sub']])), ...ret0]],
  // the xor of the 32-bit words of [x, x + 4096): a reduction, scalar (rule 7: its result is used after the loop)
  ['sum', ['i32', 'i32'], [...loop(4096, [...I.get(2), ...xi, ...I.load(), ...I['i32.xor'], ...I.set(2)], 4), ...I.get(2)]],
  // rule 1, 2: Y[i] = 3 X[i] + Y[i], constant bases far apart: vectorized, no overlap test (ranges)
  ['axpy', ['i32'], [...loop(512, st(16384, [...f64(3), ...ld(1024), ...I['f64.mul'], ...ld(16384), ...I['f64.add']])), ...ret0]],
  // rule 2: Y at x: an overlap test before the loop (x = 1032 overlaps X: Y[i] is X[i + 1], a true dependence)
  ['axpyp', ['i32'], [...loop(512, st(0, [...f64(3), ...ld(1024), ...I['f64.mul'], ...ld(0, xi), ...I['f64.add']], xi)), ...ret0]],
  // rule 2: A[i + 1] = A[i] / 2 + 1: the store feeds the next iteration's load, within a vector: refused
  ['fwd', ['i32'], [...loop(512, st(2056, [...ld(2048), ...f64(0.5), ...I['f64.mul'], ...f64(1), ...I['f64.add']])), ...ret0]],
  // rule 2: A[i] = A[i + 1] / 2 + 1: the load reads what a later iteration stores; loads come first: vectorized
  ['back', ['i32'], [...loop(512, st(2048, [...ld(2056), ...f64(0.5), ...I['f64.mul'], ...f64(1), ...I['f64.add']])), ...ret0]],
  // rule 2: A[i + 2] = A[i] / 2: the dependence is two iterations away, a whole vector: vectorized
  ['far', ['i32'], [...loop(512, st(2064, [...ld(2048), ...f64(0.5), ...I['f64.mul']])), ...ret0]],
  // rule 1: every other element (step 16, one store): refused
  ['stride', ['i32'], [...loop(1024, st(4096, [...ld(1024), ...f64(2), ...I['f64.mul']]), 16), ...ret0]],
  // rule 1: Y[i] = X[X[i] & 1020] (i32): an address from a loaded value: refused
  ['indirect', ['i32'], [...loop(256, [...i, ...i, ...I.load(1024), ...I.i32(1020), ...I['i32.and'], ...I.load(1024), ...I.store(8192)], 4), ...ret0]],
  // rule 4: B[i] = s; s += A[i] (a float prefix sum): a cycle through a carried value, refused
  ['prefix', ['i32', 'f64'], [...loop(512, [...st(8192, I.get(2)), ...I.get(2), ...ld(1024), ...I['f64.add'], ...I.set(2)]), ...ret0]],
  // rule 5: division: refused
  ['div', ['i32'], [...loop(512, st(8192, [...ld(1024), ...f64(3), ...I['f64.div']])), ...ret0]],
  // rule 5: i64 multiply: refused
  ['i64mul', ['i32'], [...loop(512, [...i, ...i, ...i64load(1024), ...I.i64(3n), ...OP['i64.mul'], ...I.i64store(8192)]), ...ret0]],
  // rule 6: 13 iterations: 6 vector iterations and 1 scalar
  ['rem13', ['i32'], [...loop(104, st(8192, [...ld(1024), ...f64(1.5), ...I['f64.add']])), ...ret0]],
  // rule 6, i32 lanes: Y[i] = X[i] + x, 19 iterations: 4 vector iterations of 4 and 3 scalar
  ['i32add', ['i32'], [...loop(76, [...i, ...i, ...I.load(1024), ...x, ...I['i32.add'], ...I.store(8192)], 4), ...ret0]],
  // cost: 6 iterations: refused
  ['few', ['i32'], [...loop(48, st(8192, [...ld(1024), ...f64(1.5), ...I['f64.add']])), ...ret0]],
  // a first-order recurrence (jacobi2d's): p = A[0]; B[i] = p + A[i + 1]; p = A[i + 1]; 15 iterations (one remains)
  ['recur', ['i32', 'f64', 'f64'], [
    ...I.i32(0), ...I.f64load(2048), ...I.set(2),
    ...loop(120, [...ld(2056), ...I.set(3), ...st(8192, [...I.get(2), ...I.get(3), ...I['f64.add']]), ...I.get(3), ...I.set(2)]),
    ...ret0,
  ]],
  // two recurrences on one value (PR #10 review): x = A[i]; B[i] = p + q + x; p = x; q = x, from p = 1, q = 2. One pack
  // for both would start both at one parameter's value: refused
  ['recur2', ['i32', 'f64', 'f64', 'f64'], [
    ...f64(1), ...I.set(2), ...f64(2), ...I.set(3),
    ...loop(120, [...ld(2048), ...I.set(4), ...st(8192, [...I.get(2), ...I.get(3), ...I['f64.add'], ...I.get(4), ...I['f64.add']]), ...I.get(4), ...I.set(2), ...I.get(4), ...I.set(3)]),
    ...ret0,
  ]],
  // the same from p = q = 1: one value in every iteration, so one recurrence: vectorized
  ['recur2s', ['i32', 'f64', 'f64', 'f64'], [
    ...f64(1), ...I.tee(2), ...I.set(3),
    ...loop(120, [...ld(2048), ...I.set(4), ...st(8192, [...I.get(2), ...I.get(3), ...I['f64.add'], ...I.get(4), ...I['f64.add']]), ...I.get(4), ...I.set(2), ...I.get(4), ...I.set(3)]),
    ...ret0,
  ]],
  // clang's unrolled loop (matmul's): C[i] += k B[i]; C[i + 1] += k B[i + 1], step 16: one vector per iteration
  ['unrolled2', ['i32', 'f64'], [
    ...x, ...I['f64.convert_i32_s'], ...I.set(2),
    ...loop(1024, [
      ...st(16384, [...I.get(2), ...ld(4096), ...I['f64.mul'], ...ld(16384), ...I['f64.add']]),
      ...st(16392, [...I.get(2), ...ld(4104), ...I['f64.mul'], ...ld(16392), ...I['f64.add']]),
    ], 16),
    ...ret0,
  ]],
  // rule 7: the last loaded value is used after the loop: refused
  ['liveout', ['i32', 'f64'], [...loop(512, [...ld(1024), ...I.set(2), ...st(8192, [...I.get(2), ...f64(2), ...I['f64.mul']])]), ...I.get(2), ...I['i64.reinterpret_f64'], ...I['i32.wrap_i64']]],
  // in place: A[i] = 2 A[i] + 1: vectorized
  ['inplace', ['i32'], [...loop(512, st(2048, [...f64(2), ...ld(2048), ...I['f64.mul'], ...f64(1), ...I['f64.add']])), ...ret0]],
  // rule 3: Y at x, 64 elements: from x = MEM - 256 the last 32 are past the end; the scalar loop traps at the 33rd
  ['oob', ['i32'], [...loop(512, st(0, [...ld(1024), ...f64(1), ...I['f64.add']], xi)), ...ret0]],
  // rule 1: f64 and i32 accesses in one loop: refused
  ['mixed', ['i32'], [...loop(512, [...st(8192, ld(1024)), ...i, ...i, ...I.load(4096), ...I.store(12288)]), ...ret0]],
  // i32 lanes shifted by an invariant count: vectorized
  ['shl', ['i32', 'i32'], [...x, ...I.i32(7), ...I['i32.and'], ...I.set(2), ...loop(256, [...i, ...i, ...I.load(1024), ...I.get(2), ...I['i32.shl'], ...I.store(8192)], 4), ...ret0]],
  // ctk-c's addressing, the counter in elements: Y[i] = 2 X[i] at (i << 3) + 1024 and + 8192, i = 0 … 63: vectorized
  ['scaled', ['i32'], [...loop(64, st(8192, [...f64(2), ...ld(1024, i8), ...I['f64.mul']], i8), 1), ...ret0]],
  // an outer loop's value as data: for r in 0..3 { k = r + 1.5; Y[r][i] = k X[i] } (k is a parameter of the outer loop's
  // header in the IR): vectorized, k splat
  ['outerk', ['i32', 'i32', 'f64'], [
    ...I.i32(0), ...I.set(2), ...f64(1.5), ...I.set(3),
    ...I.loop(),
    ...loop(256, st(8192, [...I.get(3), ...ld(1024), ...I['f64.mul']], [...I.get(2), ...I.i32(256), ...I['i32.mul'], ...i, ...I['i32.add']])),
    ...I.get(3), ...f64(1), ...I['f64.add'], ...I.set(3),
    ...I.get(2), ...I.i32(1), ...I['i32.add'], ...I.tee(2), ...I.i32(4), ...I['i32.ne'], ...I.br_if(0), ...I.end,
    ...ret0,
  ]],
  // two strides in one loop (i << 3 and i << 4): refused
  ['strides', ['i32'], [...loop(64, st(8192, [...f64(2), ...ld(1024, [...i, ...I.i32(4), ...I['i32.shl']]), ...I['f64.mul']], i8), 1), ...ret0]],
  // phase 4c. Reductions: s += bytes[i] for i < x (sieve's count; a run-time count, 8-bit loads into i32 lanes)
  ['bytes', ['i32', 'i32'], [...loopRt(x, [...I.get(2), ...i, ...load8u(1024), ...I['i32.add'], ...I.set(2)], 1), ...I.get(2)]],
  // the same with signed bytes, in bytes of initf's data that are negative too (a sum of 16 bytes per vector iteration)
  ['sbytes', ['i32', 'i32'], [...loopRt(x, [...I.get(2), ...i, ...load8s(1024), ...I['i32.add'], ...I.set(2)], 1), ...I.get(2)]],
  // s ^= halves[i] (16-bit, signed), i stepping by 2 bytes while i != x: a run-time count of the `ne` kind
  ['bytes16s', ['i32', 'i32'], [...loopRt(x, [...I.get(2), ...i, ...load16s(2048), ...I['i32.xor'], ...I.set(2)], 2, I['i32.ne']), ...I.get(2)]],
  // s++ while i != x, i stepping by 2^26 (PR #27 review): the least vector advance before the loop, 4·4·IL·2^26, must fit
  // in 32 bits (at IL 4 it is 2^32, whose i32 constant wraps to 0 and let x = 2^26 into the vector loop): IL 2
  ['bigstep', ['i32', 'i32'], [...loopRt(x, [...I.get(2), ...I.i32(1), ...I['i32.add'], ...I.set(2)], 1 << 26, I['i32.ne']), ...I.get(2)]],
  // the same stepping by 2^28: 4·4·1·2^28 is 2^32 already, so no count could reach the vector loop: refused
  ['hugestep', ['i32', 'i32'], [...loopRt(x, [...I.get(2), ...I.i32(1), ...I['i32.add'], ...I.set(2)], 1 << 28, I['i32.ne']), ...I.get(2)]],
  // Y[i] = X[i] + 1.5 for i < x (signed), ctk-c's element counter: a run-time count, bounds tested at run time
  ['rtaxpy', ['i32'], [...loopRt(x, st(8192, [...ld(1024, i8), ...f64(1.5), ...I['f64.add']], i8), 1, I['i32.lt_s']), ...ret0]],
  // B32[i] = 3 A8[i]: streams with different m (i and i << 2), 256 iterations
  ['widen', ['i32'], [...loop(256, [...i, ...I.i32(2), ...I['i32.shl'], ...i, ...load8u(1024), ...I.i32(3), ...I['i32.mul'], ...I.store(8192)], 1), ...ret0]],
  // a recurrence's parameter used after the loop: p = A[0]; B[i] = p + A[i + 1]; p = A[i + 1]; then p's bits
  ['rlive', ['i32', 'f64', 'f64'], [
    ...I.i32(0), ...I.f64load(2048), ...I.set(2),
    ...loop(960, [...ld(2056), ...I.set(3), ...st(8192, [...I.get(2), ...I.get(3), ...I['f64.add']]), ...I.get(3), ...I.set(2)]),
    ...f64bits32(2),
  ]],
  // rule 4: a float sum: refused
  ['fsum', ['i32', 'f64'], [...loop(1024, [...I.get(2), ...ld(1024), ...I['f64.add'], ...I.set(2)]), ...f64bits32(2)]],
  // a scan: s += A[i]; B[i] = s (i32): refused, the running value is stored
  ['scan32', ['i32', 'i32'], [...loop(1024, [...I.get(2), ...i, ...I.load(1024), ...I['i32.add'], ...I.tee(2), ...i, ...I.get(2), ...I.store(8192), ...I.drop], 4), ...I.get(2)]],
  // an i64 reduction: s ^= W[i], 512 words
  ['x64', ['i32', 'i64'], [...loop(4096, [...I.get(2), ...i, ...i64load(4096), ...I['i64.xor'], ...I.set(2)]), ...I.get(2), ...I.get(2), ...I.i64(32n), ...I['i64.shr_u'], ...I['i64.xor'], ...I['i32.wrap_i64']]],
  // a store and a reduction in one loop: B[i] = 2 A[i]; s += A[i] (i32, 1000 iterations)
  ['mapsum', ['i32', 'i32'], [...loop(4000, [...i, ...i, ...I.load(1024), ...I.i32(2), ...I['i32.mul'], ...I.store(8192), ...I.get(2), ...i, ...I.load(1024), ...I['i32.add'], ...I.set(2)], 4), ...I.get(2)]],
  // a reduction without accesses: s += x, 100 times (no test before the loop)
  ['csum', ['i32', 'i32'], [...loop(100, [...I.get(2), ...x, ...I['i32.add'], ...I.set(2)], 1), ...I.get(2)]],
  // an interleaved recurrence (jacobi2d's shape, 63 iterations): the carried pack passes from copy to copy
  ['recurlong', ['i32', 'f64', 'f64'], [
    ...I.i32(0), ...I.f64load(2048), ...I.set(2),
    ...loop(504, [...ld(2056), ...I.set(3), ...st(8192, [...I.get(2), ...I.get(3), ...I['f64.add']]), ...I.get(3), ...I.set(2)]),
    ...ret0,
  ]],
];

const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: funcs.map(([name, locals, body]) => ({ type: 0, locals: locals as any, export: name, body: [body] })),
  memory: 2,
});
const index = (name: string) => funcs.findIndex(f => f[0] === name);

const S = (n: number) => ['sum', n] as [string, number];
const calls: Calls = [
  ['initf', 0], S(1024), S(16384),
  ['axpy', 0], S(16384),
  ['initf', 0], ['axpyp', 16384], S(16384), ['axpyp', 1032], S(1024), ['axpyp', 1024], S(1024), ['axpyp', 1016], S(1016),
  ['initf', 0], ['fwd', 0], S(2048),
  ['initf', 0], ['back', 0], S(2048),
  ['initf', 0], ['far', 0], S(2048),
  ['initf', 0], ['stride', 0], S(4096),
  ['initf', 0], ['indirect', 0], S(8192),
  ['initf', 0], ['prefix', 0], S(8192),
  ['initf', 0], ['div', 0], S(8192),
  ['initf', 0], ['i64mul', 0], S(8192),
  ['initf', 0], ['rem13', 0], S(8192),
  ['initf', 0], ['i32add', 12345], S(8192),
  ['initf', 0], ['few', 0], S(8192),
  ['initf', 0], ['recur', 0], S(8192),
  ['initf', 0], ['recur2', 0], S(8192),
  ['initf', 0], ['recur2s', 0], S(8192),
  ['initf', 0], ['unrolled2', 7], S(16384),
  ['initf', 0], ['liveout', 0], S(8192),
  ['initf', 0], ['inplace', 0], S(2048),
  ['initf', 0], ['oob', 32768], S(32768), ['oob', MEM - 256], S(MEM - 4096), ['oob', MEM - 512], S(MEM - 4096),
  ['initf', 0], ['mixed', 0], S(8192),
  ['initf', 0], ['shl', 13], S(8192),
  ['initf', 0], ['scaled', 0], S(8192),
  ['initf', 0], ['strides', 0], S(8192),
  ['initf', 0], ['outerk', 0], S(8192),
  ['initf', 0], ['bytes', 0], ['bytes', 5], ['bytes', 63], ['bytes', 64], ['bytes', 65], ['bytes', 66], ['bytes', 1000], ['bytes', 4097], ['bytes', 20000],
  ['sbytes', 0], ['sbytes', 77], ['sbytes', 4099],
  ['bigstep', 1 << 26], ['bigstep', 0], ['bigstep', 1 << 30], ['bigstep', 1 << 31], ['hugestep', 0], ['hugestep', 1 << 28],
  ['bytes16s', 202], ['bytes16s', 128], ['bytes16s', 130], ['bytes16s', 1000], ['bytes16s', 4096], ['bytes16s', 0],
  ['initf', 0], ['rtaxpy', 7], S(8192), ['rtaxpy', 32], S(8192), ['rtaxpy', 33], S(8192), ['rtaxpy', 100], S(8192), ['rtaxpy', -5], S(8192), ['rtaxpy', 1001], S(8192), ['rtaxpy', 20000], S(8192), S(65536),
  ['initf', 0], ['widen', 0], S(8192),
  ['initf', 0], ['rlive', 0], S(8192),
  ['initf', 0], ['fsum', 0],
  ['initf', 0], ['scan32', 0], S(8192),
  ['initf', 0], ['x64', 0],
  ['initf', 0], ['mapsum', 0], S(8192),
  ['initf', 0], ['recurlong', 0], S(8192),
  ['csum', 7], ['csum', -3],
];
const reference = outcomes(compile(bytes), calls);

/** the vectorizer's decisions for each function (on the translator's IR) */
function decisions(): Map<string, VectorizeDecision[]> {
  const c = compile(bytes);
  const out = new Map<string, VectorizeDecision[]>();
  for (const fn of c.ir.fns as any[]) {
    const log: VectorizeDecision[] = [];
    vectorizeFn(fn, log);
    out.set(funcs[Number(fn.name.slice(1))][0], log);
  }
  c.ir.apply(tk.std.verifySSA);
  return out;
}

const EXPECT: [name: string, verdict: VectorizeDecision['verdict'], reason: RegExp][] = [
  ['initf', 'refused', /op f64\.convert_i32_s/],
  ['sum', 'vectorized', /4 lanes, 16 iteration.*63 vector \+ 16 scalar iterations, 0 carried, 1 reduced/],
  ['axpy', 'vectorized', /2 lanes, 8 iteration\(s\) per vector iteration \(4 interleaved\), 8 vector \+ 0 scalar.*1 test\(s\) before the loop \(0 for overlap\)/],
  ['axpyp', 'vectorized', /1 for overlap/],
  ['fwd', 'refused', /a dependence within a vector/],
  ['back', 'vectorized', /0 for overlap/],
  ['far', 'vectorized', /0 for overlap/],
  ['stride', 'refused', /stores not contiguous/],
  ['indirect', 'refused', /address not invariant \+ counter \+ constant/],
  ['prefix', 'refused', /a cycle through a carried value/],
  ['div', 'refused', /division \(f64\.div\)/],
  ['i64mul', 'refused', /op i64\.mul/],
  ['rem13', 'vectorized', /6 vector \+ 1 scalar/],
  ['i32add', 'vectorized', /4 lanes.*4 vector \+ 3 scalar/],
  ['few', 'refused', /too few iterations \(6\)/],
  ['recur', 'vectorized', /\(1 interleaved\), 7 vector \+ 1 scalar iterations, 1 carried/],
  ['recur2', 'refused', /two carried values from one value, with different starts/],
  ['recur2s', 'vectorized', /\(1 interleaved\), 7 vector \+ 1 scalar iterations, 1 carried/],
  ['unrolled2', 'vectorized', /2 lanes, 4 iteration\(s\) per vector iteration \(4 interleaved\), 16 vector/],
  ['liveout', 'vectorized', /7 vector \+ 8 scalar iterations/],
  ['inplace', 'vectorized', /8 vector/],
  ['oob', 'vectorized', /3 test\(s\) before the loop \(1 for overlap\)/],
  ['mixed', 'refused', /accesses of different widths/],
  ['shl', 'vectorized', /4 lanes/],
  ['scaled', 'vectorized', /2 lanes, 8 iteration.*8 vector \+ 0 scalar/],
  ['strides', 'refused', /accesses with different strides/],
  ['bytes', 'vectorized', /4 lanes, 16 iteration.*a run-time count \(lt_u\), 0 carried, 1 reduced/],
  ['sbytes', 'vectorized', /4 lanes, 16 iteration.*a run-time count \(lt_u\), 0 carried, 1 reduced/],
  ['bytes16s', 'vectorized', /4 lanes.*a run-time count \(ne\), 0 carried, 1 reduced/],
  ['rtaxpy', 'vectorized', /2 lanes.*a run-time count \(lt_s\)/],
  ['bigstep', 'vectorized', /\(2 interleaved\).*a run-time count \(ne\)/],
  ['hugestep', 'refused', /least vector advance \(4·4·1·268435456\) does not fit in 32 bits/],
  ['widen', 'vectorized', /4 lanes, 16 iteration.*16 vector \+ 0 scalar/],
  ['rlive', 'vectorized', /\(4 interleaved\), 14 vector \+ 8 scalar iterations, 1 carried/],
  ['fsum', 'refused', /a float reduction \(f64\.add/],
  ['scan32', 'refused', /a cycle through a carried value/],
  ['x64', 'vectorized', /2 lanes.*1 reduced/],
  ['mapsum', 'vectorized', /4 lanes.*0 carried, 1 reduced/],
  ['csum', 'vectorized', /4 lanes.*1 reduced, 0 test\(s\) before the loop/],
  ['recurlong', 'vectorized', /\(4 interleaved\), 7 vector \+ 7 scalar iterations, 1 carried/],
];
/** functions with more than one loop: the inner loop's verdict */
const INNER: Record<string, [VectorizeDecision['verdict'], RegExp]> = { outerk: ['vectorized', /2 lanes.*4 interleaved\), 4 vector/] };

test('vectorizer: each legality rule gives its verdict', () => {
  const d = decisions();
  for (const [name, [verdict, reason]] of Object.entries(INNER)) {
    const inner = d.get(name)!.filter(x => x.verdict !== 'skipped');
    assert.equal(inner.length, 1, `${name}: one inner loop`);
    assert.equal(inner[0].verdict, verdict, `${name}: ${inner[0].reason}`);
    assert.match(inner[0].reason, reason, name);
  }
  for (const [name, verdict, reason] of EXPECT) {
    const log = d.get(name)!;
    assert.equal(log.length, 1, `${name}: one loop`);
    assert.equal(log[0].verdict, verdict, `${name}: ${log[0].verdict} — ${log[0].reason}`);
    assert.match(log[0].reason, reason, name);
  }
});

test('vectorizer: the reference outcomes trap where expected and differ where the data differs', () => {
  const traps = reference.filter(o => 'trap' in o).length;
  assert.equal(traps, 3, 'oob from MEM - 256 traps (and MEM - 512 does not: 64 elements fit), rtaxpy to 20000 and bytes16s to 0 (it wraps)');
  assert.ok(new Set(reference.flatMap(o => ('value' in o ? [o.value] : []))).size > 15);
});

test('vectorizer: x86-64 code of the vectorized loops', () => {
  const asm = compileWasm(bytes, { verify: true }).asm;
  const fnAsm = (name: string): string => {
    const k = index(name);
    const s = asm.indexOf(`\n__ctkw_f${k}:`);
    const e = asm.indexOf(`\n__ctkw_f${k + 1}:`);
    return asm.slice(s, e < 0 ? undefined : e);
  };
  assert.match(fnAsm('axpy'), /mulpd/);
  assert.match(fnAsm('recur'), /palignr/);
  assert.match(fnAsm('unrolled2'), /addpd/);
  assert.match(fnAsm('i32add'), /paddd/);
  // phase 4c: the interleaved copies' accesses at constant offsets from one address per stream; 8-bit loads widened
  assert.match(fnAsm('axpy'), /mulpd[^]*mulpd[^]*mulpd[^]*mulpd/);
  assert.match(fnAsm('bytes'), /movdqu[^]*pmaddubsw[^]*pmaddwd[^]*paddd/);
  assert.match(fnAsm('widen'), /pmovzxbw[^]*pmovzxwd[^]*pmulld/);
  assert.match(fnAsm('rtaxpy'), /addpd/);
  assert.doesNotMatch(fnAsm('fwd'), /pd /);
  assert.doesNotMatch(compileWasm(bytes, { vectorize: false }).asm, /mulpd|addpd|paddd/);
});

test('vectorizer: same outcomes on the interpreter after the passes and natively, both builds', async () => {
  await scriptAgrees('vectorize', bytes, calls, reference, ['vectorize']);
  await scriptAgrees('vectorize-all', bytes, calls, reference, ['vectorize', 'unroll', 'bounds', 'checks']);
});
