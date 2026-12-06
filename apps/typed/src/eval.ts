// eval.ts — the meaning of a Typed program: memory images for typed arguments, deterministic cases, and the
// evaluator, which is the toolkit's `module.run` over the `typed` IR's eval lambdas (ir.ts) with a context that holds
// the running call's locals, guest memory, frame arrays and the step limit. Every pipeline and the RV32 image are
// checked against it: `agrees` is the verdict for one case.
//
// A port of the workbench's src/typed/evaluate.ts (Memory, casesFrom with its xorshift32 generator, evaluate,
// agrees), so the cases are the workbench's cases.

import { Trap, metaOf, type FnMeta, type ModuleMeta, type RunContext, type TypedModule } from './ir.ts';
import { toBits } from './f32.ts';

/** The workbench's generator (xorshift32): its seeds give its cases. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

export interface MemoryItem {
  readonly kind: 'buffer' | 'record';
  readonly name: string;
  readonly at: number;
  readonly length?: number;
  readonly words?: number;
}

/** Guest memory for one call: buffers (a u32 length, then u16 cells) and records (one word per field), from 1024. */
export class Memory {
  bytes: Uint8Array;
  view: DataView;
  top = 1024;
  readonly items: MemoryItem[] = [];
  constructor(size = 4096) {
    this.bytes = new Uint8Array(size);
    this.view = new DataView(this.bytes.buffer);
  }
  alloc(n: number): number {
    const at = this.top;
    this.top = (this.top + n + 15) & ~15;
    if (this.top > this.bytes.length) this.grow(this.top + 1024);
    return at;
  }
  grow(n: number): void {
    const b = new Uint8Array(Math.ceil(n / 4096) * 4096);
    b.set(this.bytes);
    this.bytes = b;
    this.view = new DataView(b.buffer);
  }
  buffer(cells: readonly number[], name: string): number {
    const at = this.alloc(4 + 2 * Math.max(1, cells.length));
    this.view.setUint32(at, cells.length, true);
    cells.forEach((c, i) => this.view.setUint16(at + 4 + 2 * i, c & 65535, true));
    this.items.push({ kind: 'buffer', name, at, length: cells.length });
    return at;
  }
  string(text: string, name: string): number {
    return this.buffer(
      Array.from(text, ch => ch.charCodeAt(0)),
      name,
    );
  }
  record(words: readonly number[], name: string): number {
    const at = this.alloc(4 * Math.max(1, words.length));
    words.forEach((w, i) => this.view.setInt32(at + 4 * i, w | 0, true));
    this.items.push({ kind: 'record', name, at, words: words.length });
    return at;
  }
  image(): Uint8Array {
    return this.bytes.slice(0, Math.max(this.top, 1024));
  }
}

/** a buffer's cells (at most 256) */
export function readBuffer(bytes: Uint8Array, at: number): number[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = v.getUint32(at, true),
    out: number[] = [];
  for (let i = 0; i < Math.min(n, 256); i++) out.push(v.getUint16(at + 4 + 2 * i, true));
  return out;
}

/**
 * An input specification per parameter: `[lo, hi]` for i32, `{ buffer: [minLen, maxLen], cell: [lo, hi] }`,
 * `{ cells: [...] }`, `{ string: 'text' }`, `{ bool: true }`, `{ record: { field: spec } }`, `{ oneOf: [...] }`, or a
 * fixed number. For an f32: a number, `[lo, hi]` (uniform), `{ bits }` or `{ oneOf: [...] }`; a buffer of f32s:
 * `{ floats: [minLen, maxLen], range: [lo, hi] }`. Unspecified parameters get defaults by type.
 */
export type InputSpec = number | readonly [number, number] | Readonly<Record<string, unknown>>;
export type FunctionInputs = Readonly<Record<string, InputSpec>>;
export type ProgramInputs = Readonly<Record<string, FunctionInputs>>;

interface Tables {
  records: ModuleMeta['records'];
  enums: ModuleMeta['enums'];
}

function makeValue(spec: any, type: string, mem: Memory, rnd: () => number, fe: Tables, name: string): number {
  const between = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  if (type === 'f32') return makeF32(spec, rnd);
  if (typeof spec === 'number') return spec | 0;
  if (Array.isArray(spec)) return between(spec[0], spec[1]) | 0;
  if (spec && spec.cells) return mem.buffer(spec.cells, name);
  if (spec && spec.string !== undefined) return mem.string(spec.string, name);
  if (spec && spec.buffer) {
    const [a, b] = spec.buffer,
      [c0, c1] = spec.cell || [0, 255];
    const len = between(a, b);
    return mem.buffer(
      Array.from({ length: len }, () => between(c0, c1)),
      name,
    );
  }
  if (spec && spec.floats) {
    // a buffer of f32s as Typed reads them (getF32(i): UTF-16 units 2i and 2i + 1, the f32 at byte 4 + 4i)
    const [a, b] = spec.floats,
      len = between(a, b),
      cells: number[] = [];
    for (let i = 0; i < len; i++) {
      const bits = makeF32(spec.range ?? undefined, rnd);
      cells.push(bits & 65535, (bits >>> 16) & 65535);
    }
    return mem.buffer(cells, name);
  }
  if (spec && spec.bool) return rnd() < 0.5 ? 0 : 1;
  if (spec && spec.record) {
    const layout = fe.records[type] || {};
    const words = Object.entries(layout).map(([field, f]) =>
      makeValue(spec.record[field] ?? [-50, 50], f.type, mem, rnd, fe, name + '.' + field),
    );
    return mem.record(words, name);
  }
  if (spec && spec.oneOf) return spec.oneOf[Math.floor(rnd() * spec.oneOf.length)] | 0;
  if (type === 'bool') return rnd() < 0.5 ? 0 : 1;
  if (type === 'buffer') return makeValue({ buffer: [0, 40] }, type, mem, rnd, fe, name);
  if (type === 'string') return makeValue({ buffer: [0, 24], cell: [32, 126] }, type, mem, rnd, fe, name);
  if (fe.records[type]) return makeValue({ record: {} }, type, mem, rnd, fe, name);
  if (fe.enums[type]) {
    const vals = Object.values(fe.enums[type]);
    return vals[Math.floor(rnd() * vals.length)];
  }
  const r = rnd(),
    edges = [0, 1, -1, 2147483647, -2147483648, 65535, 65536];
  return r < 0.72
    ? between(-20, 60)
    : r < 0.92
      ? between(-1000, 1000)
      : r < 0.97
        ? edges[Math.floor(rnd() * edges.length)]
        : between(-2147483648, 2147483647);
}

/**
 * Edge values of f32, as bits, most telling first: NaN, +-inf, +-0, +-1, the smallest subnormal, the largest finite,
 * the smallest normal, 0.5, 2^24, +-2^31 (the saturation bounds of f2i), and the negative smallest subnormal.
 */
export const F32_EDGES: readonly number[] = [
  0x7fc00000, 0x7f800000, -0x800000, -0x80000000, 0, 0x3f800000, -0x40800000, 1, 0x7f7fffff, 0x00800000, 0x3f000000,
  0x4b800000, 0x4f000000, -0x31000000, -0x7fffffff,
];
function makeF32(spec: any, rnd: () => number): number {
  if (typeof spec === 'number') return toBits(spec);
  if (Array.isArray(spec)) return toBits(spec[0] + rnd() * (spec[1] - spec[0]));
  if (spec && spec.bits !== undefined) return spec.bits | 0;
  if (spec && spec.oneOf) return toBits(spec.oneOf[Math.floor(rnd() * spec.oneOf.length)]);
  const r = rnd();
  return r < 0.55
    ? toBits(-4 + 8 * rnd())
    : r < 0.75
      ? toBits(-1000 + 2000 * rnd())
      : r < 0.9
        ? toBits(rnd())
        : r < 0.97
          ? F32_EDGES[Math.floor(rnd() * F32_EDGES.length)]
          : (rnd() * 4294967296) | 0;
}

export interface Case {
  readonly fn: string;
  readonly n: number;
  readonly args: readonly number[];
  readonly memory: Uint8Array;
  readonly items: readonly MemoryItem[];
}

const tables = (mod: TypedModule): Tables => {
  const m = mod.meta as ModuleMeta;
  return { records: m.records ?? {}, enums: m.enums ?? {} };
};

/** `count` cases for one function, deterministic in `seed` (the workbench's casesFrom). */
export function casesFrom(
  mod: TypedModule,
  fname: string,
  { count = 50, seed = 7, inputs = undefined as FunctionInputs | undefined } = {},
): Case[] {
  const f = mod.fn(fname),
    { sig, locals } = metaOf(f),
    fe = tables(mod),
    out: Case[] = [],
    rnd = rng(seed);
  const spec: FunctionInputs = inputs ?? (mod.meta.inputs as ProgramInputs | undefined)?.[fname] ?? {};
  // the first quarter of the cases (at most one per edge value) give each unspecified f32 parameter an edge value:
  // parameter i of case k takes edge (k + i), so every edge meets every parameter and NaN meets ordinary values
  const edges = sig.params.includes('f32') ? Math.min(F32_EDGES.length, Math.floor(count / 4)) : 0;
  for (let k = 0; k < count; k++) {
    const mem = new Memory();
    const args = sig.params.map((t, i) =>
      t === 'f32' && k < edges && spec[locals[i].name] === undefined
        ? F32_EDGES[(k + i) % F32_EDGES.length]
        : makeValue(spec[locals[i].name], t, mem, rnd, fe, locals[i].name),
    );
    out.push({ fn: fname, n: k, args, memory: mem.image(), items: mem.items.slice() });
  }
  return out;
}

/** One concrete call: `{ name: number | {cells} | {buffer} | {string} }`. */
export function benchCase(mod: TypedModule, fname: string, bench: Readonly<Record<string, unknown>> = {}): Case {
  const f = mod.fn(fname),
    { sig, locals } = metaOf(f),
    mem = new Memory(),
    rnd = rng(1);
  const args = sig.params.map((t, i) => makeValue(bench[locals[i].name] ?? 0, t, mem, rnd, tables(mod), locals[i].name));
  return { fn: fname, n: 0, args, memory: mem.image(), items: mem.items.slice() };
}

export interface RunResult {
  readonly engine: string;
  /** false, or why it trapped (`step limit …` when it ran out of steps) */
  readonly trap: string | false;
  /** the result: an i32 (an f32's bits), or the leaves of a value-record result */
  readonly result?: number | readonly number[];
  readonly limit: boolean;
  /** a calling-convention violation the emulator detected (never agrees) */
  readonly fault?: boolean;
  readonly steps: number;
  readonly unit: string;
  /** guest memory after the call */
  readonly bytes: Uint8Array;
}

/** The stack area above guest memory for frame arrays, in programs that have them (as the target has). */
export const STACK_BYTES = 65536;

/** whether any function of the program has frame arrays */
export const hasFrames = (mod: TypedModule): boolean => mod.fns.some(f => !!metaOf(f).sig.arrayBytes);

/**
 * Run `fname(args)` over a copy of `memBytes`, at most `limit` statements (default 2e5). Traps (a failed check, a
 * division by zero, `unreachable`, the step limit) are results, not exceptions.
 */
export function evaluate(
  mod: TypedModule,
  fname: string,
  args: readonly number[],
  memBytes: Uint8Array,
  opts: { limit?: number; fuel?: number; engine?: string } = {},
): RunResult {
  const limit = opts.limit ?? 2e5,
    engine = opts.engine ?? 'evaluator';
  const frames = hasFrames(mod);
  const size = frames ? (memBytes.length + STACK_BYTES + 15) & -16 : memBytes.length;
  const bytes = new Uint8Array(size);
  bytes.set(memBytes);
  let sp = size,
    depth = 0;
  const ctx: RunContext = {
    L: new Int32Array(0),
    mem: new DataView(bytes.buffer),
    bytes,
    frame: 0,
    results: [],
    steps: 0,
    limit,
    fuel: opts.fuel ?? Infinity,
    call(callee: string, argv: readonly number[]) {
      if (depth >= 64) throw new Trap('call depth');
      const f = mod.fn(callee);
      const m: FnMeta = metaOf(f);
      const L = new Int32Array(m.locals.length);
      argv.forEach((a, i) => (L[i] = a));
      const saved = { L: ctx.L, frame: ctx.frame, results: ctx.results, sp };
      if (m.sig.arrayBytes) {
        sp = (sp - m.sig.arrayBytes) & -16;
        if (sp < memBytes.length) throw new Trap('stack overflow');
        ctx.frame = sp;
      } else ctx.frame = 0;
      ctx.L = L;
      ctx.results = [];
      depth++;
      try {
        return mod.run(callee, [], ctx);
      } finally {
        depth--;
        ctx.L = saved.L;
        ctx.frame = saved.frame;
        ctx.results = saved.results;
        sp = saved.sp;
      }
    },
  };
  const image = () => (size === memBytes.length ? bytes : bytes.slice(0, memBytes.length));
  try {
    const result = ctx.call(fname, args);
    return { engine, trap: false, result, limit: false, steps: ctx.steps, unit: 'statements', bytes: image() };
  } catch (e) {
    if (e instanceof Trap)
      return { engine, trap: e.trap, limit: e.limit, steps: ctx.steps, unit: 'statements', bytes: image() };
    // a machine IR counts no statements: the toolkit's fuel (values per call) is its limit
    if (e instanceof Error && /out of fuel/.test(e.message))
      return { engine, trap: 'fuel', limit: true, steps: ctx.steps, unit: 'statements', bytes: image() };
    throw e;
  }
}

export const outcome = (r: RunResult): number | readonly number[] | 'trap' => (r.trap ? 'trap' : r.result!);
const sameResult = (a: RunResult['result'], b: RunResult['result']): boolean =>
  typeof a === 'number' || typeof b === 'number' || a === undefined || b === undefined
    ? a === b
    : a.length === b.length && a.every((x, i) => x === b[i]);
const sameBytes = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/**
 * The verdict for one case: `expected` is the meaning, `got` the run under test. A fault never agrees; a trap agrees
 * with any trap; otherwise the results and the memory both wrote must match.
 */
export function agrees(expected: RunResult, got: RunResult): boolean {
  if (got.fault) return false;
  if (expected.trap) return !!got.trap;
  if (got.trap || !sameResult(got.result, expected.result)) return false;
  const n = Math.min(expected.bytes.length, got.bytes.length);
  return sameBytes(got.bytes.subarray(0, expected.bytes.length), expected.bytes.subarray(0, n));
}

/** the functions cases are made for: the program's entries, or every function */
export const caseRoots = (mod: TypedModule): string[] =>
  (mod.meta.entries as string[] | undefined) ?? mod.fns.map(f => f.name);

/** FNV-1a over a run's outcome (result and memory), for fixtures */
export function digest(r: RunResult): string {
  let h = 2166136261;
  const mix = (x: number) => {
    h ^= x & 255;
    h = Math.imul(h, 16777619);
  };
  const text = r.trap ? 'trap' : JSON.stringify(r.result);
  for (let i = 0; i < text.length; i++) mix(text.charCodeAt(i));
  if (!r.trap) for (const b of r.bytes) mix(b);
  return (h >>> 0).toString(16).padStart(8, '0');
}
