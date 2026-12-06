// simd-harness.ts — the differential harness of the SIMD tests on RV32 (CTK-009 S3), shared by test/rv32-simd.test.ts
// and CTK-009's mutation script (scripts/06-v128-mutations.ts).
//
// One module has a function per SIMD instruction (per lane index for the lane instructions, per constant count for
// the shifts, per memarg offset for the memory instructions, several shuffle patterns), and every function runs on
// three engines: the interpreter (the reference, S1), the RV32 legalization engine (rv32/engine.ts: the legalized IR on
// the toolkit's interpreter, in strict bounds mode) and the RV32 backend on the emulator (backend/rv32/emu.ts). The
// inputs have lanes that differ from each other (the spec suite's extmul tests have uniform lanes, so it cannot tell the
// high half from the low one), float edge values (NaNs with payloads, ±0, the rounding ties 0.5, 1.5, 2.5, -2.5, values
// out of the integer range), and shift counts far past the lane width. Results must be the same bits, or for float
// arithmetic a quiet NaN where the reference has a NaN; traps must be the same.

import { FD_OPS, SIGS, SIMD } from '../src/opcodes.ts';
import { WASM2 } from '../src/module.ts';
import { Trap, f32bits, f64bits } from '../src/numeric.ts';
import { compile, instantiate } from '../src/runtime.ts';
import type { Instance } from '../src/runtime.ts';
import * as S from '../src/simd.ts';
import type { Shape, V128 } from '../src/simd.ts';
import { compileRv32 } from '../src/rv32/engine.ts';
import { compileRv32Image } from '../src/backend/rv32/compile.ts';
import { EmuRuntime, Trap32 } from '../src/backend/rv32/emu.ts';
import { bitsV128, v128Bits } from '../src/spec/rv32emu.ts';
import { I, simd, uleb, wasm } from './asm.ts';
import type { FuncDef, TypeName } from './asm.ts';

// ------------------------------------------------------------------ inputs
let seed = 0x2545f491;
const rnd = (): number => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed >>> 0;
};
export const f32b = (x: number) => f32bits(Math.fround(x));
const I8 = [0, 1, -1, 127, -128, 2, -2, 64, -64, 100, -100, 7, 8, 15, 16, -127, 126, 0x55, -86, 3, 99];
const I16 = [0, 1, -1, 32767, -32768, 16384, -16384, 255, 256, -256, 0x1234, -0x1234, 100, -100, 7, -32767, 32766, 0x7f, -0x80, 3];
const I32 = [0, 1, -1, 0x7fffffff, -0x80000000, 2, -2, 0x12345678, 0x80000001 | 0, 0xffff, 0x10000, 1000000, -7, 0x7fff8000, 65536 * 65535];
const I64 = [0n, 1n, -1n, (1n << 63n) - 1n, -(1n << 63n), 0xffffffffn, 0x100000000n, -0x100000000n, 0x123456789abcdef0n, -3n, 1n << 62n];
const F32 = [
  0, 0x80000000, f32b(1), f32b(-1), f32b(0.5), f32b(-0.5), f32b(1.5), f32b(-1.5), f32b(2.5), f32b(-2.5), f32b(3.5),
  f32b(0.49999997), 0x7f800000, 0xff800000, 0x7fc00000, 0xffc00000, 0x7fa00000, 0x7f800001, 0xffc12345, 0x7f7fffff,
  0x00800000, 1, 0x80000001, f32b(2 ** 23), f32b(-(2 ** 23)), f32b(2 ** 31), f32b(-(2 ** 31)), f32b(2 ** 32),
  f32b(4294967040), f32b(2147483520), f32b(-0.99999994), f32b(-1.0000001), f32b(3e9), f32b(-3e9), f32b(1e-40), f32b(6.28),
];
const F64 = [
  0n, 0x8000000000000000n, f64bits(1), f64bits(-1), f64bits(0.5), f64bits(-0.5), f64bits(1.5), f64bits(-1.5), f64bits(2.5),
  f64bits(-2.5), f64bits(3.5), f64bits(-0.4), 0x7ff0000000000000n, 0xfff0000000000000n, 0x7ff8000000000000n,
  0xfff8000000000000n, 0x7ff4000000000000n, 0x7ff0000000000001n, 0xfff8000000012345n, 0x7fefffffffffffffn, 1n,
  f64bits(2 ** 31), f64bits(-(2 ** 31)), f64bits(2 ** 31 - 0.5), f64bits(-2147483648.9), f64bits(-2147483649), f64bits(2 ** 32),
  f64bits(2 ** 32 - 0.5), f64bits(-0.9999999), f64bits(1e300), f64bits(-1e-310), f64bits(4503599627370497.5), f64bits(3e38),
  f64bits(1e-50), f64bits(6.28),
];
/** vectors whose lanes are pool values, every lane a different one */
const vectors = (shape: Shape, pool: readonly S.Lane[], count: number, step: number): V128[] =>
  Array.from({ length: count }, (_, j) => S.fromLanes(shape, Array.from({ length: S.LANES[shape] }, (_, i) => pool[(j * step + i * 5) % pool.length])));
const randomV = (): V128 => S.v128(Array.from({ length: 16 }, () => rnd() & 255));
const allLanes = (shape: Shape, x: S.Lane) => S.splat(shape, x);
/** lanes all non-zero but one (for all_true and any_true) */
const oneZero = (shape: Shape, k: number): V128 =>
  S.fromLanes(shape, Array.from({ length: S.LANES[shape] }, (_, i) => (i === k ? (shape === 'i64x2' ? 0n : 0) : shape === 'i64x2' ? BigInt(i + 1) << 33n : 0x80 + i)));
export const V: V128[] = [
  ...vectors('i8x16', I8, 3, 3),
  ...vectors('i16x8', I16, 3, 5),
  ...vectors('i32x4', I32, 3, 4),
  ...vectors('i64x2', I64, 4, 2),
  ...vectors('f32x4', F32, 9, 4),
  ...vectors('f64x2', F64, 18, 2),
  ...Array.from({ length: 6 }, randomV),
  S.V128_ZERO,
  allLanes('i8x16', -1),
  allLanes('i8x16', -128),
  oneZero('i8x16', 5),
  oneZero('i8x16', 15),
  oneZero('i16x8', 3),
  oneZero('i32x4', 2),
  oneZero('i64x2', 1),
];
const SHIFT_COUNTS = [0, 1, 7, 8, 9, 15, 16, 17, 31, 32, 33, 63, 64, 65, 127, -1, 0x7fffffff, -0x80000000];
const SCALARS: Record<string, unknown[]> = { i32: I32, i64: I64, f32: F32, f64: F64 };
const pick = <T>(xs: readonly T[], i: number): T => xs[((i % xs.length) + xs.length) % xs.length];

/** the argument lists of a function: every value of the longest pool, the others paired at two strides */
function inputs(params: readonly TypeName[], shift: boolean): unknown[][] {
  const pools = params.map((t, i) => (t === 'v128' ? V : shift && i === 1 ? SHIFT_COUNTS : SCALARS[t]) as unknown[]);
  if (pools.length === 0) return [[]];
  const n = Math.max(...pools.map(p => p.length));
  const out: unknown[][] = [];
  for (let i = 0; i < n; i++) out.push(pools.map((p, k) => pick(p, i + 7 * k)));
  if (pools.length > 1) for (let i = 0; i < n; i++) out.push(pools.map((p, k) => pick(p, 3 * i + k)));
  return out;
}

// ------------------------------------------------------------------ the module: a function per instruction (variant)
export interface Fn extends FuncDef {
  export: string;
  params: TypeName[];
  results: TypeName[];
  instr: string;
  shift?: boolean;
  /** a memory instruction: called with addresses */
  mem?: 'load' | 'store';
}
const immOf = (name: string) => FD_OPS.find(o => o?.name === name)!.imm;
const gets = (n: number) => Array.from({ length: n }, (_, i) => I.get(i));
const log2 = (n: number) => Math.log2(n);
const SHUFFLES = [
  Array.from({ length: 16 }, (_, i) => i),
  Array.from({ length: 16 }, (_, i) => 31 - i),
  Array.from({ length: 16 }, (_, i) => (i & 1 ? 16 : 0) + (i >> 1)),
  [4, 5, 6, 7, 16, 17, 18, 19, 0, 1, 2, 3, 28, 29, 30, 31],
  [3, 0, 1, 2, 7, 4, 5, 6, 11, 8, 9, 10, 15, 12, 13, 14],
  Array.from({ length: 16 }, () => rnd() % 32),
  Array.from({ length: 16 }, () => rnd() % 32),
];

export const fns: Fn[] = [];
const types: [TypeName[], TypeName[]][] = [];
function add(f: Omit<Fn, 'type'>): void {
  const key = JSON.stringify([f.params, f.results]);
  let t = types.findIndex(x => JSON.stringify(x) === key);
  if (t < 0) t = types.push([f.params, f.results]) - 1;
  fns.push({ ...f, type: t });
}
for (const [name, ins] of SIMD) {
  const sig = SIGS.get(name)!;
  const params = sig.params as TypeName[],
    results = sig.results as TypeName[];
  const imm = immOf(name);
  const base = { params, results, instr: name };
  if (imm === 'memarg' || imm === 'memarg_lane') {
    const align = log2(ins.bytes!);
    const mem = ins.kind === 'v128.store' || ins.kind === 'v128.store_lane' ? 'store' : 'load';
    const lanesTo = imm === 'memarg_lane' ? [0, ins.lanes! - 1] : [null];
    for (const offset of [0, 3])
      for (const l of lanesTo)
        add({ ...base, mem, export: `${name}/o${offset}${l === null ? '' : `/l${l}`}`, body: [...gets(params.length), simd(name, align, ...uleb(offset), ...(l === null ? [] : [l]))] });
  } else if (name === 'v128.const') {
    V.slice(0, 40).forEach((v, k) => add({ ...base, export: `${name}/${k}`, body: [simd(name, ...v)] }));
  } else if (imm === 'lane') {
    for (let l = 0; l < ins.lanes!; l++) add({ ...base, export: `${name}/${l}`, body: [...gets(params.length), simd(name, l)] });
  } else if (imm === 'shuffle') {
    SHUFFLES.forEach((s, k) => add({ ...base, export: `${name}/${k}`, body: [...gets(2), simd(name, ...s)] }));
  } else {
    const shift = ins.kind === 'v128.shift';
    add({ ...base, shift, export: name, body: [...gets(params.length), simd(name)] });
    // shifts by a constant count (immediates in the lowering)
    if (shift)
      for (const k of SHIFT_COUNTS)
        add({ params: ['v128'], results, instr: name, export: `${name}/k${k}`, body: [I.get(0), I.i32(k), simd(name)] });
  }
}
// memory access from the host: put32 and get32 (the same on every engine)
add({ params: ['i32', 'i32'], results: [], instr: 'put32', export: 'put32', body: [I.get(0), I.get(1), I.store()] });
add({ params: ['i32'], results: ['i32'], instr: 'get32', export: 'get32', body: [I.get(0), I.load()] });
export const MODULE = wasm({ types, funcs: fns, memory: 1 });

// ------------------------------------------------------------------ the engines
export type Outcome = { value: bigint[] } | { trap: string };
export interface Engine {
  name: string;
  call(f: Fn | string, args: unknown[]): Outcome;
}
/** a Wasm value (the interpreter's representation) as bits, as the emulator runtime has them */
function bitsOf(t: string, x: unknown): bigint {
  switch (t) {
    case 'v128':
      return v128Bits(x as V128);
    case 'i32':
    case 'f32':
      return BigInt((x as number) >>> 0);
    case 'i64':
    case 'f64':
      return BigInt.asUintN(64, x as bigint);
  }
  throw new Error(`no bits of ${t}`);
}
const sigOf = (f: Fn | string) => (typeof f === 'string' ? fns.find(g => g.export === f)! : f);
export function wasmEngine(name: string, inst: Instance): Engine {
  return {
    name,
    call(f, args) {
      const g = sigOf(f);
      try {
        const r = inst.invoke(g.export, args);
        return { value: r.map((x, i) => bitsOf(g.results[i], x)) };
      } catch (e) {
        // anything else than a trap (strict bounds mode's error for an access no check covered, a bug) is an outcome
        // the reference never has, so it fails the comparison with its message
        return { trap: e instanceof Trap ? e.message : `error: ${(e as Error).message}` };
      }
    },
  };
}
export function emuEngine(bytes: Uint8Array): Engine {
  const rt = new EmuRuntime();
  const inst = rt.instantiate(compileRv32Image(bytes).image, () => undefined);
  return {
    name: 'rv32 emulator',
    call(f, args) {
      const g = sigOf(f);
      const e = inst.exports.get(g.export);
      if (!e || e.kind !== 'func') throw new Error(`no exported function ${g.export}`);
      try {
        return { value: rt.call(e.value as number, args.map((x, i) => bitsOf(g.params[i], x))) };
      } catch (err) {
        return { trap: err instanceof Trap32 ? err.message : `error: ${(err as Error).message}` };
      }
    },
  };
}
/** the three engines on a module: the reference first (compiled now, so with the passes as they are now) */
export const makeEngines = (bytes: Uint8Array = MODULE): Engine[] => [
  wasmEngine('interpreter', instantiate(compile(bytes, WASM2))),
  wasmEngine('rv32 legalization', instantiate(compileRv32(bytes, WASM2))),
  emuEngine(bytes),
];

// ------------------------------------------------------------------ comparison
/** float lanes made by arithmetic: a NaN may be another quiet NaN than the reference's (Wasm allows several) */
const NAN_FREE = /^(f32x4|f64x2)\.(add|sub|mul|div|min|max|sqrt|ceil|floor|trunc|nearest|demote_f64x2_zero|promote_low_f32x4)$/;
function sameResult(instr: string, t: string, want: bigint, got: bigint): boolean {
  if (want === got) return true;
  if (t !== 'v128' || !NAN_FREE.test(instr)) return false;
  const wide = instr.startsWith('f64x2') || instr === 'f64x2.promote_low_f32x4';
  const shape: Shape = instr === 'f32x4.demote_f64x2_zero' ? 'f32x4' : wide ? 'f64x2' : 'f32x4';
  const a = S.lanes(bitsV128(want), shape, false),
    b = S.lanes(bitsV128(got), shape, false);
  return a.every((x, i) => {
    if (x === b[i]) return true;
    if (shape === 'f32x4') {
      const p = x as number,
        q = b[i] as number;
      return (p & 0x7fffffff) > 0x7f800000 && (q & 0x7fffffff) > 0x7f800000 && (q & 0x00400000) !== 0;
    }
    const p = x as bigint,
      q = b[i] as bigint;
    const nan = (y: bigint) => (y & 0x7fffffffffffffffn) > 0x7ff0000000000000n;
    return nan(p) && nan(q) && (q & 0x0008000000000000n) !== 0n;
  });
}
const show = (o: Outcome) => ('trap' in o ? `trap "${o.trap}"` : `[${o.value.map(x => `0x${x.toString(16)}`).join(', ')}]`);
const showArgs = (f: Fn, args: unknown[]) =>
  args.map((x, i) => (f.params[i] === 'v128' ? S.formatV128(x as V128) : `${f.params[i]}:${String(x)}`)).join('; ');

/** f(args) on every engine, compared with the reference (es[0]); returns its outcome and what differs */
export function compare(es: Engine[], f: Fn, args: unknown[]): { want: Outcome; failures: string[] } {
  const [ref, ...others] = es;
  const want = ref.call(f, args);
  const failures: string[] = [];
  for (const e of others) {
    const got = e.call(f, args);
    const same =
      'trap' in want
        ? 'trap' in got && got.trap === want.trap
        : 'value' in got && got.value.length === want.value.length && want.value.every((w, i) => sameResult(f.instr, f.results[i], w, got.value[i]));
    if (!same) failures.push(`${e.name}: ${f.export}(${showArgs(f, args)}) = ${show(got)}, expected ${show(want)}`);
  }
  return { want, failures };
}

export interface Sweep {
  calls: number;
  traps: number;
  failures: string[];
}

/** every function that is not a memory access, on every input (`only`: the functions of these instructions) */
export function sweepValues(es: Engine[], only?: ReadonlySet<string>): Sweep {
  const r: Sweep = { calls: 0, traps: 0, failures: [] };
  for (const f of fns) {
    if (f.mem || f.instr === 'put32' || f.instr === 'get32' || (only && !only.has(f.instr))) continue;
    for (const args of inputs(f.params, !!f.shift)) {
      const { want, failures } = compare(es, f, args);
      r.calls++;
      if ('trap' in want) r.traps++;
      r.failures.push(...failures);
    }
  }
  return r;
}

/**
 * every memory access at addresses at both ends of memory (and past it); after each, the bytes around the address
 * must be the same on every engine, and after a trap what they were before (a trapping store writes nothing)
 */
export function sweepMemory(es: Engine[], only?: ReadonlySet<string>): Sweep {
  const r: Sweep = { calls: 0, traps: 0, failures: [] };
  const put = (a: number, x: number) => es.forEach(e => e.call('put32', [a, x]));
  // a pattern in the first 256 bytes and the last 64
  for (let a = 0; a < 256; a += 4) put(a, (0x01020304 * (a + 1)) | 0);
  for (let a = 65536 - 64; a < 65536; a += 4) put(a, (0x9e3779b9 * (a + 7)) | 0);
  const window = (a: number): number[] => {
    const lo = Math.max(0, (a - 8) & ~3),
      hi = Math.min(65532, ((a + 24) & ~3) >>> 0);
    const out: number[] = [];
    for (let x = lo; x <= hi && a < 65536 + 16; x += 4) out.push(x);
    return out;
  };
  const ADDRS = [0, 1, 3, 13, 100, 65536 - 16, 65536 - 15, 65536 - 12, 65536 - 9, 65536 - 8, 65536 - 5, 65536 - 4, 65536 - 2, 65536 - 1, 65536, -1];
  for (const f of fns) {
    if (!f.mem || (only && !only.has(f.instr))) continue;
    for (const [k, a] of ADDRS.entries()) {
      const args: unknown[] = f.params.length === 1 ? [a] : [a, V[(k * 5 + 1) % V.length]];
      const at = window(a >>> 0);
      const before = at.map(x => es.map(e => show(e.call('get32', [x]))));
      const { want, failures } = compare(es, f, args);
      r.calls++;
      r.failures.push(...failures);
      if ('trap' in want) r.traps++;
      at.forEach((x, i) => {
        const now = es.map(e => show(e.call('get32', [x])));
        now.forEach((m, j) => {
          if (m !== now[0]) r.failures.push(`${es[j].name}: after ${f.export}(${a}), memory at ${x} is ${m}, expected ${now[0]}`);
          if ('trap' in want && m !== before[i][j]) r.failures.push(`${es[j].name}: ${f.export}(${a}) trapped but changed memory at ${x}`);
        });
      });
    }
  }
  return r;
}

