// SIMD on x86-64 (CTK-009 S2): every SIMD instruction compiled natively and compared with the reference interpreter
// on lanes that differ from each other, on NaNs with and without payloads, on -0, on rounding ties (0.5, 1.5, 2.5,
// -2.5), on the lane ranges' edges and on shift counts past the lane width; the shuffle patterns the selection
// recognizes; v128 loads and stores at every width, at the end of memory and past it; and v128 values where the ABI
// meets them: many arguments (some on the stack), several results, globals (defined, exported, imported), select,
// loop parameters, spills, call_indirect. Each case is a spec script made from the interpreter's outcomes, run by the
// native spec host in the default and the checked builds (every compile verified with tk.std.verifySSA).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../src/simd.ts';
import type { Shape, V128 } from '../src/simd.ts';
import { Trap, f32bits, f64bits } from '../src/numeric.ts';
import { SIGS, SIMD } from '../src/opcodes.ts';
import { compile, instantiate } from '../src/runtime.ts';
import { runScript } from '../src/spec/runner.ts';
import type { JsonValue } from '../src/spec/runner.ts';
import { runScriptNative } from '../src/spec/native.ts';
import { buildHost } from '../src/native/build.ts';
import { compileWasm } from '../src/backend/compile.ts';
import { shufflePlan } from '../src/backend/x64/simd.ts';
import { I, simd, uleb, v128const, wasm } from './asm.ts';
import type { FuncDef, ModuleDef, TypeName } from './asm.ts';

const here = dirname(fileURLToPath(import.meta.url));
const work = join(here, '../out/native');
const host = buildHost(work);

// ------------------------------------------------------------------ values
type Val = number | bigint | V128;
const bytes = (xs: number[]): V128 => S.v128(xs);
const lanesOf = (shape: Shape, xs: S.Lane[]): V128 => S.fromLanes(shape, xs);
const F32 = (...xs: number[]) => lanesOf('f32x4', xs.map(x => f32bits(Math.fround(x))));
const F32b = (...xs: number[]) => lanesOf('f32x4', xs);
const F64 = (...xs: number[]) => lanesOf('f64x2', xs.map(f64bits));
const F64b = (...xs: bigint[]) => lanesOf('f64x2', xs);
let seed = 0x9e3779b9;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0), seed >>> 24);

/** v128 operands: lanes that differ, the lane ranges' edges, float ties, zeros, NaNs (canonical and with payloads), infinities */
const V128S: V128[] = [
  bytes([0, 1, 127, 128, 255, 2, 254, 63, 64, 191, 192, 7, 8, 15, 16, 17]),
  bytes([31, 32, 0x70, 0x8f, 3, 200, 100, 5, 9, 1, 0, 0x80, 0x7f, 250, 6, 0xfe]),
  lanesOf('i16x8', [0, 1, 0x7fff, 0x8000, 0xffff, 2, 0x8001, 0x1234]),
  lanesOf('i16x8', [0x8000, 0x7fff, 0xfffe, 3, 0x4000, 0xc000, 0x00ff, 0xff00]),
  lanesOf('i32x4', [0x80000000, 0x7fffffff, 0xffffffff, 1]),
  lanesOf('i32x4', [0, 2, 0x12345678, 0xfedcba98]),
  lanesOf('i32x4', [0x80000001, 0x00010000, 0x0000ffff, 0x7ffffffe]),
  lanesOf('i64x2', [0x8000000000000000n, 0x7fffffffffffffffn]),
  lanesOf('i64x2', [0xffffffffffffffffn, 1n]),
  lanesOf('i64x2', [0x100000000n, 0xffffffffn]),
  lanesOf('i64x2', [0x123456789abcdef0n, 0xfedcba9876543210n]),
  lanesOf('i64x2', [0x80000000n, 0xffffffff80000000n]),
  F32(0.5, 1.5, 2.5, -2.5),
  F32(-0.5, -1.5, 3.5, 4.5),
  F32b(0, 0x80000000, 0x7fc00000, 0xff800000), // +0 -0 NaN -inf
  F32(Infinity, 1e10, -1e10, 2147483648),
  F32(4294967296, 4294967040, -2147483904, 3e9),
  F32b(0x7fa00001, 0xffc00001, 0x3f800000, 0xbf800000), // a signalling NaN, a NaN with a payload, 1, -1
  F32b(0x00800000, 0x00000001, 0xff7fffff, 0x3effffff), // smallest normal, a subnormal, -max, 0.49999997
  F32(-2147483648, 2147483520, -1, 65535.5),
  F64(0.5, 1.5),
  F64(2.5, -2.5),
  F64b(0x8000000000000000n, 0n), // -0 +0
  F64b(0x7ff8000000000000n, 0xfff0000000000000n), // NaN -inf
  F64(Infinity, 4503599627370497),
  F64(4294967295, 4294967296),
  F64(-2147483648.5, -2147483649),
  F64(2147483647.5, 1e300),
  F64b(0x7ff0000000000001n, 0xfff8000000000001n), // a signalling NaN, a NaN with a payload
  F64b(1n, 0x8000010000000000n), // subnormals
  F64(0.49999999999999994, -0.49999999999999994),
  F64(-1.5, 3.5),
  ...Array.from({ length: 4 }, () => bytes(Array.from({ length: 16 }, rnd))),
];
const I32S = [0, 1, -1, 2, 7, 8, 9, 15, 16, 17, 31, 32, 33, 63, 64, 65, 127, 128, 255, 256, 0x7fffffff, -0x80000000, -8, 0x12345678];
const I64S = [0n, 1n, -1n, 0x7fffffffffffffffn, -0x8000000000000000n, 0x123456789abcdef0n];
const F32S = [0x3f000000, 0x80000000, 0x7fc00000, 0x7fa00001, 0xc0200000, 0x7f800000]; // 0.5 -0 NaN sNaN -2.5 inf
const F64S = [f64bits(0.5), 0x8000000000000000n, 0x7ff8000000000000n, 0x7ff0000000000001n, f64bits(-2.5), f64bits(1e300)];
const SCALARS: Record<string, Val[]> = { i32: I32S, i64: I64S, f32: F32S, f64: F64S };

/** whether a value holds a NaN other than the canonical one, read as f32 or as f64 lanes (or as one scalar) */
function payloadNaN(x: Val, t: string): boolean {
  const n32 = (b: number) => (b & 0x7f800000) === 0x7f800000 && (b & 0x7fffff) !== 0 && (b & 0x7fffffff) !== 0x7fc00000;
  const n64 = (b: bigint) =>
    (b & 0x7ff0000000000000n) === 0x7ff0000000000000n && (b & 0xfffffffffffffn) !== 0n && (b & 0x7fffffffffffffffn) !== 0x7ff8000000000000n;
  if (t === 'f32') return n32(x as number);
  if (t === 'f64') return n64(x as bigint);
  if (t !== 'v128') return false;
  return (S.lanes(x as V128, 'f32x4') as number[]).some(n32) || (S.lanes(x as V128, 'f64x2') as bigint[]).some(n64);
}

// ------------------------------------------------------------------ spec scripts from the interpreter's outcomes
const arg = (t: string, x: Val): JsonValue => {
  if (t === 'v128') return { type: 'v128', lane_type: 'i8', value: [...(x as V128)].map(String) };
  if (t === 'i32') return { type: t, value: String((x as number) >>> 0) };
  if (t === 'i64') return { type: t, value: String(BigInt.asUintN(64, x as bigint)) };
  return { type: t, value: String(x) };
};
/** an expected result: exact bits, except NaN lanes of float arithmetic (`nan` set), canonical unless an operand had a payload */
function expected(t: string, x: Val, nan: { shape: Shape } | null, payload: boolean): JsonValue {
  const pattern = payload ? 'nan:arithmetic' : 'nan:canonical';
  if (t === 'v128' && nan && (nan.shape === 'f32x4' || nan.shape === 'f64x2')) {
    const f64 = nan.shape === 'f64x2';
    const ls = S.lanes(x as V128, nan.shape);
    const isNaN = (b: S.Lane) =>
      f64 ? ((b as bigint) & 0x7ff0000000000000n) === 0x7ff0000000000000n && ((b as bigint) & 0xfffffffffffffn) !== 0n : ((b as number) & 0x7f800000) === 0x7f800000 && ((b as number) & 0x7fffff) !== 0;
    return { type: 'v128', lane_type: f64 ? 'f64' : 'f32', value: ls.map(b => (isNaN(b) ? pattern : String(b))) };
  }
  if ((t === 'f32' || t === 'f64') && nan) {
    const isNaN = t === 'f32' ? ((x as number) & 0x7fffffff) > 0x7f800000 : ((x as bigint) & 0x7fffffffffffffffn) > 0x7ff0000000000000n;
    if (isNaN) return { type: t, value: pattern };
  }
  return arg(t, x);
}

interface Call {
  field: string;
  args: Val[];
}
interface Fn {
  def: FuncDef;
  params: TypeName[];
  results: TypeName[];
  /** NaN lanes of the result are float arithmetic's (any NaN of the right class), else exact */
  nan?: { shape: Shape } | null;
}

/** a module of functions, each one type of its own */
function moduleOf(fns: Fn[], extra: Partial<ModuleDef> = {}): Uint8Array {
  return wasm({ types: fns.map(f => [f.params, f.results]), funcs: fns.map((f, i) => ({ ...f.def, type: i })), ...extra });
}

/**
 * The calls as a spec script whose assertions are the interpreter's outcomes, run on the interpreter (with the bounds
 * legalizations) and natively in both builds; every assertion must pass. Returns the number of assertions.
 */
async function agree(name: string, bytes: Uint8Array, fns: Map<string, Fn>, calls: Call[]): Promise<number> {
  const dir = join(here, `../out/test-simd-x64-${name}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.wasm`), bytes);
  const inst = instantiate(compile(bytes));
  const commands: unknown[] = [{ type: 'module', line: 1, filename: `${name}.wasm` }];
  calls.forEach((c, i) => {
    const f = fns.get(c.field)!;
    const action = { type: 'invoke', field: c.field, args: c.args.map((x, k) => arg(f.params[k], x)) };
    const payload = c.args.some((x, k) => payloadNaN(x, f.params[k]));
    try {
      const out = inst.invoke(c.field, c.args) as Val[];
      commands.push({ type: 'assert_return', line: i + 2, action, expected: out.map((x, k) => expected(f.results[k], x, f.nan ?? null, payload)) });
    } catch (e) {
      if (!(e instanceof Trap)) throw e;
      commands.push({ type: 'assert_trap', line: i + 2, action, text: e.message, expected: [] });
    }
  });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ commands }));
  const ri = runScript(name, { suite: 'v2', dir, legalize: ['bounds', 'checks'] });
  assert.deepEqual(ri.failures, [], 'interpreter');
  for (const checked of [false, true]) {
    const r = await runScriptNative(name, { suite: 'v2', dir, checked, work: join(dir, checked ? 'checked' : 'plain'), libDir: work, host, verify: true });
    assert.deepEqual(r.failures.slice(0, 20), [], checked ? 'checked build' : 'default build');
    assert.equal(r.passed, commands.length, `${name}: every command passes (${checked ? 'checked' : 'default'})`);
    assert.equal(r.skipped + r.unsupported, 0);
  }
  return commands.length;
}

/** a function of one instruction on its parameters: local.get each, then the instruction's bytes */
function instrFn(field: string, params: TypeName[], results: TypeName[], instr: number[], nan: Fn['nan'] = null): [string, Fn] {
  return [field, { params, results, nan, def: { type: 0, export: field, body: [...params.map((_, i) => I.get(i)), instr] } }];
}
const FLOAT_ARITH = new Set(['add', 'sub', 'mul', 'div', 'sqrt', 'min', 'max', 'ceil', 'floor', 'trunc', 'nearest', 'demote_f64x2_zero', 'promote_low_f32x4']);
const nanOf = (name: string): Fn['nan'] => {
  const [shape, op] = [name.slice(0, name.indexOf('.')), name.slice(name.indexOf('.') + 1)];
  return (shape === 'f32x4' || shape === 'f64x2') && FLOAT_ARITH.has(op) ? { shape } : null;
};
/** the arguments of a call: v128 operands paired so that lanes of different kinds meet */
function argSets(params: string[]): Val[][] {
  const pick = (t: string, i: number): Val => (t === 'v128' ? V128S[i % V128S.length] : SCALARS[t][i % SCALARS[t].length]);
  const out: Val[][] = [];
  const n = V128S.length;
  if (params.length === 1) for (let i = 0; i < Math.max(n, SCALARS[params[0]]?.length ?? 0); i++) out.push([pick(params[0], i)]);
  else
    for (let i = 0; i < n; i++)
      for (const k of [0, 1, 2, 5, 11]) out.push(params.map((t, j) => pick(t, t === 'v128' ? i + j * k : i * 7 + j * k + 3)));
  return out;
}

// ------------------------------------------------------------------ the lane-wise families, splats and lanes
const FAMILY_KINDS = new Set(['v128.unop', 'v128.binop', 'v128.compare', 'v128.test', 'v128.splat', 'v128.bitselect']);

test('every lane-wise SIMD instruction, natively, agrees with the interpreter on lanes that differ, NaNs, -0 and ties', async () => {
  const fns = new Map<string, Fn>();
  for (const [name, s] of SIMD) {
    if (!FAMILY_KINDS.has(s.kind)) continue;
    const sig = SIGS.get(name)!;
    fns.set(...instrFn(name, sig.params as TypeName[], sig.results as TypeName[], simd(name), nanOf(name)));
  }
  const calls: Call[] = [];
  for (const [field, f] of fns) for (const args of argSets(f.params)) calls.push({ field, args });
  const n = await agree('lanewise', moduleOf([...fns.values()]), fns, calls);
  assert.ok(n > 10000, `${n} assertions`);
});

test('shifts by every count class: constant and variable, past the lane width, negative', async () => {
  const fns = new Map<string, Fn>();
  const calls: Call[] = [];
  for (const [name, s] of SIMD) {
    if (s.kind !== 'v128.shift') continue;
    fns.set(...instrFn(name, ['v128', 'i32'], ['v128'], simd(name)));
    for (const v of V128S.slice(0, 12)) for (const k of I32S) calls.push({ field: name, args: [v, k] });
    // constant counts: the selection folds them into the instruction
    for (const k of [0, 1, 3, 7, 8, 9, 15, 16, 17, 31, 32, 33, 63, 64, 65, -1, -9]) {
      const field = `${name}/${k}`;
      fns.set(field, { params: ['v128'], results: ['v128'], def: { type: 0, export: field, body: [I.get(0), I.i32(k), simd(name)] } });
      for (const v of V128S.slice(0, 12)) calls.push({ field, args: [v] });
    }
  }
  await agree('shifts', moduleOf([...fns.values()]), fns, calls);
});

test('extract_lane and replace_lane at every lane; splats of every scalar', async () => {
  const fns = new Map<string, Fn>();
  const calls: Call[] = [];
  for (const [name, s] of SIMD) {
    if (s.kind !== 'v128.extract_lane' && s.kind !== 'v128.replace_lane') continue;
    const sig = SIGS.get(name)!;
    for (let l = 0; l < s.lanes!; l++) {
      const field = `${name}/${l}`;
      fns.set(...instrFn(field, sig.params as TypeName[], sig.results as TypeName[], simd(name, l)));
      for (const args of argSets(sig.params)) calls.push({ field, args });
    }
  }
  await agree('lanes', moduleOf([...fns.values()]), fns, calls);
});

/** shuffles of every pattern the selection treats specially (x64/simd.ts shufflePlan), and of none */
const SHUFFLES: [string, number[]][] = [
  ['none', Array.from({ length: 16 }, (_, i) => i)],
  ['pshufd', [12, 13, 14, 15, 0, 1, 2, 3, 8, 9, 10, 11, 4, 5, 6, 7]],
  ['pshufb', [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]],
  ['pshufb', [0, 0, 0, 0, 5, 5, 5, 5, 1, 2, 3, 4, 9, 9, 9, 9]],
  ['unpack', [0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23]],
  ['unpack', [8, 24, 9, 25, 10, 26, 11, 27, 12, 28, 13, 29, 14, 30, 15, 31]],
  ['unpack', [0, 1, 16, 17, 2, 3, 18, 19, 4, 5, 20, 21, 6, 7, 22, 23]],
  ['unpack', [8, 9, 10, 11, 24, 25, 26, 27, 12, 13, 14, 15, 28, 29, 30, 31]],
  ['unpack', [0, 1, 2, 3, 4, 5, 6, 7, 16, 17, 18, 19, 20, 21, 22, 23]],
  ['unpack', [8, 9, 10, 11, 12, 13, 14, 15, 24, 25, 26, 27, 28, 29, 30, 31]],
  ['palignr', [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]],
  ['palignr', [15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]],
  ['shufps', [4, 5, 6, 7, 0, 1, 2, 3, 28, 29, 30, 31, 16, 17, 18, 19]],
  ['pblendw', [0, 1, 18, 19, 4, 5, 22, 23, 24, 25, 10, 11, 28, 29, 14, 15]],
  ['two', [0, 31, 1, 30, 2, 29, 3, 28, 16, 15, 17, 14, 18, 13, 19, 12]],
  ['two', [3, 3, 16, 16, 7, 23, 0, 31, 8, 9, 10, 11, 12, 13, 14, 15]],
];

test('the shuffle plans: each pattern recognized, and every shuffle as the interpreter computes it', async () => {
  for (const [how, lanes] of SHUFFLES) assert.equal(shufflePlan(lanes).how, how, lanes.join(','));
  const fns = new Map<string, Fn>();
  const calls: Call[] = [];
  SHUFFLES.forEach(([how, lanes], k) => {
    const field = `${how}/${k}`;
    fns.set(...instrFn(field, ['v128', 'v128'], ['v128'], simd('i8x16.shuffle', ...lanes)));
    // the same operand twice, and only the second operand read
    const same = `${how}/${k}/same`;
    fns.set(same, { params: ['v128'], results: ['v128'], def: { type: 0, export: same, body: [I.get(0), I.get(0), simd('i8x16.shuffle', ...lanes)] } });
    const second = `${how}/${k}/second`;
    const hi = lanes.map(l => (l + 16) % 32);
    fns.set(second, { params: ['v128', 'v128'], results: ['v128'], def: { type: 0, export: second, body: [I.get(0), I.get(1), simd('i8x16.shuffle', ...hi)] } });
    for (let i = 0; i < 8; i++) {
      const a = V128S[i * 3],
        b = V128S[i * 3 + 1];
      calls.push({ field, args: [a, b] }, { field: same, args: [a] }, { field: second, args: [a, b] });
    }
  });
  await agree('shuffles', moduleOf([...fns.values()]), fns, calls);
});

// ------------------------------------------------------------------ memory
const MEM_ALIGN: Record<string, number> = {};
for (const [name, s] of SIMD) if (s.bytes) MEM_ALIGN[name] = Math.log2(s.bytes);

test('v128 loads and stores of every kind: offsets, lanes, unaligned addresses, the end of memory and past it', async () => {
  const fns = new Map<string, Fn>();
  const calls: Call[] = [];
  // fill(p, v): v128.store at p; get(p): v128.load at p
  fns.set('fill', { params: ['i32', 'v128'], results: [], def: { type: 0, export: 'fill', body: [I.get(0), I.get(1), simd('v128.store', 0, 0)] } });
  fns.set('get', { params: ['i32'], results: ['v128'], def: { type: 0, export: 'get', body: [I.get(0), simd('v128.load', 0, 0)] } });
  const ends = [0, 1, 3, 7, 13, 65536 - 16, 65536 - 9, 65536 - 8, 65536 - 4, 65536 - 2, 65536 - 1, 65536, -1, -16];
  for (const [name, s] of SIMD) {
    if (!s.bytes) continue;
    const lanes = s.lanes ?? 1;
    for (const offset of [0, 5, 65530]) {
      for (let l = 0; l < lanes; l += Math.max(1, lanes - 1)) {
        const field = `${name}/${offset}/${l}`;
        const memarg = [MEM_ALIGN[name], ...uleb(offset)];
        const imm = s.lanes ? [...memarg, l] : memarg;
        const store = s.kind === 'v128.store' || s.kind === 'v128.store_lane';
        const params: TypeName[] = s.kind === 'v128.load_lane' || store ? ['i32', 'v128'] : ['i32'];
        fns.set(field, { params, results: store ? [] : ['v128'], def: { type: 0, export: field, body: [...params.map((_, i) => I.get(i)), simd(name, ...imm)] } });
        for (const p of ends) {
          calls.push({ field: 'fill', args: [(p - offset) & ~15 & 0xffff, V128S[(p & 7) + 1]] });
          calls.push({ field, args: params.length === 2 ? [p - offset, V128S[(p & 15) + 4]] : [p - offset] });
          if (store) calls.push({ field: 'get', args: [Math.min(Math.max(p - 8, 0), 65536 - 16)] }, { field: 'get', args: [65536 - 16] });
        }
      }
    }
  }
  await agree('memory', moduleOf([...fns.values()], { memory: 1 }), fns, calls);
});

// ------------------------------------------------------------------ the ABI
const globalGet = (g: number) => [0x23, ...uleb(g)];
const globalSet = (g: number) => [0x24, ...uleb(g)];
test('v128 at the ABI: stack arguments, several results, globals, select, loop parameters, spills, call_indirect', async () => {
  const v = (i: number) => I.get(i);
  const add = simd('i32x4.add'),
    mul = simd('i32x4.mul'),
    xor = simd('v128.xor');
  // f0 many(a0…a9: v128, i: i32, x: f64, b: v128) = a0 + 3·a1 + … (each operand weighed, so that order matters)
  const manyParams: TypeName[] = [...new Array(10).fill('v128'), 'i32', 'f64', 'v128'];
  const many: number[][] = [v(0)];
  for (let k = 1; k < 10; k++) many.push(v(k), I.i32(k + 2), simd('i32x4.splat'), mul, add);
  many.push(v(10), simd('i32x4.splat'), xor, v(11), simd('f64x2.splat'), add, v(12), add);
  // f1 three(a: v128, b: v128) = (a + b, i32x4.extract_lane 3 a, a ^ b)
  const three = [v(0), v(1), add, v(0), simd('i32x4.extract_lane', 3), v(0), v(1), xor];
  // f2 callMany(a: v128, b: v128) = many(a, b, a, b, …) through a call, and through call_indirect (table slot 0)
  const callArgs = [...Array.from({ length: 10 }, (_, k) => v(k % 2)), I.i32(77), I.f64bits(-2.5), v(1)];
  const callMany = [...callArgs, I.call(0), ...callArgs, I.i32(0), [0x11, ...uleb(0), 0x00], xor];
  // f3 callThree(a, b) = the three results combined
  const callThree = [v(0), v(1), I.call(1), I.set(2), simd('i32x4.replace_lane', 0), I.get(2), xor];
  // f4 sel(a, b, c: i32) = select a b c
  const sel = [v(0), v(1), v(2), I.select];
  // f5 loop(a, n: i32): a v128 loop parameter (a local) carried around n times: acc = acc·a + a
  const loop = [
    v(0), I.set(2),
    I.block(), I.loop(),
    v(1), I['i32.eqz'], I.br_if(1),
    v(2), v(0), mul, v(0), add, I.set(2),
    v(1), I.i32(1), [0x6b], I.set(1), I.br(0),
    I.end, I.end, v(2),
  ];
  // f6 pressure(a, b): 24 v128 values live at once, so some are spilled (in 16-byte slots), across a call
  const pressure: number[][] = [];
  for (let k = 0; k < 24; k++) pressure.push(v(0), I.i32(k * 5 + 1), simd('i32x4.splat'), mul, v(1), add, I.set(2 + k));
  pressure.push(v(0), v(1), I.call(1), I.drop, I.drop, I.set(26));
  pressure.push(I.get(26));
  for (let k = 0; k < 24; k++) pressure.push(I.get(2 + k), k % 2 ? add : xor);
  // f7 g(): reads the globals; f8 setg(x): writes the mutable one
  const g = [globalGet(0), globalGet(1), add];
  const setg = [v(0), globalSet(1)];
  const fns: Fn[] = [
    { params: manyParams, results: ['v128'], def: { type: 0, export: 'many', body: many } },
    { params: ['v128', 'v128'], results: ['v128', 'i32', 'v128'], def: { type: 0, export: 'three', body: three } },
    { params: ['v128', 'v128'], results: ['v128'], def: { type: 0, export: 'callMany', body: callMany } },
    { params: ['v128', 'v128'], results: ['v128'], def: { type: 0, export: 'callThree', locals: ['v128'], body: callThree } },
    { params: ['v128', 'v128', 'i32'], results: ['v128'], def: { type: 0, export: 'sel', body: sel } },
    { params: ['v128', 'i32'], results: ['v128'], def: { type: 0, export: 'loop', locals: ['v128'], body: loop } },
    { params: ['v128', 'v128'], results: ['v128'], def: { type: 0, export: 'pressure', locals: new Array(25).fill('v128'), body: pressure } },
    { params: [], results: ['v128'], def: { type: 0, export: 'g', body: g } },
    { params: ['v128'], results: [], def: { type: 0, export: 'setg', body: setg } },
  ];
  const globals = [
    { type: 'v128' as TypeName, init: v128const(S.fromLanes('i32x4', [1, 2, 3, 4]) as number[]), export: 'gc' },
    { type: 'v128' as TypeName, mutable: true, init: v128const(S.fromLanes('i32x4', [10, 20, 30, 40]) as number[]), export: 'gm' },
  ];
  // the call_indirect type is many's: type index 0
  const bytes = moduleOf(fns, { globals, table: [0] });
  const byName = new Map(fns.map(f => [f.def.export!, f]));
  const calls: Call[] = [];
  const vs = V128S.slice(0, 12);
  for (let i = 0; i < vs.length; i++) {
    const a = vs[i],
      b = vs[(i + 5) % vs.length];
    calls.push({ field: 'many', args: [...Array.from({ length: 10 }, (_, k) => vs[(i + k) % vs.length]), I32S[i], F64S[i % F64S.length], b] });
    calls.push({ field: 'three', args: [a, b] }, { field: 'callMany', args: [a, b] }, { field: 'callThree', args: [a, b] });
    calls.push({ field: 'sel', args: [a, b, i % 2] }, { field: 'loop', args: [a, i] }, { field: 'pressure', args: [a, b] });
    calls.push({ field: 'g', args: [] }, { field: 'setg', args: [a] }, { field: 'g', args: [] });
  }
  await agree('abi', bytes, byName, calls);
  // the global's value as `get` reads it, and an imported v128 global (the native host's linking)
  await linking(bytes);
});

/** a v128 global exported by one module, imported by another; `get` of exported v128 globals */
async function linking(exporter: Uint8Array) {
  const name = 'linking';
  const dir = join(here, `../out/test-simd-x64-${name}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'exporter.wasm'), exporter);
  const importer = wasm({
    types: [[[], ['v128']]],
    importGlobals: [
      { module: 'M', name: 'gc', type: 'v128' },
      { module: 'M', name: 'gm', type: 'v128', mutable: true },
    ],
    globals: [{ type: 'v128', init: globalGet(0), export: 'copy' }],
    funcs: [{ type: 0, export: 'both', body: [globalGet(0), globalGet(1), simd('i32x4.sub'), globalGet(2), simd('i32x4.add')] }],
  });
  writeFileSync(join(dir, 'importer.wasm'), importer);
  const i32x4 = (...xs: number[]): JsonValue => ({ type: 'v128', lane_type: 'i32', value: xs.map(String) });
  const commands = [
    { type: 'module', line: 1, filename: 'exporter.wasm', name: '$M' },
    { type: 'assert_return', line: 2, action: { type: 'get', field: 'gc' }, expected: [i32x4(1, 2, 3, 4)] },
    { type: 'action', line: 3, action: { type: 'invoke', field: 'setg', args: [i32x4(100, 200, 300, 400)] }, expected: [] },
    { type: 'assert_return', line: 4, action: { type: 'get', field: 'gm' }, expected: [i32x4(100, 200, 300, 400)] },
    { type: 'register', line: 5, name: '$M', as: 'M' },
    { type: 'module', line: 6, filename: 'importer.wasm' },
    // gc - gm + copy(gc) = 2·gc - gm
    { type: 'assert_return', line: 7, action: { type: 'invoke', field: 'both', args: [] }, expected: [i32x4(-98 >>> 0, -196 >>> 0, -294 >>> 0, -392 >>> 0)] },
    { type: 'assert_return', line: 8, action: { type: 'get', field: 'copy' }, expected: [i32x4(1, 2, 3, 4)] },
    { type: 'action', line: 9, action: { type: 'invoke', module: '$M', field: 'setg', args: [i32x4(0, 0, 0, 1)] }, expected: [] },
    { type: 'assert_return', line: 10, action: { type: 'invoke', field: 'both', args: [] }, expected: [i32x4(2, 4, 6, 7)] },
  ];
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ commands }));
  assert.deepEqual(runScript(name, { suite: 'v2', dir }).failures, [], 'interpreter');
  for (const checked of [false, true]) {
    const r = await runScriptNative(name, { suite: 'v2', dir, checked, work: join(dir, checked ? 'checked' : 'plain'), libDir: work, host, verify: true });
    assert.deepEqual(r.failures, []);
    assert.equal(r.passed, 9);
  }
}

test('scalar code is untouched by SIMD: a function without v128 allocates xmm14 and spills 8 bytes; one with v128 does neither', () => {
  // 20 f64 values live at once: spills; then the same with one v128 operation added
  const body = (simdToo: boolean) => {
    const b: number[][] = [];
    for (let k = 0; k < 20; k++) b.push(I.get(0), I.f64bits(k + 0.5), I['f64.mul'], I.set(1 + k));
    b.push(I.get(1));
    for (let k = 1; k < 20; k++) b.push(I.get(1 + k), I['f64.add']);
    if (simdToo) b.push(simd('f64x2.splat'), simd('f64x2.extract_lane', 1));
    return b;
  };
  const mod = (simdToo: boolean) =>
    wasm({ types: [[['f64'], ['f64']]], funcs: [{ type: 0, export: 'f', locals: new Array(20).fill('f64'), body: body(simdToo) }] });
  const scalar = compileWasm(mod(false)).asm,
    vector = compileWasm(mod(true)).asm;
  assert.match(scalar, /xmm14/);
  assert.match(scalar, /movsd QWORD PTR \[rsp/);
  assert.doesNotMatch(vector, /xmm14/);
  assert.match(vector, /movups XMMWORD PTR \[rsp/);
  assert.doesNotMatch(vector, /movsd QWORD PTR \[rsp/);
});
