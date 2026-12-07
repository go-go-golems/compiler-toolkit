// opt/vectorize.ts — a loop vectorizer for scalar Wasm, in mid (target-independent; CTK-013).
//
// It takes counted innermost loops of one block (the loops unroll.ts takes) and adds a copy that does 128-bit SIMD
// work: VF lanes of each scalar operation in one v128 operation (VF = 16 / element bytes: 2 for f64 and i64, 4 for f32
// and i32). Its output is v128 IR that the x86-64 lowering (x64/simd.ts) compiles and the interpreter runs. The
// scalar loop stays, as the fallback and for the remaining iterations. RV32 does not run it: the P4's PIE has no float
// lanes and CTK-009 measured too little in its integer lanes.
//
// Shape. The loop's block H has an induction variable iv with a constant step S > 0 and an exact trip count T
// (ranges.ts `induction`: it starts at one value, and the latch is the only exit). Each memory access is a full-width
// load or store (i32/i64/f32/f64.load and .store) of E bytes at address `invariants + m·iv + k` (+ its offset), with
// the same m for every access (clang counts bytes, m = 1; ctk-c counts elements, `i << 3`); an iteration advances
// every address by B = m·S bytes. The body may be clang's own unrolled loop: U = B / E copies of one iteration, at
// consecutive addresses (matmul's inner loop, U = 2). A vector iteration covers F = VF / U scalar iterations (U < VF),
// or one (U a multiple of VF).
//
// Packs. A pack is VF lanes, each a scalar value of H at an iteration offset c in [0, F). The stores of each
// stream (same kind, same invariant terms) sorted by address are cut into packs of VF consecutive elements: the seeds.
// A pack's operands are packs of the lanes' operands. A pack is:
//   - a load, when its lanes are loads at consecutive addresses (in lane order) — one v128.load;
//   - an operation, when its lanes are the same lane-wise operation (LANEWISE, SHIFTS) — one v128 op;
//   - a splat, when every lane is the same loop-invariant value or constant — v128.splat before the loop;
//   - a first-order recurrence, when lane l is x at iteration l - 1 (a header parameter whose back edge passes x, at
//     the first lane the previous vector iteration's last x): a shuffle of the carried x pack and the current one,
//     as clang does for jacobi2d with palignr (U = 1 only). Two parameters whose back edges pass the same x are one
//     recurrence, so they must also enter with the same value; otherwise the loop is refused.
// Anything else is refused: lanes that are different values, a cycle through a carried value (a reduction), a
// counter used as data.
//
// Legality, each rule with a test in test/vectorize.test.ts:
//   1. Affine accesses stepping by the element size: every address is invariants + m·iv + constant, one m for all,
//      B a multiple of E; the stores of a stream must be contiguous ("stores not contiguous").
//   2. No dependence within a vector. The vector iteration reorders the scalar accesses of F iterations: each pack's
//      accesses happen at once, packs in the order they are emitted (operands first, stores in body order). For two
//      accesses at least one of which is a store, of the same invariant terms, whose bytes overlap within the window:
//      their order must be the scalar one, or the loop is refused ("a dependence within a vector"). Accesses of
//      different terms: disjoint when their unsigned ranges over the whole loop are (ranges.ts), else a test before
//      the loop that their whole-loop extents do not overlap (the loop's scalar copy runs when they do).
//   3. Precise traps. The vector loop runs only after one test before it that every access of the vector part of the
//      loop is in bounds (`mem.inbounds` per stream: the lowest address and the extent), in the checked build and in
//      the guard-region build alike: a vector access never traps, so no store happens that the scalar loop would not
//      have done before its trap. When the test fails the scalar loop runs from the start and traps where it does.
//   4. Floats: no reassociation. Each lane computes what its scalar iteration computes, in the same order; so a float
//      reduction (a cycle through a carried value) stays scalar. Integer reductions could vectorize; not done (no
//      benchmark loop has one). NaN payloads may differ (lane-wise SSE and scalar SSE agree in practice).
//   5. Operations: only what SSE4.1 lowers well — f32/f64 add, sub, mul, neg, abs, sqrt; i32 add, sub, mul, and, or,
//      xor and shifts by an invariant count; i64 add, sub, and, or, xor, shl, shr_u. No i64 multiply, no division,
//      no min/max (NaN fix-ups), no conversions, no narrow accesses.
//   6. The remainder: T mod F iterations run in the scalar loop, entered from the vector loop with the counter and
//      the carried values (the last lane of each carried pack).
//   7. No value of the loop is used after it (no live-outs), and the loop has no other effects (calls, globals).
// Cost: at least MIN_VECTOR_TRIPS vector iterations, and fewer values per vector iteration than the scalar loop has
// for the same iterations (shuffles and address arithmetic counted).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, Loop } from '@go-go-golems/compiler-toolkit';
import { SIMD } from '../opcodes.ts';
import { typedParams } from '../ir.ts';
import type { ValType } from '../module.ts';
import { analyzeRanges, constU32 } from './ranges.ts';
import type { Ranges } from './ranges.ts';
import { ensurePreheader } from './clone.ts';

type V = AnyValue;
type AnyBlock = Block<any>;
interface EdgeOf {
  block: AnyBlock;
  args: V[];
}

/** at least this many iterations of the vector loop per entry */
export const MIN_VECTOR_TRIPS = 4;
/** copies of the vector body per iteration of the vector loop: the largest that runs MIN_VECTOR_TRIPS times and fits */
export const INTERLEAVE = [4, 2];
/** at most this many packs in the interleaved body (all copies) */
export const MAX_INTERLEAVED = 48;
/**
 * the vector loops this pass made: their body is interleaved already, so opt/unroll.ts leaves them (its copies would
 * add one counter add and one address add per stream each, which the interleaved copies fold into offsets)
 */
export const vectorBodies: WeakSet<AnyBlock> = new WeakSet();

/** a scalar lane-wise operation → its SIMD instruction (Wasm name) */
const LANEWISE: Readonly<Record<string, string>> = {
  'f64.add': 'f64x2.add', 'f64.sub': 'f64x2.sub', 'f64.mul': 'f64x2.mul', 'f64.neg': 'f64x2.neg', 'f64.abs': 'f64x2.abs', 'f64.sqrt': 'f64x2.sqrt',
  'f32.add': 'f32x4.add', 'f32.sub': 'f32x4.sub', 'f32.mul': 'f32x4.mul', 'f32.neg': 'f32x4.neg', 'f32.abs': 'f32x4.abs', 'f32.sqrt': 'f32x4.sqrt',
  'i32.add': 'i32x4.add', 'i32.sub': 'i32x4.sub', 'i32.mul': 'i32x4.mul', 'i32.and': 'v128.and', 'i32.or': 'v128.or', 'i32.xor': 'v128.xor',
  'i64.add': 'i64x2.add', 'i64.sub': 'i64x2.sub', 'i64.and': 'v128.and', 'i64.or': 'v128.or', 'i64.xor': 'v128.xor',
};
/** a scalar shift → its SIMD shift by a scalar count (the same count masking: modulo the lane width) */
const SHIFTS: Readonly<Record<string, string>> = {
  'i32.shl': 'i32x4.shl', 'i32.shr_s': 'i32x4.shr_s', 'i32.shr_u': 'i32x4.shr_u', 'i64.shl': 'i64x2.shl', 'i64.shr_u': 'i64x2.shr_u',
};
const FULL_LOADS: ReadonlySet<string> = new Set(['i32.load', 'i64.load', 'f32.load', 'f64.load']);
const FULL_STORES: ReadonlySet<string> = new Set(['i32.store', 'i64.store', 'f32.store', 'f64.store']);
const SHAPE: Readonly<Record<string, string>> = { i32: 'i32x4', i64: 'i64x2', f32: 'f32x4', f64: 'f64x2' };
const BYTES: Readonly<Record<string, number>> = { i32: 4, i64: 8, f32: 4, f64: 8 };
/** pure scalar ops that may compute addresses and the latch test (copied into the vector loop as they are) */
const SCALAR: ReadonlySet<string> = new Set([
  'i32.const', 'i64.const', 'f32.const', 'f64.const',
  'i32.add', 'i32.sub', 'i32.mul', 'i32.shl', 'i32.shr_u', 'i32.shr_s', 'i32.and', 'i32.or', 'i32.xor',
  'i32.eq', 'i32.ne', 'i32.lt_s', 'i32.lt_u', 'i32.gt_s', 'i32.gt_u', 'i32.le_s', 'i32.le_u', 'i32.ge_s', 'i32.ge_u', 'i32.eqz',
]);

/** what happened to one loop */
export interface VectorizeDecision {
  fn: string;
  /** the loop's header block */
  loop: string;
  verdict: 'vectorized' | 'refused' | 'skipped';
  reason: string;
}

class Refusal extends Error {}
const refuse = (why: string): never => {
  throw new Refusal(why);
};

/** an address: the sum of `terms` (loop-invariant values), m times the counter, and `k` (modulo 2^32) */
interface Affine {
  terms: V[];
  m: number;
  k: number;
}
/** one lane: scalar value v of the block at iteration offset c (-1: the previous vector iteration's last) */
interface Lane {
  v: V;
  c: number;
}
type PackKind = 'splat' | 'load' | 'op' | 'shift' | 'store' | 'recur';
interface Pack {
  kind: PackKind;
  lanes: Lane[];
  ops: Pack[];
  /** splat: the invariant scalar; shift: the count; recur: the carried value x */
  scalar?: V;
  /** the SIMD instruction (Wasm name) of an op, shift or splat */
  simd?: string;
  /** emission order in the vector loop (-1: not yet) */
  order: number;
  /** a load's or store's stream, and its first lane's address relative to the stream's terms (Access.eff) */
  key?: string;
  eff?: number;
  vec?: V;
}
interface Access {
  v: V;
  c: number;
  key: string;
  /** k + offset + c * B: the address relative to the stream's terms and the window's first counter value */
  eff: number;
  store: boolean;
  pack: Pack | null;
}
interface Group {
  key: string;
  terms: V[];
  kmin: number;
  /** bytes from the lowest address at the first iteration to the end of the last access of the vector part */
  end: number;
  hasStore: boolean;
  /** the unsigned range of the stream's addresses over the whole loop, or null */
  range: { lo: number; hi: number } | null;
}
interface Plan {
  L: Loop<AnyBlock>;
  H: AnyBlock;
  exit: AnyBlock;
  back: number;
  iv: V;
  init: number;
  S: number;
  /** the counter's coefficient in every address, and the bytes an iteration advances them (m * S) */
  M: number;
  B: number;
  E: number;
  VF: number;
  F: number;
  /** copies of the vector body per iteration of the vector loop (interleaved: one vector iteration covers F·IL) */
  IL: number;
  /** vector iterations and remaining scalar iterations */
  Tv: number;
  rem: number;
  /** recurrence parameter → the value its back edge passes */
  rec: Map<V, V>;
  invariantParams: Set<V>;
  order: Pack[];
  splats: Pack[];
  recurs: Pack[];
  groups: Map<string, Group>;
  /** pairs of streams that need a test that they do not overlap */
  pairs: [string, string][];
  cost: { scalar: number; vector: number };
}

/** the loops of a function in which no other loop lies */
const innermost = (L: Loop<AnyBlock>, all: Loop<AnyBlock>[]): boolean => !all.some(M => M !== L && L.body.includes(M.header));

function plan(fn: Fn<any>, L: Loop<AnyBlock>, R: Ranges): Plan | string {
  const H = L.header;
  if (!innermost(L, R.loops.all as Loop<AnyBlock>[])) return 'not innermost';
  if (L.body.length !== 1) return 'more than one block';
  const t = H.terminator as V | null;
  if (!t || t.kind !== 'br') return 'no branch at the end';
  const edges = t.edges as EdgeOf[];
  const back = edges.findIndex(e => e.block === H);
  if (back < 0 || edges[1 - back].block === H) return 'no exit';
  const params = H.params as V[];
  const iv = params.find(p => R.induction(p)?.exact);
  if (!iv) return 'no induction variable with an exact trip count';
  const ind = R.induction(iv)!;
  const S = ind.step,
    T = ind.trips;
  if (S <= 0) refuse(`counts down (step ${S})`);
  const entering = (H.preds as AnyBlock[]).filter(b => b !== H);
  const ivAt = params.indexOf(iv);
  const inits = entering.map(b => (b.terminator as V).edges.find((e: EdgeOf) => e.block === H)!.args[ivAt] as V).map(a => R.of(a));
  if (inits.some(r => !r || r.lo !== r.hi || r.lo !== inits[0]!.lo)) refuse('the counter does not start at one value');
  const init = inits[0]!.lo;

  // the other parameters: invariant (the back edge passes the parameter itself) or a first-order recurrence
  const rec = new Map<V, V>();
  const invariantParams = new Set<V>();
  params.forEach((p, i) => {
    if (p === iv) return;
    const a = edges[back].args[i];
    if (a === p) invariantParams.add(p);
    else if (a.block === H && a.kind !== 'arg') rec.set(p, a);
    else refuse(`a carried value passed through (${p.ref})`);
  });
  // parameters whose back edges pass one value become one recurrence (lanes are normalized to that value), which is
  // right only if they also enter with one value: from p = 1, q = 2, then p = q = x, they differ in the first iteration
  const enter = (b: AnyBlock, q: V): V => (b.terminator as V).edges.find((e: EdgeOf) => e.block === H)!.args[params.indexOf(q)] as V;
  const firstOf = new Map<V, V>();
  for (const [q, x] of rec) {
    const o = firstOf.get(x);
    if (!o) firstOf.set(x, q);
    else if (entering.some(b => enter(b, o) !== enter(b, q))) refuse(`two carried values from one value, with different starts (${o.ref}, ${q.ref})`);
  }
  const values = (H.values() as V[]).filter(v => v.kind !== 'arg' && !v.op.terminator);
  const pos = new Map<V, number>(values.map((v, i) => [v, i]));
  for (const v of values) {
    if (v.type === 'v128' || v.kind.startsWith('v128.')) refuse('already SIMD');
    const ok = SCALAR.has(v.kind) || LANEWISE[v.kind] || SHIFTS[v.kind] || FULL_LOADS.has(v.kind) || FULL_STORES.has(v.kind);
    if (!ok) refuse(/div|rem/.test(v.kind) ? `division (${v.kind})` : `op ${v.kind}`);
  }
  for (const v of H.values() as V[]) if ((v.uses as V[]).some(u => u.block !== H)) refuse(`a value used after the loop (${v.ref})`);
  if (edges[1 - back].args.some(a => a.block === H)) refuse('the exit passes a value of the loop');

  // loop-variant values: the counter, carried values, loads, and what depends on them
  const variantMemo = new Map<V, boolean>();
  const variant = (v: V): boolean => {
    if (v.block !== H) return false;
    if (variantMemo.has(v)) return variantMemo.get(v)!;
    let r: boolean;
    if (v.kind === 'arg') r = !invariantParams.has(v);
    else if (FULL_LOADS.has(v.kind)) r = true;
    else r = (v.args as V[]).some(variant);
    variantMemo.set(v, r);
    return r;
  };
  // addresses
  const ids = new Map<V, number>();
  const id = (v: V): number => {
    if (!ids.has(v)) ids.set(v, ids.size);
    return ids.get(v)!;
  };
  const affineMemo = new Map<V, Affine | null>();
  const affine = (x: V): Affine | null => {
    if (affineMemo.has(x)) return affineMemo.get(x)!;
    let r: Affine | null = null;
    const c = constU32(x);
    if (c !== null) r = { terms: [], m: 0, k: c | 0 };
    else if (x === iv) r = { terms: [], m: 1, k: 0 };
    else if (!variant(x)) r = { terms: [x], m: 0, k: 0 };
    else if (x.kind === 'i32.add') {
      const a = affine(x.arg(0)),
        b = affine(x.arg(1));
      if (a && b) r = { terms: [...a.terms, ...b.terms], m: a.m + b.m, k: (a.k + b.k) | 0 };
    } else if (x.kind === 'i32.sub') {
      const a = affine(x.arg(0)),
        b = constU32(x.arg(1));
      if (a && b !== null) r = { ...a, k: (a.k - b) | 0 };
    } else if (x.kind === 'i32.shl' || x.kind === 'i32.mul') {
      // ctk-c's `base + (i << 3)`: a scaled counter (and constant), without invariant terms (they would be scaled too)
      const k1 = constU32(x.arg(1)),
        k0 = x.kind === 'i32.mul' ? constU32(x.arg(0)) : null;
      const a = affine(k1 !== null ? x.arg(0) : x.arg(1));
      const f = k1 !== null ? (x.kind === 'i32.shl' ? 2 ** (k1 & 31) : k1 | 0) : k0 !== null ? k0 | 0 : 0;
      if (a && !a.terms.length && f > 0 && f <= 1 << 16) r = { terms: [], m: a.m * f, k: Math.imul(a.k, f) };
    }
    affineMemo.set(x, r);
    return r;
  };
  const loads = values.filter(v => FULL_LOADS.has(v.kind));
  const stores = values.filter(v => FULL_STORES.has(v.kind));
  if (!stores.length) refuse('no stores (a reduction or a search)');
  const types = new Set([...loads, ...stores].map(v => (FULL_LOADS.has(v.kind) ? v.type : v.arg(1).type) as string));
  const sizes = new Set([...types].map(x => BYTES[x]));
  if (sizes.size !== 1) refuse('accesses of different widths');
  const E = [...sizes][0];
  const VF = 16 / E;
  const ms = new Set([...loads, ...stores].map(v => affine(v.arg(0))?.m ?? 0));
  if (ms.has(0)) refuse(`address not invariant + counter + constant (${[...loads, ...stores].find(v => !affine(v.arg(0))?.m)!.ref})`);
  if (ms.size !== 1) refuse('accesses with different strides');
  const M = [...ms][0],
    B = M * S;
  if (B <= 0 || B % E) refuse(`stride ${B} is not a multiple of the element size ${E}`);
  const U = B / E;
  const F = U >= VF ? (U % VF === 0 ? 1 : refuse(`${U} copies per iteration do not fill vectors of ${VF}`)) : VF % U === 0 ? VF / U : refuse(`${U} copies per iteration do not divide ${VF} lanes`);
  if (Math.floor(T / F) < MIN_VECTOR_TRIPS) refuse(`too few iterations (${T})`);

  const keyOf = (a: Affine): string => a.terms.map(id).sort((x, y) => x - y).join('+');
  const accessOf = (v: V, c: number, pack: Pack | null): Access => {
    const a = affine(v.arg(0));
    if (!a || a.m !== M) refuse(`address not invariant + counter + constant (${v.ref})`);
    return { v, c, key: keyOf(a!), eff: a!.k + (v.attrs.offset as number) + c * B, store: FULL_STORES.has(v.kind), pack };
  };

  // packs, from the store seeds
  const memo = new Map<string, Pack>();
  const busy = new Set<string>();
  const accesses: Access[] = [];
  const normalize = (l: Lane): Lane => {
    let { v, c } = l;
    for (let n = 0; rec.has(v) && n < 64; n++) ((v = rec.get(v)!), (c = c - 1));
    if (c < -1) refuse('a value carried over more than one iteration');
    if (v === iv) refuse('the counter used as data');
    return { v, c };
  };
  const vecType = (v: V): string => {
    const ty = v.type as string;
    if (BYTES[ty] !== E) refuse(`lanes of ${ty} in a loop of ${E}-byte elements`);
    return ty;
  };
  const pack = (raw: Lane[]): Pack => {
    const lanes = raw.map(normalize);
    const key = lanes.map(l => `${id(l.v)}@${l.c}`).join(',');
    const hit = memo.get(key);
    if (hit) return hit;
    if (busy.has(key)) refuse('a cycle through a carried value (a reduction)');
    busy.add(key);
    const p = build(lanes);
    busy.delete(key);
    memo.set(key, p);
    return p;
  };
  const build = (lanes: Lane[]): Pack => {
    const v0 = lanes[0].v;
    // one invariant value in every lane: a value from before the loop (an outer loop's parameter too), an invariant
    // parameter of the loop, or a constant or invariant computation in it
    if (lanes.every(l => l.v === v0) && !variant(v0)) {
      const ty = vecType(v0);
      return { kind: 'splat', lanes, ops: [], scalar: v0, simd: `${SHAPE[ty]}.splat`, order: -1 };
    }
    if (lanes.some(l => l.c < 0)) {
      // lane l is x at iteration l - 1: the carried pack's last lane, then the current pack's first VF - 1
      if (U !== 1 || !lanes.every((l, i) => l.v === v0 && l.c === i - 1)) refuse('lanes from different iterations');
      vecType(v0);
      const nat = pack(lanes.map((_, i) => ({ v: v0, c: i })));
      return { kind: 'recur', lanes, ops: [nat], scalar: v0, order: -1 };
    }
    const kind = v0.kind;
    if (!lanes.every(l => l.v.kind === kind && l.v.block === H)) refuse(`lanes not alike (${[...new Set(lanes.map(l => l.v.kind))].join(', ')})`);
    vecType(v0);
    if (FULL_LOADS.has(kind)) {
      const acc = lanes.map(l => accessOf(l.v, l.c, null));
      if (!acc.every((a, i) => a.key === acc[0].key && a.eff === acc[0].eff + i * E)) refuse('loads not consecutive in lane order');
      const p: Pack = { kind: 'load', lanes, ops: [], order: -1, key: acc[0].key, eff: acc[0].eff };
      for (const a of acc) accesses.push({ ...a, pack: p });
      return p;
    }
    if (LANEWISE[kind]) {
      const n = (v0.args as V[]).length;
      const ops = Array.from({ length: n }, (_, i) => pack(lanes.map(l => ({ v: l.v.arg(i), c: l.c }))));
      return { kind: 'op', lanes, ops, simd: LANEWISE[kind], order: -1 };
    }
    if (SHIFTS[kind]) {
      const count = v0.arg(1);
      if (!lanes.every(l => l.v.arg(1) === count) || variant(count)) refuse('a shift by a varying count');
      return { kind: 'shift', lanes, ops: [pack(lanes.map(l => ({ v: l.v.arg(0), c: l.c })))], scalar: count, simd: SHIFTS[kind], order: -1 };
    }
    if (kind.endsWith('.const')) refuse('lanes of different constants');
    return refuse(`op ${kind} as data`);
  };

  const seeds: Pack[] = [];
  const streams = new Map<string, Access[]>();
  for (const st of stores)
    for (let c = 0; c < F; c++) {
      const a = accessOf(st, c, null);
      const k = `${st.kind}|${a.key}`;
      if (!streams.has(k)) streams.set(k, []);
      streams.get(k)!.push(a);
    }
  for (const list of streams.values()) {
    list.sort((x, y) => x.eff - y.eff);
    if (list.length % VF) refuse('stores not contiguous');
    for (let i = 0; i < list.length; i += VF) {
      const chunk = list.slice(i, i + VF);
      if (!chunk.every((a, j) => a.eff === chunk[0].eff + j * E)) refuse('stores not contiguous');
      const lanes = chunk.map(a => ({ v: a.v, c: a.c }));
      const value = pack(lanes.map(l => ({ v: l.v.arg(1), c: l.c })));
      const p: Pack = { kind: 'store', lanes, ops: [value], order: -1, key: chunk[0].key, eff: chunk[0].eff };
      for (const a of chunk) accesses.push({ ...a, pack: p });
      seeds.push(p);
    }
  }
  // emission order: operands first, the stores in the order of their first lane in the scalar body
  const lanePos = (l: Lane): number => l.c * values.length + pos.get(l.v)!;
  seeds.sort((x, y) => Math.min(...x.lanes.map(lanePos)) - Math.min(...y.lanes.map(lanePos)));
  const order: Pack[] = [];
  const splats: Pack[] = [];
  const recurs: Pack[] = [];
  const emit = (p: Pack): void => {
    if (p.order >= 0) return;
    if (p.kind === 'splat') {
      p.order = 0;
      splats.push(p);
      return;
    }
    for (const o of p.ops) emit(o);
    p.order = order.length;
    order.push(p);
    if (p.kind === 'recur') recurs.push(p);
  };
  seeds.forEach(emit);
  // interleaving: IL copies of the vector body per iteration of the vector loop, while enough iterations remain
  const IL = INTERLEAVE.find(n => Math.floor(T / (F * n)) >= MIN_VECTOR_TRIPS && order.length * n <= MAX_INTERLEAVED) ?? 1;
  const Tv = Math.floor(T / (F * IL)),
    rem = T - Tv * F * IL;

  // rule 2 within a stream; streams that meet: ranges or a test
  const groups = new Map<string, Group>();
  const all: Access[] = [...accesses];
  // loads that are in no pack (dead) are tested for bounds all the same: the scalar loop would trap on them
  for (const ld of loads) if (!accesses.some(a => a.v === ld)) for (let c = 0; c < F; c++) all.push(accessOf(ld, c, null));
  const span = (Tv * F * IL - 1) * B;
  for (const a of all) {
    const af = affine(a.v.arg(0))!;
    const g = groups.get(a.key) ?? { key: a.key, terms: af.terms, kmin: af.k, end: 0, hasStore: false, range: { lo: Infinity, hi: -Infinity } };
    g.kmin = Math.min(g.kmin, af.k);
    g.hasStore ||= a.store;
    const r = R.of(a.v.arg(0));
    const off = a.v.attrs.offset as number;
    g.range = g.range && r ? { lo: Math.min(g.range.lo, r.lo + off), hi: Math.max(g.range.hi, r.hi + off + E) } : null;
    groups.set(a.key, g);
  }
  for (const a of all) {
    const g = groups.get(a.key)!;
    g.end = Math.max(g.end, affine(a.v.arg(0))!.k - g.kmin + (a.v.attrs.offset as number) + span + E);
  }
  for (const g of groups.values()) if (g.end >= 2 ** 31) refuse('a stream spans more than 2^31 bytes');
  const scalarBefore = (a: Access, b: Access): boolean => a.c < b.c || (a.c === b.c && pos.get(a.v)! < pos.get(b.v)!);
  const pairs: [string, string][] = [];
  for (let i = 0; i < accesses.length; i++)
    for (let j = i + 1; j < accesses.length; j++) {
      const a = accesses[i],
        b = accesses[j];
      if (!a.store && !b.store) continue;
      if (a.key !== b.key) continue;
      if (!(a.eff < b.eff + E && b.eff < a.eff + E)) continue;
      if (a.pack === b.pack) refuse(`two stores to one element in a vector (${a.v.ref})`);
      if (scalarBefore(a, b) !== a.pack!.order < b.pack!.order) refuse(`a dependence within a vector (${a.v.ref}, ${b.v.ref})`);
    }
  const gs = [...groups.values()];
  for (let i = 0; i < gs.length; i++)
    for (let j = i + 1; j < gs.length; j++) {
      const a = gs[i],
        b = gs[j];
      if (!a.hasStore && !b.hasStore) continue;
      if (a.range && b.range && (a.range.hi <= b.range.lo || b.range.hi <= a.range.lo)) continue;
      pairs.push([a.key, b.key]);
    }

  // cost: values per vector iteration against the scalar loop's for the same iterations (a pointer per stream, the
  // counter, its test and the branch)
  const scalar = values.length * F;
  const vector = order.length + groups.size + 3;
  if (vector >= scalar) refuse(`no gain (${vector} values per vector iteration, ${scalar} scalar)`);
  return { L, H, exit: edges[1 - back].block, back, iv, init, S, M, B, E, VF, F, IL, Tv, rem, rec, invariantParams, order, splats, recurs, groups, pairs, cost: { scalar, vector } };
}

/** build a copy of v with mapped arguments */
function copyValue(b: AnyBuilder, v: V, map: (x: V) => V): V {
  const args = (v.args as V[]).map(map);
  const names = v.op.attrNames as string[];
  const attrs: Record<string, unknown> = {};
  for (const n of names) if ((v.attrs as Record<string, unknown>)[n] !== undefined) attrs[n] = (v.attrs as Record<string, unknown>)[n];
  return names.length ? (b as any)[v.kind](...args, attrs) : (b as any)[v.kind](...args);
}

/** a SIMD instruction by its Wasm name, with extra attributes */
function simd(b: AnyBuilder, name: string, args: V[], extra: Record<string, unknown> = {}): V {
  const s = SIMD.get(name);
  if (!s) throw new Error(`vectorize: no SIMD instruction ${name}`);
  return (b as any)[s.kind](...args, { ...s.attrs, ...extra });
}

function transform(fn: Fn<any>, p: Plan): AnyBlock {
  const { L, H, iv, S, B, E, VF, F, IL } = p;
  const P = ensurePreheader(fn, L);
  const jump = P.terminator as V;
  const args = (jump.edges as EdgeOf[])[0].args;
  const params = H.params as V[];
  const entering = new Map<V, V>(params.map((q, i) => [q, args[i]]));
  const bp = fn.builder(jump) as unknown as AnyBuilder;
  // values of the loop computed before it: invariant parameters are their entering values
  const hoisted = new Map<V, V>();
  const hoist = (v: V): V => {
    if (v.block !== H) return v;
    if (v.kind === 'arg') return entering.get(v)!;
    let h = hoisted.get(v);
    if (!h) hoisted.set(v, (h = copyValue(bp, v, hoist)));
    return h;
  };
  const i32 = (b: AnyBuilder, n: number): V => (b as any)['i32.const']({ value: n | 0 });
  // the test: every stream in bounds, and the streams that may meet apart
  const lo = new Map<string, V>();
  let ok: V | null = null;
  for (const g of p.groups.values()) {
    // the terms, plus m * init + kmin (the counter starts at one value)
    let a = i32(bp, Math.imul(p.M, p.init) + g.kmin);
    for (const t of g.terms) a = (bp as any)['i32.add'](a, hoist(t));
    lo.set(g.key, a);
    const t = (bp as any)['mem.inbounds'](a, { end: g.end });
    ok = ok ? (bp as any)['i32.and'](ok, t) : t;
  }
  for (const [x, y] of p.pairs) {
    const ax = (bp as any)['i64.extend_i32_u'](lo.get(x)!),
      ay = (bp as any)['i64.extend_i32_u'](lo.get(y)!);
    const ex = (bp as any)['i64.add'](ax, (bp as any)['i64.const']({ value: BigInt(p.groups.get(x)!.end) }));
    const ey = (bp as any)['i64.add'](ay, (bp as any)['i64.const']({ value: BigInt(p.groups.get(y)!.end) }));
    const apart = (bp as any)['i32.or']((bp as any)['i64.le_u'](ex, ay), (bp as any)['i64.le_u'](ey, ax));
    ok = (bp as any)['i32.and'](ok, apart);
  }
  // everything the vector loop needs from before it is computed here, before the branch replaces the jump
  const splatScalars = p.splats.map(s => hoist(s.scalar!));
  const VP = fn.addBlock(`${H.name}.vpre`, { after: H });
  const VH = fn.addBlock(`${H.name}.vec`, { after: VP });
  const VX = p.rem ? fn.addBlock(`${H.name}.vrem`, { after: VH }) : null;
  bp.br(ok!, VP.to(), H.to(...args));
  jump.erase();

  // before the vector loop: splats, and the carried packs' first values (the last lane is the one read)
  const bv = fn.builder(VP) as unknown as AnyBuilder;
  p.splats.forEach((s, i) => (s.vec = simd(bv, s.simd!, [splatScalars[i]])));
  const recParam = new Map<V, V>([...p.rec].map(([q, x]) => [x, q]));
  const carryInit = p.recurs.map(r => simd(bv, `${SHAPE[r.scalar!.type as string]}.splat`, [entering.get(recParam.get(r.scalar!)!)!]));
  const bh = fn.builder(VH) as unknown as AnyBuilder;
  // the vector loop counts bytes: o from 0 by F·IL·B. A stream's accesses in a vector iteration are at its lowest
  // address at the first iteration (lo: its terms, m times the counter's start, and kmin) plus o, plus a constant
  // offset each; exact under the test before the loop (lo + end does not wrap and is in bounds). One add per stream
  // per vector iteration, and an invariant base plus a counter of known range, as opt/checks.ts versions loops.
  const [o, ...carries] = typedParams(bh, VH, ['i32', ...p.recurs.map(() => 'v128' as ValType)]);
  bv.jump(VH.to(i32(bv, 0), ...carryInit));
  const ptrs = new Map<string, V>();
  const ptr = (key: string): V => {
    const x = ptrs.get(key) ?? ((bh as any)['i32.add'](lo.get(key)!, o) as V);
    ptrs.set(key, x);
    return x;
  };

  // the vector loop
  const inVH = new Map<V, V>();
  const scalar = (v: V): V => {
    if (v.block !== H) return v;
    if (v === iv) throw new Error('vectorize: the counter read in the vector loop');
    if (v.kind === 'arg') return entering.get(v)!;
    let h = inVH.get(v);
    if (!h) inVH.set(v, (h = copyValue(bh, v, scalar)));
    return h;
  };
  // copy u of the body does iterations [u·F, (u+1)·F) of the vector iteration: its accesses are u·F·B bytes further
  const mem = (k: Pack, u: number) => ({ offset: k.eff! - p.groups.get(k.key!)!.kmin + u * F * B, align: k.lanes[0].v.attrs.align });
  const shuffle = [...Array(E).keys()].map(i => (VF - 1) * E + i).concat([...Array((VF - 1) * E).keys()].map(i => 16 + i));
  let prev = carries;
  for (let u = 0; u < IL; u++) {
    const vec = new Map<Pack, V>();
    for (const k of p.order) {
      const arg = (o: Pack): V => (o.kind === 'splat' ? o.vec! : vec.get(o)!);
      switch (k.kind) {
        case 'load':
          vec.set(k, (bh as any)['v128.load'](ptr(k.key!), mem(k, u)));
          break;
        case 'op':
          vec.set(k, simd(bh, k.simd!, k.ops.map(arg)));
          break;
        case 'shift':
          vec.set(k, simd(bh, k.simd!, [arg(k.ops[0]), scalar(k.scalar!)]));
          break;
        case 'store':
          (bh as any)['v128.store'](ptr(k.key!), arg(k.ops[0]), mem(k, u));
          break;
        case 'recur':
          // the previous copy's (or vector iteration's) last lane, then this copy's first VF - 1
          vec.set(k, simd(bh, 'i8x16.shuffle', [prev[p.recurs.indexOf(k)], arg(k.ops[0])], { lanes: shuffle }));
          break;
      }
    }
    prev = p.recurs.map(r => vec.get(r.ops[0])!);
  }
  const next = (bh as any)['i32.add'](o, i32(bh, F * IL * B));
  const cond = (bh as any)['i32.ne'](next, i32(bh, p.Tv * F * IL * B));
  const carried = prev;
  const exitArgs = ((H.terminator as V).edges as EdgeOf[])[1 - p.back].args;
  vectorBodies.add(VH);
  if (!VX) bh.br(cond, VH.to(next, ...carried), p.exit.to(...exitArgs));
  else {
    bh.br(cond, VH.to(next, ...carried), VX.to());
    // the remaining iterations in the scalar loop: the counter, and each carried value's last lane
    const bx = fn.builder(VX) as unknown as AnyBuilder;
    const hargs = params.map(q => {
      if (q === iv) return i32(bx, p.init + p.Tv * F * IL * S);
      const x = p.rec.get(q);
      const r = x && p.recurs.find(k => k.scalar === x);
      if (r) return simd(bx, `${SHAPE[x!.type as string]}.extract_lane`, [carried[p.recurs.indexOf(r)]], { lane: VF - 1 });
      // an invariant parameter, or a carried value that nothing vectorized reads (dead in the loop)
      return entering.get(q)!;
    });
    bx.jump(H.to(...hargs));
  }
  return VH;
}

/**
 * Vectorize the loops of fn that qualify; with `log`, one decision per loop of the function as it was. Returns how many
 * loops it vectorized.
 */
export function vectorizeFn(fn: Fn<any>, log?: VectorizeDecision[]): number {
  const made = new Set<AnyBlock>();
  const seen = new Set<AnyBlock>();
  let n = 0;
  for (let round = 0; round < 64; round++) {
    const R = analyzeRanges(fn);
    let changed = false;
    for (const L of R.loops.all as Loop<AnyBlock>[]) {
      if (made.has(L.header) || seen.has(L.header)) continue;
      seen.add(L.header);
      let r: Plan | string;
      try {
        r = plan(fn, L, R);
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        log?.push({ fn: fn.name, loop: L.header.name, verdict: 'refused', reason: e.message });
        continue;
      }
      if (typeof r === 'string') {
        log?.push({ fn: fn.name, loop: L.header.name, verdict: 'skipped', reason: r });
        continue;
      }
      const VH = transform(fn, r);
      made.add(VH);
      n++;
      const tests = r.groups.size + r.pairs.length;
      log?.push({
        fn: fn.name,
        loop: L.header.name,
        verdict: 'vectorized',
        reason: `${r.VF} lanes, ${r.F * r.IL} iteration(s) per vector iteration (${r.IL} interleaved), ${r.Tv} vector + ${r.rem} scalar iterations, ${r.recurs.length} carried, ${tests} test(s) before the loop (${r.pairs.length} for overlap); ${r.cost.vector} values per vector iteration against ${r.cost.scalar}`,
      });
      changed = true;
      break; // the analysis is stale now
    }
    if (!changed) break;
  }
  return n;
}

export const vectorizeLoops = tk
  .pass('vectorize-loops')
  .about('counted one-block loops of full-width accesses get a 128-bit SIMD copy that runs when a test before the loop passes')
  .run(fn => void vectorizeFn(fn as Fn<any>));
