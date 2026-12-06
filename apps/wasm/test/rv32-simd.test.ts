// SIMD on RV32 (CTK-009 S3): the v128 split (rv32/v128.ts) checked against the interpreter, on both RV32 engines.
//
// First the differential sweeps of simd-harness.ts: every SIMD instruction on the interpreter (the reference), the
// RV32 legalization engine and the RV32 emulator, on inputs with lanes that differ, float edge values and large shift
// counts; every load and store at both ends of memory. Then the cases the brief names, with expected values written
// out, on both RV32 engines: extmul's halves, nearest's ties, saturating conversions out of range, shifts by large
// counts, a v128 store that straddles the end of memory; and the ABI of v128 values: arguments and results past the
// registers, calls between compiled functions, v128 globals (defined, imported and exported).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { WASM2 } from '../src/module.ts';
import { f64bits } from '../src/numeric.ts';
import { compile, instantiate } from '../src/runtime.ts';
import * as S from '../src/simd.ts';
import type { Shape, V128 } from '../src/simd.ts';
import { compileRv32 } from '../src/rv32/engine.ts';
import { legalize } from '../src/rv32/legalize.ts';
import { V128_LOWERED, hasV128 } from '../src/rv32/v128.ts';
import { compileRv32Image } from '../src/backend/rv32/compile.ts';
import { EmuRuntime } from '../src/backend/rv32/emu.ts';
import { v128Bits } from '../src/spec/rv32emu.ts';
import { I, simd, uleb, wasm } from './asm.ts';
import type { TypeName } from './asm.ts';
import { MODULE, emuEngine, f32b, makeEngines, sweepMemory, sweepValues, wasmEngine } from './simd-harness.ts';
import type { Fn, Outcome } from './simd-harness.ts';

// ------------------------------------------------------------------ the differential tests
test('every SIMD instruction gives the interpreter\'s results on both RV32 engines', () => {
  const r = sweepValues(makeEngines());
  assert.deepEqual(r.failures.slice(0, 10), [], `${r.failures.length} failures`);
  assert.ok(r.calls > 20000, `${r.calls} calls`);
});

test('every SIMD load and store: the same values, traps and memory, at the end of memory too', () => {
  const r = sweepMemory(makeEngines());
  assert.deepEqual(r.failures.slice(0, 10), [], `${r.failures.length} failures`);
  assert.ok(r.traps > 50, `${r.traps} traps`);
});

// ------------------------------------------------------------------ named cases, with their expected values
/** a module with one function `f`, compiled for the RV32 legalization engine and the emulator */
function both(params: TypeName[], results: TypeName[], body: number[][], memory?: number): ((...args: unknown[]) => Outcome)[] {
  const fn: Fn = { type: 0, params, results, instr: '', export: 'f', body };
  const bytes = wasm({ types: [[params, results]], funcs: [fn], memory });
  const es = [wasmEngine('rv32 legalization', instantiate(compileRv32(bytes, WASM2))), emuEngine(bytes)];
  return es.map(e => (...args: unknown[]) => e.call(fn, args));
}
const vOf = (shape: Shape, xs: S.Lane[]) => v128Bits(S.fromLanes(shape, xs));

test('extmul: the high half and the low half of lanes that differ', () => {
  const a = S.fromLanes('i8x16', Array.from({ length: 16 }, (_, i) => i + 1));
  const b = S.fromLanes('i8x16', Array.from({ length: 16 }, (_, i) => -(i + 17)));
  for (const run of both(['v128', 'v128'], ['v128'], [I.get(0), I.get(1), simd('i16x8.extmul_high_i8x16_s')]))
    assert.deepEqual(run(a, b), { value: [vOf('i16x8', [9 * -25, 10 * -26, 11 * -27, 12 * -28, 13 * -29, 14 * -30, 15 * -31, 16 * -32])] });
  for (const run of both(['v128', 'v128'], ['v128'], [I.get(0), I.get(1), simd('i16x8.extmul_low_i8x16_u')]))
    assert.deepEqual(run(a, b), { value: [vOf('i16x8', [1, 2, 3, 4, 5, 6, 7, 8].map(x => x * (256 - x - 16)))] });
  const c = S.fromLanes('i32x4', [0x7fffffff, -2, 3, -0x80000000]),
    d = S.fromLanes('i32x4', [2, 0x40000000, -5, -0x80000000]);
  for (const run of both(['v128', 'v128'], ['v128'], [I.get(0), I.get(1), simd('i64x2.extmul_high_i32x4_s')]))
    assert.deepEqual(run(c, d), { value: [vOf('i64x2', [-15n, 1n << 62n])] });
  for (const run of both(['v128', 'v128'], ['v128'], [I.get(0), I.get(1), simd('i64x2.extmul_low_i32x4_u')]))
    assert.deepEqual(run(c, d), { value: [vOf('i64x2', [0x7fffffffn * 2n, 0xfffffffen * 0x40000000n])] });
});

test('nearest rounds ties to even, on f32x4 and f64x2', () => {
  const ties = [0.5, 1.5, 2.5, -2.5];
  for (const run of both(['v128'], ['v128'], [I.get(0), simd('f32x4.nearest')]))
    assert.deepEqual(run(S.fromLanes('f32x4', ties.map(f32b))), { value: [vOf('f32x4', [0, 2, 2, -2].map(f32b))] });
  for (const run of both(['v128'], ['v128'], [I.get(0), simd('f64x2.nearest')])) {
    assert.deepEqual(run(S.fromLanes('f64x2', [f64bits(0.5), f64bits(1.5)])), { value: [vOf('f64x2', [f64bits(0), f64bits(2)])] });
    assert.deepEqual(run(S.fromLanes('f64x2', [f64bits(2.5), f64bits(-2.5)])), { value: [vOf('f64x2', [f64bits(2), f64bits(-2)])] });
    assert.deepEqual(run(S.fromLanes('f64x2', [f64bits(-0.5), f64bits(3.5)])), { value: [vOf('f64x2', [0x8000000000000000n, f64bits(4)])] });
  }
  // and trunc does not round to even
  for (const run of both(['v128'], ['v128'], [I.get(0), simd('f64x2.trunc')]))
    assert.deepEqual(run(S.fromLanes('f64x2', [f64bits(1.5), f64bits(-2.5)])), { value: [vOf('f64x2', [f64bits(1), f64bits(-2)])] });
});

test('saturating conversions out of range: NaN is 0, the rest the nearest bound', () => {
  const NAN = 0x7fc00000;
  const conv = (name: string, input: V128, want: bigint) => {
    for (const run of both(['v128'], ['v128'], [I.get(0), simd(name)])) assert.deepEqual(run(input), { value: [want] }, name);
  };
  conv('i32x4.trunc_sat_f32x4_s', S.fromLanes('f32x4', [NAN, f32b(3e9), f32b(-3e9), 0xff800000]), vOf('i32x4', [0, 0x7fffffff, -0x80000000, -0x80000000]));
  conv('i32x4.trunc_sat_f32x4_u', S.fromLanes('f32x4', [f32b(-1), f32b(5e9), NAN, f32b(4294967040)]), vOf('i32x4', [0, -1, 0, 4294967040 | 0]));
  conv('i32x4.trunc_sat_f64x2_s_zero', S.fromLanes('f64x2', [f64bits(-2147483649), f64bits(2147483647.9)]), vOf('i32x4', [-0x80000000, 0x7fffffff, 0, 0]));
  conv('i32x4.trunc_sat_f64x2_u_zero', S.fromLanes('f64x2', [0x7ff8000000000000n, f64bits(4294967296)]), vOf('i32x4', [0, -1, 0, 0]));
  conv('i32x4.trunc_sat_f64x2_u_zero', S.fromLanes('f64x2', [f64bits(-0.9), f64bits(-1e300)]), vOf('i32x4', [0, 0, 0, 0]));
});

test('shifts take the count modulo the lane width, as a constant and as a variable', () => {
  const cases: [string, Shape, S.Lane[], number, S.Lane[]][] = [
    ['i8x16.shl', 'i8x16', [1, -1, 0x41, 3, ...new Array(12).fill(0)], 9, [2, -2, -126, 6, ...new Array(12).fill(0)]],
    ['i8x16.shr_s', 'i8x16', [-128, 64, -1, 127, ...new Array(12).fill(0)], -1, [-1, 0, -1, 0, ...new Array(12).fill(0)]],
    ['i8x16.shr_u', 'i8x16', [-128, 64, -1, 127, ...new Array(12).fill(0)], 15, [1, 0, 1, 0, ...new Array(12).fill(0)]],
    ['i16x8.shl', 'i16x8', [1, -1, 0x4001, 0, 0, 0, 0, 7], 0x7fffffff, [-32768, -32768, -32768, 0, 0, 0, 0, -32768]],
    ['i16x8.shr_s', 'i16x8', [-32768, 0x4000, 0, 0, 0, 0, 0, -2], 17, [-16384, 0x2000, 0, 0, 0, 0, 0, -1]],
    ['i16x8.shr_u', 'i16x8', [-32768, 0x4000, 0, 0, 0, 0, 0, -2], 33, [0x4000, 0x2000, 0, 0, 0, 0, 0, 0x7fff]],
    ['i32x4.shl', 'i32x4', [1, -1, 0x40000001, 5], 33, [2, -2, -0x7ffffffe, 10]],
    ['i32x4.shr_s', 'i32x4', [-0x80000000, 4, -1, 64], -0x80000000, [-0x80000000, 4, -1, 64]],
    ['i32x4.shr_u', 'i32x4', [-0x80000000, 4, -1, 64], 63, [1, 0, 1, 0]],
    ['i64x2.shl', 'i64x2', [1n, -1n], 65, [2n, -2n]],
    ['i64x2.shr_s', 'i64x2', [-(1n << 63n), 1n << 40n], 127, [-1n, 0n]],
    ['i64x2.shr_u', 'i64x2', [-(1n << 63n), 1n << 40n], 96, [1n << 31n, 1n << 8n]],
  ];
  for (const [name, shape, xs, n, want] of cases) {
    const a = S.fromLanes(shape, xs),
      w = { value: [vOf(shape, want)] };
    for (const run of both(['v128', 'i32'], ['v128'], [I.get(0), I.get(1), simd(name)])) assert.deepEqual(run(a, n), w, `${name} by ${n}`);
    for (const run of both(['v128'], ['v128'], [I.get(0), I.i32(n), simd(name)])) assert.deepEqual(run(a), w, `${name} by const ${n}`);
  }
});

test('a v128 store that straddles the end of memory traps and writes nothing', () => {
  // f(a, v): v128.store at a; g(a): i32.load at a
  const store = [I.get(0), I.get(1), simd('v128.store', 4, 0)];
  const bytes = wasm({
    types: [[['i32', 'v128'], []], [['i32'], ['i32']], [['i32'], ['v128']]],
    memory: 1,
    funcs: [
      { type: 0, export: 'f', body: store },
      { type: 1, export: 'g', body: [I.get(0), I.load()] },
      { type: 2, export: 'h', body: [I.get(0), simd('v128.load', 4, 0)] },
    ],
  });
  const sig = (name: string, params: TypeName[], results: TypeName[]): Fn => ({ type: 0, params, results, instr: '', export: name, body: [] });
  const f = sig('f', ['i32', 'v128'], []),
    g = sig('g', ['i32'], ['i32']),
    h = sig('h', ['i32'], ['v128']);
  const v = S.fromLanes('i32x4', [0x11111111, 0x22222222, 0x33333333, 0x44444444]);
  for (const e of [wasmEngine('rv32 legalization', instantiate(compileRv32(bytes, WASM2))), emuEngine(bytes)]) {
    for (const a of [65536 - 15, 65536 - 8, 65536 - 1]) {
      assert.deepEqual(e.call(f, [a, v]), { trap: 'out of bounds memory access' }, `${e.name}: store at ${a}`);
      for (let x = 65536 - 16; x < 65536; x += 4) assert.deepEqual(e.call(g, [x]), { value: [0n] }, `${e.name}: memory at ${x} after a store at ${a}`);
      assert.deepEqual(e.call(h, [a]), { trap: 'out of bounds memory access' }, `${e.name}: load at ${a}`);
    }
    // the last 16 bytes are in bounds
    assert.deepEqual(e.call(f, [65536 - 16, v]), { value: [] });
    assert.deepEqual(e.call(g, [65536 - 4]), { value: [0x44444444n] }, e.name);
    assert.deepEqual(e.call(h, [65536 - 16]), { value: [v128Bits(v)] }, e.name);
  }
});

// ------------------------------------------------------------------ the ABI
test('v128 arguments and results past the registers, and calls between compiled functions', () => {
  // inner(a, b, c: v128, k: i32) -> (v128 c, i32 k, v128 a): 13 words in (8 in registers), 9 out;
  // outer(a, b, c, k) calls inner(c, a, b, k + 1) and returns its results
  const P: TypeName[] = ['v128', 'v128', 'v128', 'i32'];
  const R: TypeName[] = ['v128', 'i32', 'v128'];
  const bytes = wasm({
    types: [[P, R]],
    funcs: [
      { type: 0, export: 'inner', body: [I.get(2), I.get(3), I.get(0)] },
      { type: 0, export: 'outer', body: [I.get(2), I.get(0), I.get(1), I.get(3), I.i32(1), I['i32.add'], I.call(0)] },
    ],
  });
  const a = S.fromLanes('i32x4', [1, 2, 3, 4]),
    b = S.fromLanes('i32x4', [5, 6, 7, 8]),
    c = S.fromLanes('i32x4', [9, -10, 11, -12]);
  const sig = (name: string): Fn => ({ type: 0, params: P, results: R, instr: '', export: name, body: [] });
  for (const e of [wasmEngine('rv32 legalization', instantiate(compileRv32(bytes, WASM2))), emuEngine(bytes)]) {
    assert.deepEqual(e.call(sig('inner'), [a, b, c, 7]), { value: [v128Bits(c), 7n, v128Bits(a)] }, e.name);
    assert.deepEqual(e.call(sig('outer'), [a, b, c, 7]), { value: [v128Bits(b), 8n, v128Bits(c)] }, e.name);
  }
  // a v128 that straddles the last argument registers and the stack: (k: i32, a, b: v128) puts b in a5 … a7 and one
  // stack word; the results (k, b, a) the same way
  const P2: TypeName[] = ['i32', 'v128', 'v128'];
  const R2: TypeName[] = ['i32', 'v128', 'v128'];
  const bytes2 = wasm({
    types: [[P2, R2]],
    funcs: [
      { type: 0, export: 'inner', body: [I.get(0), I.get(2), I.get(1)] },
      { type: 0, export: 'outer', body: [I.get(0), I.i32(2), I['i32.mul'], I.get(1), I.get(2), I.call(0)] },
    ],
  });
  const sig2 = (name: string): Fn => ({ type: 0, params: P2, results: R2, instr: '', export: name, body: [] });
  for (const e of [wasmEngine('rv32 legalization', instantiate(compileRv32(bytes2, WASM2))), emuEngine(bytes2)]) {
    assert.deepEqual(e.call(sig2('inner'), [-3, a, c]), { value: [BigInt(-3 >>> 0), v128Bits(c), v128Bits(a)] }, e.name);
    assert.deepEqual(e.call(sig2('outer'), [-3, a, c]), { value: [BigInt(-6 >>> 0), v128Bits(c), v128Bits(a)] }, e.name);
  }
});

/** a module with globals and imports, written by hand (asm.ts writes neither) */
function globalsModule(): { exporter: Uint8Array; importer: Uint8Array } {
  const vec = (items: number[][]) => [...uleb(items.length), ...items.flat()];
  const section = (id: number, body: number[]) => [id, ...uleb(body.length), ...body];
  const str = (s: string) => [...uleb(s.length), ...new TextEncoder().encode(s)];
  const head = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
  const code = (body: number[][]) => {
    const b = [0x00, ...body.flat(), 0x0b];
    return [...uleb(b.length), ...b];
  };
  const init = S.fromLanes('i32x4', [0x01020304, -1, 0x7fffffff, -0x80000000]);
  // exporter: (global (export "g") (mut v128) init); get() -> v128; set(v128)
  const exporter = new Uint8Array([
    ...head,
    ...section(1, vec([[0x60, 0, 1, 0x7b], [0x60, 1, 0x7b, 0]])),
    ...section(3, vec([[0], [1]])),
    ...section(6, vec([[0x7b, 0x01, ...simd('v128.const', ...init), 0x0b]])),
    ...section(7, vec([[...str('g'), 0x03, 0], [...str('get'), 0x00, 0], [...str('set'), 0x00, 1]])),
    ...section(10, vec([code([[0x23, 0]]), code([I.get(0), [0x24, 0]])])),
  ]);
  // importer: (import "m" "g" (global (mut v128))); swap(v) -> v128: returns g and sets g = v
  const importer = new Uint8Array([
    ...head,
    ...section(1, vec([[0x60, 1, 0x7b, 1, 0x7b]])),
    ...section(2, vec([[...str('m'), ...str('g'), 0x03, 0x7b, 0x01]])),
    ...section(3, vec([[0]])),
    ...section(7, vec([[...str('swap'), 0x00, 0]])),
    ...section(10, vec([code([[0x23, 0], I.get(0), [0x24, 0]])])),
  ]);
  return { exporter, importer };
}

test('v128 globals: defined, exported, imported; read and written by compiled code and by the host', () => {
  const { exporter, importer } = globalsModule();
  const init = v128Bits(S.fromLanes('i32x4', [0x01020304, -1, 0x7fffffff, -0x80000000]));
  const x = S.fromLanes('i16x8', [1, -2, 3, -4, 5, -6, 7, -8]),
    y = S.fromLanes('i8x16', Array.from({ length: 16 }, (_, i) => 200 - i * 9));
  // the RV32 legalization engine, through the runtime's linking
  {
    const ex = instantiate(compileRv32(exporter, WASM2));
    const im = instantiate(compileRv32(importer, WASM2), (m, n) => (m === 'm' ? ex.exports.get(n) : undefined));
    assert.deepEqual(v128Bits(ex.invoke('get', [])[0] as V128), init);
    assert.deepEqual(v128Bits(im.invoke('swap', [x])[0] as V128), init);
    assert.deepEqual(v128Bits(ex.invoke('get', [])[0] as V128), v128Bits(x));
    ex.invoke('set', [y]);
    assert.deepEqual(v128Bits(im.invoke('swap', [x])[0] as V128), v128Bits(y));
  }
  // the emulator: the context's 16 bytes of a defined global, the address of an imported one
  {
    const rt = new EmuRuntime();
    const ex = rt.instantiate(compileRv32Image(exporter).image, () => undefined);
    const im = rt.instantiate(compileRv32Image(importer).image, (m, n) => (m === 'm' ? ex.exports.get(n) : undefined));
    const fn = (inst: typeof ex, n: string) => inst.exports.get(n)!.value as number;
    const g = ex.exports.get('g')!;
    assert.ok(g.kind === 'global');
    assert.equal(rt.readGlobal(g.value), init);
    assert.deepEqual(rt.call(fn(ex, 'get'), []), [init]);
    assert.deepEqual(rt.call(fn(im, 'swap'), [v128Bits(x)]), [init]);
    assert.equal(rt.readGlobal(g.value), v128Bits(x));
    rt.call(fn(ex, 'set'), [v128Bits(y)]);
    assert.deepEqual(rt.call(fn(im, 'swap'), [v128Bits(x)]), [v128Bits(y)]);
  }
});

// ------------------------------------------------------------------ the pass itself
test('the v128 pass lowers every lane-wise instruction of simd.ts', () => {
  for (const table of [S.SIMD_UNARY, S.SIMD_BINARY, S.SIMD_COMPARE, S.SIMD_SHIFT, S.SIMD_TEST])
    for (const name of Object.keys(table)) assert.ok(V128_LOWERED.has(name), name);
});

test('a module without v128 does not meet the v128 pass; a SIMD module leaves no v128 behind', () => {
  const plain = compile(wasm({ types: [[['i32', 'i32'], ['i32']]], funcs: [{ type: 0, export: 'f', body: [I.get(0), I.get(1), I['i32.add']] }] }));
  assert.equal(hasV128(plain.ir), false);
  const m = legalize(plain.ir);
  assert.deepEqual(m.meta.split, ['i64', 'f64']);
  const c = compile(MODULE);
  assert.equal(hasV128(c.ir), true);
  const legal = legalize(c.ir);
  assert.deepEqual(legal.meta.split, ['v128', 'i64', 'f64']);
  for (const f of legal.fns)
    for (const v of f.values() as AnyValue[]) {
      assert.notEqual(v.type, 'v128', `${f.name}: ${v.ref} (${v.kind})`);
      assert.ok(!v.kind.startsWith('v128.'), `${f.name}: ${v.ref} (${v.kind})`);
    }
  legal.apply(tk.std.verifySSA);
});
