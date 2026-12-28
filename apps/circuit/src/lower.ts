// lower.ts — CK to Mid, and Mid to WebAssembly through ctk's
// backend. The same emitter writes scalar code and SIMD: it is
// parameterized by an arithmetic (one f64, two f64 lanes, or four
// f32 lanes), and everything else, the loops and the placement of
// values in them, is shared.
//
//   run(n) → tries   time kernels: n steps of every lane's copy of
//                    the circuit, from `in` to `out`
//   run(n)           plane kernels: H at n points s
//
// The loop nest is the levels of levels.ts: knob values once per
// call, then per point, then Newton's loop, then what follows from
// its answer. State and guesses travel around the loop as block
// parameters, which the engine keeps in registers, and return to
// memory at the end of the call.
//
// Memory: knobs, state, guesses, then one buffer of `block` numbers
// per input and per output. With `lanes` copies, the numbers of
// copy j sit at index j within each group. The module imports
// nothing.

import { tk } from '@go-go-golems/compiler-toolkit';

import {
  mid, MidControl, verifyMid, splat,
} from '@go-go-golems/ctk-mid';

import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import * as alg from './algebra.ts';
import type { Algebra } from './algebra.ts';
import type { Kernel } from './kernel.ts';
import { rootsOf } from './kernel.ts';
import type { Plan } from './levels.ts';
import { plan } from './levels.ts';
import { ORIGINS } from './ir.ts';
import type { V } from './ir.ts';

type M = any;
export type LaneShape = 'f64' | 'f64x2' | 'f32x4';
export interface LowerOptions {
  shape?: LaneShape;
  /**
   * what the lanes of a SIMD kernel hold: 'copies' of the circuit
   * with their own knobs, or successive 'points'
   */
  pack?: 'copies' | 'points';
  /** points per call at most */
  block?: number;
  optimizeMid?: boolean;
}
export const MAX_TRIES = 80;

export interface Layout {
  size: 4 | 8;
  lanes: number;
  pack: 'copies' | 'points';
  block: number;
  knobs: number;
  state: number;
  guess: number;
  /** byte offsets, one per input or output */
  in: number[];
  out: number[];
  pages: number;
}
export interface Lowered {
  layout: Layout;
  plan: Plan;
  wasm: Uint8Array;
  midText: string;
  midBefore: number;
  midAfter: number;
  ms: { lower: number; midOpt: number; wasm: number };
}

/** what the emitter needs from an arithmetic beyond algebra.ts */
interface Lanes extends Algebra<M> {
  type: 'f64' | 'v128';
  bool(x: boolean): M;
  neg(a: M): M;
  abs(a: M): M;
  sqrt(a: M): M;
  ceil(a: M): M;
  trunc(a: M): M;
  cmp(op: 'lt' | 'le' | 'eq', a: M, b: M): M;
  and(a: M, b: M): M;
  or(a: M, b: M): M;
  not(a: M): M;
  select(c: M, a: M, b: M): M;
  /** an i32: whether c holds in every lane */
  all(c: M): M;
  load(at: M, offset: number): M;
  /** one number for every lane */
  loadAll(at: M, offset: number): M;
  store(at: M, v: M, offset: number): void;
}

const bits = (x: number): bigint => {
  const d = new DataView(new ArrayBuffer(8));
  d.setFloat64(0, x);
  return d.getBigUint64(0);
};

const bits32 = (x: number): number => {
  const d = new DataView(new ArrayBuffer(4));
  d.setFloat32(0, x);
  return d.getUint32(0);
};

const MAGIC = 6755399441055744;

// 1.5 · 2^52 puts an integer in a double's low bits; 2^52 reads it
// back
const TWO52 = 4503599627370496;

function scalar(b: M): Lanes {
  const k = (x: number): M => b['f64.const']({ bits: bits(x) });
  const i64 = (x: bigint): M => b['i64.const'](x);
  const asI = (a: M): M => b['i64.reinterpret_f64'](a);
  const asF = (a: M): M => b['f64.reinterpret_i64'](a);
  const two =
    (op: string) =>
    (a: M, c: M): M =>
      b[`f64.${op}`](a, c);
  const one =
    (op: string) =>
    (a: M): M =>
      b[`f64.${op}`](a);
  return {
    type: 'f64', k,
    bool: (x) => b['i32.const'](x ? 1 : 0),
    add: two('add'),
    sub: two('sub'),
    mul: two('mul'),
    div: two('div'),
    min: two('min'),
    max: two('max'),
    neg: one('neg'),
    abs: one('abs'),
    sqrt: one('sqrt'),
    floor: one('floor'),
    ceil: one('ceil'),
    trunc: one('trunc'),
    nearest: one('nearest'),
    pow2: (a) =>
      asF(
        b['i64.shl'](
          b['i64.add'](asI(b['f64.add'](a, k(MAGIC))), i64(1023n)),
          i64(52n)
        )
      ),
    exponent: (a) =>
      b['f64.sub'](
        asF(
          b['i64.or'](
            b['i64.shr_u'](asI(a), i64(52n)),
            i64(bits(TWO52))
          )
        ),
        k(TWO52 + 1023)
      ),
    significand: (a) =>
      asF(
        b['i64.or'](
          b['i64.and'](asI(a), i64(0xfffffffffffffn)),
          i64(1023n << 52n)
        )
      ),
    ifLess: (a, c, x, y) => b.select(x, y, b['f64.lt'](a, c)),
    cmp: (op, a, c) => b[`f64.${op}`](a, c),
    and: (a, c) => b['i32.and'](a, c),
    or: (a, c) => b['i32.or'](a, c),
    not: (a) => b['i32.eqz'](a),
    select: (c, x, y) => b.select(x, y, c),
    all: (c) => c,
    load: (at, offset) => b['f64.load'](at, { offset, align: 3 }),
    loadAll: (at, offset) =>
      b['f64.load'](at, { offset, align: 3 }),
    store: (at, v, offset) => {
      b['f64.store'](at, v, { offset, align: 3 });
    },
  };
}

function simd(b: M, shape: 'f64x2' | 'f32x4'): Lanes {
  const wide = shape === 'f64x2';
  const ints = wide ? 'i64x2' : 'i32x4';
  const none = (what: string) => (): M => {
    throw new Error(`${what} has no ${shape} form here: use f64x2`);
  };
  const k = (x: number): M =>
    b['v128.const']({
      value: splat(shape, wide ? bits(x) : bits32(x)),
    });
  const ik = (x: bigint): M =>
    b['v128.const']({ value: splat('i64x2', x) });
  const two =
    (op: string, s: string = shape) =>
    (a: M, c: M): M =>
      b['v128.binop'](a, c, { shape: s, operation: op });
  const one =
    (op: string) =>
    (a: M): M =>
      b['v128.unop'](a, { shape, operation: op });
  const shift =
    (op: string) =>
    (a: M, n: number): M =>
      b['v128.shift'](a, b['i32.const'](n), {
        shape: 'i64x2', operation: op,
      });
  const add = two('add');
  const sub = two('sub');
  const and = two('and', 'v128');
  const or = two('or', 'v128');
  const cmp = (op: string, a: M, c: M): M =>
    b['v128.compare'](a, c, { shape, operation: op });
  const select = (c: M, x: M, y: M): M =>
    b['v128.bitselect'](x, y, c);
  return {
    type: 'v128', k,
    bool: (x) =>
      b['v128.const']({
        value: splat(ints, wide ? (x ? -1n : 0n) : x ? -1 : 0),
      }),
    add, sub,
    mul: two('mul'),
    div: two('div'),
    min: two('min'),
    max: two('max'),
    neg: one('neg'),
    abs: one('abs'),
    sqrt: one('sqrt'),
    floor: one('floor'),
    ceil: one('ceil'),
    trunc: one('trunc'),
    nearest: one('nearest'),
    pow2: wide
      ? (a) =>
          shift('shl')(
            b['v128.binop'](add(a, k(MAGIC)), ik(1023n), {
              shape: 'i64x2', operation: 'add',
            }),
            52
          )
      : none('exp'),
    exponent: wide
      ? (a) =>
          sub(
            or(shift('shr_u')(a, 52), ik(bits(TWO52))),
            k(TWO52 + 1023)
          )
      : none('log'),
    significand: wide
      ? (a) => or(and(a, ik(0xfffffffffffffn)), ik(1023n << 52n))
      : none('log'),
    ifLess: (a, c, x, y) => select(cmp('lt', a, c), x, y),
    cmp, and, or,
    not: (a) =>
      b['v128.unop'](a, { shape: 'v128', operation: 'not' }),
    select,
    all: (c) =>
      b['v128.test'](c, { shape: ints, operation: 'all_true' }),
    load: (at, offset) =>
      b['v128.load'](at, { offset, align: wide ? 3 : 2 }),
    loadAll: (at, offset) =>
      b['v128.load_splat'](at, {
        shape: ints, offset,
        align: wide ? 3 : 2,
      }),
    store: (at, v, offset) => {
      b['v128.store'](at, v, { offset, align: wide ? 3 : 2 });
    },
  };
}

export function layoutFor(k: Kernel, o: LowerOptions = {}): Layout {
  const shape = o.shape ?? 'f64';
  const size = shape === 'f32x4' ? 4 : 8;
  const lanes = shape === 'f64' ? 1 : shape === 'f64x2' ? 2 : 4;
  const pack = o.pack ?? 'copies';
  const block = o.block ?? 1024;
  const copies = pack === 'copies' ? lanes : 1;
  const s = k.shape;
  let at = 0;
  const take = (n: number) => {
    const here = at;
    at = Math.ceil((at + n * size) / 16) * 16;
    return here;
  };
  const knobs = take(s.knobs.length * copies);
  const state = take(s.state.length * copies);
  const guess = take(s.guess.length * copies);
  const inputs = s.kind === 'plane' ? 2 : s.inputs.length;
  const ins = Array.from({ length: inputs }, () => take(block));
  const outs = s.outputs.map(() => take(block * copies));
  return {
    size, lanes, pack, block, knobs, state, guess, in: ins,
    out: outs,
    pages: Math.max(1, Math.ceil(at / 65536)),
  };
}

export function lower(k: Kernel, o: LowerOptions = {}): Lowered {
  if (o.pack === "points" && (k.shape.state.length || k.shape.guess.length))
    throw Error("point packing requires independent samples");
  const t0 = performance.now();
  const L = layoutFor(k, o);
  const p = plan(k);
  const shape = o.shape ?? 'f64';
  const m = mid.program({
    mems: [{ limits: { min: L.pages, max: L.pages } }],
    exports: [{ name: 'memory', kind: 'memory', index: 0 }],
  });
  const h = m.declare('run', ['i32'], ['i32']);
  m.define(h, (b: M, n: M) =>
    emit(
      b,
      n,
      k,
      p,
      L,
      shape === 'f64' ? scalar(b) : simd(b, shape)
    )
  );
  m.exportFunction('run', h);
  const program = m.finish();
  const size = () =>
    program.ir.fns.reduce(
      (s: number, f: any) => s + f.values().length,
      0
    );
  program.ir.apply(tk.std.verifySSA);
  program.ir.apply(verifyMid);
  const midBefore = size();
  const t1 = performance.now();
  if (o.optimizeMid !== false) mid.standard.run(program.ir, {});
  program.ir.apply(verifyMid);
  const t2 = performance.now();
  const midText = String(program.ir.fn('run'));
  const wasm = wasmBinary(program);
  const t3 = performance.now();
  return {
    layout: L, plan: p, wasm, midText, midBefore,
    midAfter: size(),
    ms: { lower: t1 - t0, midOpt: t2 - t1, wasm: t3 - t2 },
  };
}

// CK arithmetic is independent of where a caller gets its inputs.
function emitLevels(
  p: Plan,
  A: Lanes,
  low: Map<V, M>,
  leaf: (v: V) => M
): (level: number) => void {
  const one = (v: V): M => {
    if (v.kind === 'const') return A.k(v.attrs.value);
    if (v.kind === 'bool') return A.bool(v.attrs.value);
    if (!v.args.length) return leaf(v);
    const a = v.args.map((x: V) => low.get(x));
    switch (v.kind) {
      case 'exp':
        return alg.exp(A, a[0]);
      case 'log':
        return alg.log(A, a[0]);
      case 'sin':
        return alg.sin(A, a[0]);
      case 'lt':
      case 'le':
      case 'eq':
        return A.cmp(v.kind, a[0], a[1]);
      default:
        return (A as any)[v.kind](...a);
    }
  };
  return (l: number) => {
    for (const v of p.values)
      if (p.level.get(v) === l) {
        const value = one(v);
        low.set(v, value);
        const src = ORIGINS.get(v);
        if (src) ORIGINS.set(value, src);
      }
  };
}

export interface SampleOptions {
  /** Semantic lane identity for the enclosing loop. */
  axis?: string;
  /** Names whose values may differ between copies at every step. */
  perInstance?: ReadonlySet<string>;
  shape?: 'f64' | 'f64x2';
  optimizeMid?: boolean;
}

export interface SampleInput {
  readonly key: string;
  readonly index: number;
  readonly mode: 'shared' | 'perInstance';
  readonly type: 'f64' | 'v128';
}

/** The ordinary arguments keep their source slots even after folding. */
export function sampleBinding(k: Kernel, o: SampleOptions = {}) {
  const { shape } = k;
  if (shape.kind !== 'time' || shape.guess.length)
    throw Error('sample requires a time kernel without a solver');
  for (const key of o.perInstance ?? [])
    if (!shape.inputs.includes(key)) throw Error('unknown sample input ' + key);
  const lane = o.shape ?? 'f64x2';
  const element = lane === 'f64' ? 'f64' : 'v128';
  const inputs = shape.inputs.map((key, index): SampleInput => {
    const distinct = o.perInstance?.has(key);
    return {
      key, index, type: distinct ? element : 'f64',
      mode: distinct ? 'perInstance' : 'shared',
    };
  });
  return {
    axis: o.axis ?? 'channel', shape: lane, inputs,
    knobs: shape.knobs.map(q => q.key),
    states: shape.state.length, stateNames: [...shape.stateNames],
    outputs: shape.outputs.length, outputNames: [...shape.outputs],
  };
}

/**
 * One scalar or paired sample for an enclosing Wasm loop. The caller
 * supplies disjoint state and output ranges, one element per field.
 */
export function lowerSample(k: Kernel, o: SampleOptions = {}) {
  const binding = sampleBinding(k, o);
  const { inputs, knobs } = binding;
  const slots = new Map(inputs.map(s => [s.key, s]));
  const pair = binding.shape === 'f64x2';
  const stride = pair ? 16 : 8;
  const m = mid.program({
    mems: [{ limits: { min: 1, max: 1 } }],
    exports: [{ name: 'memory', kind: 'memory', index: 0 }],
  });
  const h = m.declare('sample', [
    'i32', 'i32', ...inputs.map(s => s.type),
    ...knobs.map(() => pair ? 'v128' as const : 'f64' as const),
  ], []);
  m.define(h, (b: M, state: M, output: M, ...args: M[]) => {
    const A = pair ? simd(b, 'f64x2') : scalar(b);
    const low = new Map<V, M>();
    const level = emitLevels(plan(k), A, low, (v) => {
      switch (v.kind) {
        case 'state':
          return A.load(state, stride * v.attrs.index);
        case 'input': {
          const slot = slots.get(v.attrs.key)!;
          const arg = args[slot.index];
          return pair && slot.mode === 'shared'
            ? b['v128.splat'](arg, { shape: 'f64x2' })
            : arg;
        }
        case 'knob':
          return args[inputs.length + knobs.indexOf(v.attrs.key)];
        default:
          throw Error('unsupported sample leaf ' + v.kind);
      }
    });
    level(0);
    level(1);
    // Resolve every read before writing any next-state value.
    const r = rootsOf(k);
    r.out.forEach((v, j) => A.store(output, low.get(v), stride * j));
    r.state.forEach((v, j) => A.store(state, low.get(v), stride * j));
    new MidControl(b).ret();
  });
  m.exportFunction('sample', h);
  const program = m.finish();
  program.ir.apply(tk.std.verifySSA);
  program.ir.apply(verifyMid);
  if (o.optimizeMid !== false) mid.standard.run(program.ir, {});
  program.ir.apply(verifyMid);
  const fn = program.ir.fn('sample');
  const origins = (fn.values() as V[]).flatMap((v) => {
    const src = ORIGINS.get(v);
    return src ? [{ ref: v.ref, op: v.kind, origins: src }] : [];
  });
  return { wasm: wasmBinary(program), midText: String(fn), origins, binding };
}

function emit(
  b: M,
  n: M,
  k: Kernel,
  p: Plan,
  L: Layout,
  A: Lanes
): void {
  const c = new MidControl(b);
  const { shape } = k;
  const r = rootsOf(k);
  const low = new Map<V, M>();
  const i32 = (x: number): M => b['i32.const'](x);
  const zero = i32(0);
  const copies = L.pack === 'copies' ? L.lanes : 1;
  const each = L.size * copies; // bytes per knob, state or output
  const perCopy = (at: number): M =>
    copies === L.lanes ? A.load(zero, at) : A.loadAll(zero, at);
  let state: readonly M[] = [];
  let guess: readonly M[] = [];
  let at: M = zero;
  let atOut: M = zero;

  const leaf = (v: V): M => {
    switch (v.kind) {
      case 'knob':
        return perCopy(
          L.knobs
            + shape.knobs.findIndex((q) => q.key === v.attrs.key)
              * each
        );
      case 'state':
        return state[v.attrs.index];
      case 'guess':
        return guess[v.attrs.index];
      case 'input':
        return (L.pack === 'points' ? A.load : A.loadAll)(
          at,
          L.in[shape.inputs.indexOf(v.attrs.key)]
        );
      default:
        return L.pack === 'points'
          ? A.load(at, L.in[v.attrs.part])
          : A.loadAll(at, L.in[v.attrs.part]);
    }
  };
  const level = emitLevels(p, A, low, leaf);
  level(0);
  const S = shape.state.length;
  const G = shape.guess.length;
  const types = [...Array(S + G).fill(A.type)] as M[];
  const load = (base: number, count: number) =>
    Array.from({ length: count }, (_, j) =>
      perCopy(base + j * each)
    );
  const point = c.label('point', ['i32', 'i32', ...types]);
  const end = c.label('end', ['i32', ...types]);
  const first = [...load(L.state, S), ...load(L.guess, G)];
  const step = L.pack === 'points' ? L.lanes : 1;
  c.goto(point, zero, zero, ...first);
  const [i, tries, ...held] = c.bind(point);
  c.branchOut(b['i32.ge_s'](i, n), end, tries, ...held);
  state = held.slice(0, S);
  at = b['i32.mul'](i, i32(L.size));
  atOut = copies === 1 ? at : b['i32.mul'](i, i32(each));
  level(1);
  let used: M = tries;
  let nextGuess: M[] = held.slice(S);
  if (r.done) {
    const again = c.label('try', ['i32', ...Array(G).fill(A.type)]);
    const agreed = c.label('agreed');
    c.goto(again, i32(1), ...held.slice(S));
    const [t, ...g] = c.bind(again);
    guess = g;
    level(2);
    const done = low.get(r.done);
    const next = r.guess.map((v) => low.get(v));
    c.branchOut(
      b['i32.or'](A.all(done), b['i32.ge_s'](t, i32(MAX_TRIES))),
      agreed
    );
    // a lane that is done holds its guess, so it repeats its last
    // try and ends with the bits a scalar run gives
    c.goto(
      again,
      b['i32.add'](t, i32(1)),
      ...next.map((v, j) =>
        L.lanes === 1 ? v : A.select(done, g[j], v)
      )
    );
    c.bind(agreed);
    level(3);
    used = b['i32.add'](tries, t);
    nextGuess = next;
  }
  r.out.forEach((v, j) => A.store(atOut, low.get(v), L.out[j]));
  c.goto(
    point,
    b['i32.add'](i, i32(step)),
    used,
    ...r.state.map((v) => low.get(v)),
    ...nextGuess
  );
  const [total, ...last] = c.bind(end);
  last.forEach((v, j) =>
    A.store(
      zero,
      v,
      j < S ? L.state + j * each : L.guess + (j - S) * each
    )
  );
  c.ret(total);
}
