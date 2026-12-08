// opt/vectorize.ts — a loop vectorizer for scalar Wasm, in mid (target-independent; CTK-013, CTK-015 phase 4c).
//
// It takes counted innermost loops of one block (the loops unroll.ts takes) and adds a copy that does 128-bit SIMD
// work: VF lanes of each scalar operation in one v128 operation (VF = 16 / lane bytes W: 2 for f64 and i64, 4 for f32
// and i32). Its output is v128 IR that the x86-64 lowering (x64/simd.ts) compiles and the interpreter runs. The
// scalar loop stays, as the fallback and for the remaining iterations. RV32 does not run it: the P4's PIE has no float
// lanes and CTK-009 measured too little in its integer lanes.
//
// Shape. The loop's block H has a counter iv with a constant step S > 0 (the back edge passes iv + S) and one exit, the
// latch's. Its trip count is either exact (ranges.ts `induction`: one start value, a constant bound), or counted at run
// time: the latch continues while `iv + S < n` (unsigned or signed) or `iv + S != n`, with n loop-invariant and S a
// power of 2. Each memory access is a load or store at address `invariants + m·iv + k` (+ its offset): a full-width
// access (i32/i64/f32/f64.load and .store) of W bytes, or a narrow load into i32 lanes (i32.load8/16_s/u) of 1 or 2
// bytes. m may differ between streams (clang counts bytes, m = 1; ctk-c counts elements, `i << 3`; a byte array beside
// an int array), but every access advances by the same number U of its own elements per iteration: B = m·S bytes,
// U = B / its width. U > 1 is clang's own unrolled loop: U copies of one iteration at consecutive addresses (matmul's
// inner loop, U = 2). A vector iteration covers F = VF / U scalar iterations (U < VF), or one (U a multiple of VF).
//
// Packs. A pack is VF lanes, each a scalar value of H at an iteration offset c in [0, F). The seeds are the stores of
// each stream (same kind, same invariant terms) sorted by address and cut into packs of VF consecutive elements, and
// the reductions' operands. A pack's operands are packs of the lanes' operands. A pack is:
//   - a load, when its lanes are loads at consecutive addresses (in lane order) — one v128.load, or for narrow loads
//     v128.load16x4 (16 bits) or v128.load32_zero and two extends (8 bits);
//   - an operation, when its lanes are the same lane-wise operation (LANEWISE, SHIFTS) — one v128 op;
//   - a splat, when every lane is the same loop-invariant value or constant — v128.splat before the loop;
//   - a first-order recurrence, when lane l is x at iteration l - 1 (a header parameter whose back edge passes x, at
//     the first lane the previous vector iteration's last x): a shuffle of the carried x pack and the current one,
//     as clang does for jacobi2d with palignr (U = 1 only). Two parameters whose back edges pass the same x are one
//     recurrence, so they must also enter with the same value; otherwise the loop is refused.
// Anything else is refused: lanes that are different values, a cycle through a carried value (a scan), a counter used
// as data.
//
// Reductions. A header parameter s of type i32 or i64 whose back edge passes s ⊕ y1 ⊕ … ⊕ yL (one of REDUCE's
// operations, a chain in which each value is used only by the next and the last only by the branch) is reduced: the
// vector loop keeps lane-wise partial results in one accumulator (starting from s in lane 0 and the identity
// elsewhere; the interleaved copies' operands are combined pairwise first, then added to it), and after the loop its
// lanes are combined into s for the scalar loop. Exact: the integer operations are associative and commutative
// modulo 2^n. A float reduction stays scalar (rule 4).
//
// Legality, each rule with a test in apps/wasm/test/vectorize.test.ts:
//   1. Affine accesses stepping by their element size: every address is invariants + m·iv + constant, each stream with
//      one m, every access U of its own elements per iteration; the stores of a stream must be contiguous ("stores not
//      contiguous").
//   2. No dependence within a vector. The vector iteration reorders the scalar accesses of F iterations: each pack's
//      accesses happen at once, packs in the order they are emitted (operands first, stores in body order). For two
//      accesses at least one of which is a store, of the same invariant terms, whose bytes overlap within the window:
//      their order must be the scalar one, or the loop is refused ("a dependence within a vector"). Accesses of
//      different terms: disjoint when their unsigned ranges over the whole loop are (ranges.ts), else a test before
//      the loop that their whole-loop extents do not overlap (the loop's scalar copy runs when they do).
//   3. Precise traps. The vector loop runs only after one test before it that every access of the vector part of the
//      loop is in bounds (per stream: the lowest address and the extent, `mem.inbounds`; with a run-time count, the
//      extent is computed in 64 bits and must not wrap), in the checked build and in the guard-region build alike: a
//      vector access never traps, so no store happens that the scalar loop would not have done before its trap. When
//      the test fails the scalar loop runs from the start and traps where it does.
//   4. Floats: no reassociation. Each lane computes what its scalar iteration computes, in the same order; so a float
//      reduction (a cycle through a carried value) stays scalar. NaN payloads may differ (lane-wise SSE and scalar SSE
//      agree in practice).
//   5. Operations: only what SSE4.1 lowers well — f32/f64 add, sub, mul, neg, abs, sqrt; i32 add, sub, mul, and, or,
//      xor and shifts by an invariant count; i64 add, sub, and, or, xor, shl, shr_u; 8- and 16-bit loads into i32
//      lanes. No i64 multiply, no division, no min/max (NaN fix-ups), no conversions, no narrow stores.
//   6. The remainder: the iterations the vector part leaves run in the scalar loop, entered from the vector loop with
//      the counter, the carried values (the last lane of each) and the reductions' combined values.
//   7. Values of the loop used after it (live-outs, the exit's arguments) come from the scalar loop: when there are
//      any, or reductions, or a run-time count, the vector part leaves at least the last iteration to it. The loop has
//      no other effects (calls, globals).
// Cost: at least MIN_VECTOR_TRIPS vector iterations (tested before the loop for a run-time count), and fewer values
// per vector iteration than the scalar loop has for the same iterations (shuffles and address arithmetic counted).
//
// The vector loop. It counts the counter's advance o from 0 by F·IL·S. A stream's accesses in a vector iteration are
// at its lowest address at the first iteration (lo: its terms, m times the counter's start, and the least constant)
// plus o·m, plus a constant offset each: exact under the test before the loop (lo + the stream's extent does not wrap
// and is in bounds). The body is interleaved: IL copies (INTERLEAVE) per iteration of the vector loop, each with its
// accesses' offsets F·B bytes further, so a stream costs one add per iteration, not one per copy; unroll.ts leaves
// these loops (vectorBodies). A base plus a counter of known range is also what opt/checks.ts versions loops on.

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
/** the integer reductions: the scalar operation → its SIMD operation and identity */
const REDUCE: Readonly<Record<string, { simd: string; id: bigint }>> = {
  'i32.add': { simd: 'i32x4.add', id: 0n }, 'i32.mul': { simd: 'i32x4.mul', id: 1n }, 'i32.and': { simd: 'v128.and', id: -1n },
  'i32.or': { simd: 'v128.or', id: 0n }, 'i32.xor': { simd: 'v128.xor', id: 0n },
  'i64.add': { simd: 'i64x2.add', id: 0n }, 'i64.and': { simd: 'v128.and', id: -1n }, 'i64.or': { simd: 'v128.or', id: 0n }, 'i64.xor': { simd: 'v128.xor', id: 0n },
};
const FULL_LOADS: ReadonlySet<string> = new Set(['i32.load', 'i64.load', 'f32.load', 'f64.load']);
const FULL_STORES: ReadonlySet<string> = new Set(['i32.store', 'i64.store', 'f32.store', 'f64.store']);
/** loads into i32 lanes narrower than their lane: their width and extension */
const NARROW_LOADS: Readonly<Record<string, { bytes: number; signed: boolean }>> = {
  'i32.load8_u': { bytes: 1, signed: false }, 'i32.load8_s': { bytes: 1, signed: true },
  'i32.load16_u': { bytes: 2, signed: false }, 'i32.load16_s': { bytes: 2, signed: true },
};
const isLoad = (k: string): boolean => FULL_LOADS.has(k) || k in NARROW_LOADS;
const SHAPE: Readonly<Record<string, string>> = { i32: 'i32x4', i64: 'i64x2', f32: 'f32x4', f64: 'f64x2' };
const BYTES: Readonly<Record<string, number>> = { i32: 4, i64: 8, f32: 4, f64: 8 };
/** pure scalar ops that may compute addresses and the latch test (copied into the vector loop as they are) */
const SCALAR: ReadonlySet<string> = new Set([
  'i32.const', 'i64.const', 'f32.const', 'f64.const',
  'i32.add', 'i32.sub', 'i32.mul', 'i32.shl', 'i32.shr_u', 'i32.shr_s', 'i32.and', 'i32.or', 'i32.xor',
  'i32.eq', 'i32.ne', 'i32.lt_s', 'i32.lt_u', 'i32.gt_s', 'i32.gt_u', 'i32.le_s', 'i32.le_u', 'i32.ge_s', 'i32.ge_u', 'i32.eqz',
]);
const NEG: Readonly<Record<string, string>> = {
  lt_u: 'ge_u', ge_u: 'lt_u', gt_u: 'le_u', le_u: 'gt_u', lt_s: 'ge_s', ge_s: 'lt_s', gt_s: 'le_s', le_s: 'gt_s', ne: 'eq', eq: 'ne',
};
const SWAP: Readonly<Record<string, string>> = {
  lt_u: 'gt_u', gt_u: 'lt_u', le_u: 'ge_u', ge_u: 'le_u', lt_s: 'gt_s', gt_s: 'lt_s', le_s: 'ge_s', ge_s: 'le_s', ne: 'ne', eq: 'eq',
};
const log2 = (k: number): number => 31 - Math.clz32(k);
const pow2 = (k: number): boolean => k > 0 && (k & (k - 1)) === 0;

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
  /** the access's width in bytes */
  bytes: number;
  store: boolean;
  pack: Pack | null;
}
interface Group {
  key: string;
  terms: V[];
  /** the counter's coefficient in the stream's addresses */
  m: number;
  kmin: number;
  /** bytes from the lowest address at the first iteration to the end of the furthest access of that iteration */
  reach: number;
  /** exact counts: bytes from the lowest address at the first iteration to the end of the vector part's last access */
  end: number;
  hasStore: boolean;
  /** the unsigned range of the stream's addresses over the whole loop, or null */
  range: { lo: number; hi: number } | null;
}
interface Reduction {
  /** the header parameter that carries the running value, and the value its back edge passes */
  param: V;
  x: V;
  op: string;
  type: 'i32' | 'i64';
  /** the pack of the operands of one vector iteration */
  seed: Pack;
}
interface Plan {
  L: Loop<AnyBlock>;
  H: AnyBlock;
  exit: AnyBlock;
  back: number;
  iv: V;
  S: number;
  /** the trip count: exact (T), or at run time from the latch's test `iv + S REL n` */
  T: number | null;
  rel?: 'lt_u' | 'lt_s' | 'ne';
  n?: V;
  /** lane bytes, lanes per vector, scalar iterations per vector (per copy) */
  W: number;
  VF: number;
  F: number;
  /** copies of the vector body per iteration of the vector loop (interleaved: one vector iteration covers F·IL) */
  IL: number;
  /** exact counts: vector iterations and remaining scalar iterations */
  Tv: number | null;
  rem: number | null;
  /** the vector part leaves at least the last iteration to the scalar loop */
  last: boolean;
  /** recurrence parameter → the value its back edge passes */
  rec: Map<V, V>;
  invariantParams: Set<V>;
  order: Pack[];
  splats: Pack[];
  recurs: Pack[];
  reds: Reduction[];
  groups: Map<string, Group>;
  /** pairs of streams that need a test that they do not overlap */
  pairs: [string, string][];
  /** `id(v)@c` → the pack and lane that computes scalar value v at iteration offset c (laneOf's keys use idOf) */
  laneOf: Map<string, { pack: Pack; lane: number }>;
  idOf: (v: V) => number;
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
  const entering = (H.preds as AnyBlock[]).filter(b => b !== H);
  const enter = (b: AnyBlock, q: V): V => (b.terminator as V).edges.find((e: EdgeOf) => e.block === H)!.args[params.indexOf(q)] as V;

  // the counter: exact (ranges.ts), or counted at run time from the latch's test
  let iv = params.find(p => R.induction(p)?.exact);
  let S: number,
    T: number | null = null,
    rel: Plan['rel'],
    n: V | undefined;
  if (iv) {
    const ind = R.induction(iv)!;
    ((S = ind.step), (T = ind.trips));
    if (S <= 0) refuse(`counts down (step ${S})`);
    const inits = entering.map(b => R.of(enter(b, iv!)));
    if (inits.some(r => !r || r.lo !== r.hi || r.lo !== inits[0]!.lo)) refuse('the counter does not start at one value');
  } else {
    // continue while next REL n: next = iv + S, the back edge's value for iv
    const c = t.arg(0) as V;
    const m = /^i32\.(lt_u|gt_u|le_u|ge_u|lt_s|gt_s|le_s|ge_s|ne|eq)$/.exec(c.kind);
    if (!m) return 'no induction variable with an exact trip count';
    const stepOf = (x: V): { p: V; s: number } | null => {
      if (x.kind !== 'i32.add') return null;
      for (const [a, k] of [[x.arg(0), x.arg(1)], [x.arg(1), x.arg(0)]] as V[][]) {
        const s = constU32(k);
        const i = params.indexOf(a);
        if (s !== null && i >= 0 && edges[back].args[i] === x) return { p: a, s: s | 0 };
      }
      return null;
    };
    let r = back === 0 ? m[1] : NEG[m[1]];
    let next = c.arg(0) as V,
      bound = c.arg(1) as V;
    if (!stepOf(next) && stepOf(bound)) ((next = c.arg(1)), (bound = c.arg(0)), (r = SWAP[r]));
    const st = stepOf(next);
    if (!st) return 'no induction variable with an exact trip count';
    if (st.s <= 0) refuse(`counts down (step ${st.s})`);
    if (r !== 'lt_u' && r !== 'lt_s' && r !== 'ne') refuse(`a run-time count with a test ${r}`);
    if (!pow2(st.s)) refuse(`a run-time count with a step of ${st.s}`);
    ((iv = st.p), (S = st.s), (rel = r as Plan['rel']), (n = bound));
  }
  const ivp = iv!;

  // the other parameters: invariant (the back edge passes the parameter itself), a reduction, or a first-order
  // recurrence
  const rec = new Map<V, V>();
  const invariantParams = new Set<V>();
  const reduced = new Map<V, { x: V; op: string; ys: V[] }>();
  /** values that hold a reduction's running value (its parameter, its chain) */
  const running = new Set<V>();
  const inH = (u: V) => u.block === H;
  const reductionOf = (p: V, x: V): { op: string; ys: V[] } | null => {
    const ys: V[] = [];
    let cur = p,
      op: string | null = null;
    for (let i = 0; i < 64 && cur !== x; i++) {
      const uses = (cur.uses as V[]).filter(u => inH(u) && !u.op.terminator);
      if (uses.length !== 1) return null;
      const u = uses[0];
      if (op === null) op = u.kind;
      if (u.kind !== op || (u.args as V[]).length !== 2) return null;
      const other = u.arg(0) === cur ? u.arg(1) : u.arg(1) === cur ? u.arg(0) : null;
      if (!other || other === cur) return null;
      ys.push(other);
      cur = u;
    }
    if (cur !== x || !op) return null;
    if (/^f(32|64)\.(add|mul|sub)$/.test(op)) refuse(`a float reduction (${op}: it would reassociate)`);
    if (!REDUCE[op]) return null;
    // the last value only leaves the iteration (the back edge, the exit, after the loop)
    if ((x.uses as V[]).some(u => inH(u) && !u.op.terminator)) return null;
    return { op, ys };
  };
  params.forEach((p, i) => {
    if (p === ivp) return;
    const a = edges[back].args[i];
    if (a === p) invariantParams.add(p);
    else if (a.block === H && a.kind !== 'arg') {
      const red = reductionOf(p, a);
      if (red) {
        reduced.set(p, { x: a, ...red });
        running.add(p);
        for (let cur = p; cur !== a; ) running.add((cur = (cur.uses as V[]).find(u => inH(u) && !u.op.terminator)!));
      } else rec.set(p, a);
    } else refuse(`a carried value passed through (${p.ref})`);
  });
  // parameters whose back edges pass one value become one recurrence (lanes are normalized to that value), which is
  // right only if they also enter with one value: from p = 1, q = 2, then p = q = x, they differ in the first iteration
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
    const ok = SCALAR.has(v.kind) || LANEWISE[v.kind] || SHIFTS[v.kind] || isLoad(v.kind) || FULL_STORES.has(v.kind);
    if (!ok) refuse(/div|rem/.test(v.kind) ? `division (${v.kind})` : `op ${v.kind}`);
  }
  // rule 7: values used after the loop, or passed by the exit, come from the scalar loop's last iteration
  const liveOut = (H.values() as V[]).some(v => (v.uses as V[]).some(u => u.block !== H)) || edges[1 - back].args.some(a => a.block === H);
  const last = liveOut || reduced.size > 0 || T === null;

  // loop-variant values: the counter, carried values, loads, and what depends on them
  const variantMemo = new Map<V, boolean>();
  const variant = (v: V): boolean => {
    if (v.block !== H) return false;
    if (variantMemo.has(v)) return variantMemo.get(v)!;
    let r: boolean;
    if (v.kind === 'arg') r = !invariantParams.has(v);
    else if (isLoad(v.kind)) r = true;
    else r = (v.args as V[]).some(variant);
    variantMemo.set(v, r);
    return r;
  };
  if (n && variant(n)) refuse('a run-time count against a bound that changes in the loop');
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
    else if (x === ivp) r = { terms: [], m: 1, k: 0 };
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
  const loads = values.filter(v => isLoad(v.kind));
  const stores = values.filter(v => FULL_STORES.has(v.kind));
  if (!stores.length && !reduced.size) refuse('no stores and no reduction (a search)');
  // the lanes' width: of the accesses' values and the reductions
  const laneTypes = new Set([...loads.map(v => v.type), ...stores.map(v => v.arg(1).type)] as string[]);
  const ws = new Set([...laneTypes].map(x => BYTES[x]));
  if (ws.size > 1) refuse('accesses of different widths');
  for (const p of reduced.keys()) ws.add(BYTES[p.type as string]);
  if (ws.size > 1) refuse('a reduction of other lanes than the accesses');
  const W = [...ws][0];
  const VF = 16 / W;
  const widthOf = (v: V): number => NARROW_LOADS[v.kind]?.bytes ?? W;
  const accs = [...loads, ...stores];
  const bad = accs.find(v => !affine(v.arg(0))?.m);
  if (bad) refuse(`address not invariant + counter + constant (${bad.ref})`);
  // every access advances by U of its own elements per iteration
  const us = new Set<number>();
  for (const v of accs) {
    const B = affine(v.arg(0))!.m * S!,
      E = widthOf(v);
    if (B <= 0 || B % E) refuse(`stride ${B} is not a multiple of the element size ${E}`);
    us.add(B / E);
  }
  if (us.size > 1) refuse('accesses with different strides');
  const U = accs.length ? [...us][0] : 1;
  const F = U >= VF ? (U % VF === 0 ? 1 : refuse(`${U} copies per iteration do not fill vectors of ${VF}`)) : VF % U === 0 ? VF / U : refuse(`${U} copies per iteration do not divide ${VF} lanes`);
  const lastN = last ? 1 : 0;
  if (T !== null && Math.floor((T - lastN) / F) < MIN_VECTOR_TRIPS) refuse(`too few iterations (${T})`);

  // a stream: the invariant terms and the counter's coefficient (a byte array and an int array at constant
  // addresses are two streams, which the ranges or a test before the loop keep apart)
  const keyOf = (a: Affine): string => `${a.terms.map(id).sort((x, y) => x - y).join('+')}*${a.m}`;
  const accessOf = (v: V, c: number, pack: Pack | null): Access => {
    const a = affine(v.arg(0));
    if (!a || !a.m) refuse(`address not invariant + counter + constant (${v.ref})`);
    return { v, c, key: keyOf(a!), eff: a!.k + (v.attrs.offset as number) + c * a!.m * S!, bytes: widthOf(v), store: FULL_STORES.has(v.kind), pack };
  };

  // packs, from the seeds
  const memo = new Map<string, Pack>();
  const busy = new Set<string>();
  const accesses: Access[] = [];
  const normalize = (l: Lane): Lane => {
    let { v, c } = l;
    for (let n = 0; rec.has(v) && n < 64; n++) ((v = rec.get(v)!), (c = c - 1));
    if (c < -1) refuse('a value carried over more than one iteration');
    if (v === ivp) refuse('the counter used as data');
    if (running.has(v)) refuse(`a reduction's running value used as data (${v.ref})`);
    return { v, c };
  };
  const vecType = (v: V): string => {
    const ty = v.type as string;
    if (BYTES[ty] !== W) refuse(`lanes of ${ty} in a loop of ${W}-byte lanes`);
    return ty;
  };
  const pack = (raw: Lane[]): Pack => {
    const lanes = raw.map(normalize);
    const key = lanes.map(l => `${id(l.v)}@${l.c}`).join(',');
    const hit = memo.get(key);
    if (hit) return hit;
    if (busy.has(key)) refuse('a cycle through a carried value (a scan)');
    busy.add(key);
    const p = build(lanes);
    busy.delete(key);
    memo.set(key, p);
    return p;
  };
  const build = (lanes: Lane[]): Pack => {
    const v0 = lanes[0].v;
    // a carried value that is invariant after the first iteration: its first lane is the entering value
    if (lanes.some(l => l.c < 0) && !variant(v0)) refuse('a carried value that becomes invariant');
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
    if (isLoad(kind)) {
      const acc = lanes.map(l => accessOf(l.v, l.c, null));
      if (!acc.every((a, i) => a.key === acc[0].key && a.eff === acc[0].eff + i * a.bytes)) refuse('loads not consecutive in lane order');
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
      if (!chunk.every((a, j) => a.eff === chunk[0].eff + j * W)) refuse('stores not contiguous');
      const lanes = chunk.map(a => ({ v: a.v, c: a.c }));
      const value = pack(lanes.map(l => ({ v: l.v.arg(1), c: l.c })));
      const p: Pack = { kind: 'store', lanes, ops: [value], order: -1, key: chunk[0].key, eff: chunk[0].eff };
      for (const a of chunk) accesses.push({ ...a, pack: p });
      seeds.push(p);
    }
  }
  // the reductions' operands: L per iteration, F iterations, iteration-major
  const reds: Reduction[] = [];
  for (const [param, r] of reduced) {
    if (r.ys.length * F !== VF) refuse(`a reduction of ${r.ys.length} value(s) per iteration in vectors of ${VF} lanes`);
    const lanes: Lane[] = [];
    for (let c = 0; c < F; c++) for (const y of r.ys) lanes.push({ v: y, c });
    const seed = pack(lanes);
    reds.push({ param, x: r.x, op: r.op, type: param.type as 'i32' | 'i64', seed });
    seeds.push(seed);
  }
  // emission order: operands first, the seeds in the order of their first lane in the scalar body
  const lanePos = (l: Lane): number => l.c * values.length + (pos.get(l.v) ?? 0);
  const first = new Map<Pack, number>(seeds.map(s => [s, Math.min(...s.lanes.map(lanePos))]));
  seeds.sort((x, y) => first.get(x)! - first.get(y)!);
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
  const laneOf = new Map<string, { pack: Pack; lane: number }>();
  for (const p of order) if (p.kind !== 'store') p.lanes.forEach((l, i) => l.c >= 0 && laneOf.set(`${id(l.v)}@${l.c}`, { pack: p, lane: i }));
  // the scalar loop needs each carried value's last lane: a parameter that is used, of a value no pack computes, is
  // refused (unless nothing reads it, in loops whose values do not leave)
  for (const [q, x] of rec)
    if ((q.uses as V[]).length && !laneOf.has(`${id(x)}@${F - 1}`) && (last || (q.uses as V[]).some(u => u.block !== H))) refuse(`a carried value the vector loop does not compute (${q.ref})`);

  // interleaving: IL copies of the vector body per iteration of the vector loop, while enough iterations remain. A
  // run-time count is guarded by its counter advancing at least MIN_VECTOR_TRIPS·F·IL·S before the loop; that advance
  // must fit in 32 bits, or the guard's constant would wrap (to 0 for 2^32: every count would pass it, and the vector
  // loop run with no vector iterations) and no count could reach it anyway: take fewer copies, or none.
  const size = order.length + reds.length;
  const fits = (k: number) => T !== null || MIN_VECTOR_TRIPS * F * k * S < 2 ** 32;
  const IL = INTERLEAVE.find(k => (T === null || Math.floor((T - lastN) / (F * k)) >= MIN_VECTOR_TRIPS) && size * k <= MAX_INTERLEAVED && fits(k)) ?? 1;
  if (!fits(IL)) refuse(`a run-time count whose least vector advance (${MIN_VECTOR_TRIPS}·${F}·${IL}·${S}) does not fit in 32 bits`);
  const Tv = T === null ? null : Math.floor((T - lastN) / (F * IL)),
    rem = T === null ? null : T - Tv! * F * IL;

  // rule 2 within a stream; streams that meet: ranges or a test
  const groups = new Map<string, Group>();
  const all: Access[] = [...accesses];
  // loads that are in no pack (dead) are tested for bounds all the same: the scalar loop would trap on them
  for (const ld of loads) if (!accesses.some(a => a.v === ld)) for (let c = 0; c < F; c++) all.push(accessOf(ld, c, null));
  for (const a of all) {
    const af = affine(a.v.arg(0))!;
    const g = groups.get(a.key) ?? { key: a.key, terms: af.terms, m: af.m, kmin: af.k, reach: 0, end: 0, hasStore: false, range: { lo: Infinity, hi: -Infinity } };
    if (g.m !== af.m) refuse('a stream with two strides');
    g.kmin = Math.min(g.kmin, af.k);
    g.hasStore ||= a.store;
    const r = R.of(a.v.arg(0));
    const off = a.v.attrs.offset as number;
    g.range = g.range && r ? { lo: Math.min(g.range.lo, r.lo + off), hi: Math.max(g.range.hi, r.hi + off + a.bytes) } : null;
    groups.set(a.key, g);
  }
  for (const a of all) {
    const g = groups.get(a.key)!;
    g.reach = Math.max(g.reach, affine(a.v.arg(0))!.k - g.kmin + (a.v.attrs.offset as number) + a.bytes);
  }
  for (const g of groups.values()) {
    if (g.reach >= 2 ** 31) refuse('a stream spans more than 2^31 bytes');
    if (Tv !== null) {
      g.end = g.reach + (Tv * F * IL - 1) * g.m * S!;
      if (g.end >= 2 ** 31) refuse('a stream spans more than 2^31 bytes');
    }
  }
  const scalarBefore = (a: Access, b: Access): boolean => a.c < b.c || (a.c === b.c && pos.get(a.v)! < pos.get(b.v)!);
  const pairs: [string, string][] = [];
  for (let i = 0; i < accesses.length; i++)
    for (let j = i + 1; j < accesses.length; j++) {
      const a = accesses[i],
        b = accesses[j];
      if (!a.store && !b.store) continue;
      if (a.key !== b.key) continue;
      if (!(a.eff < b.eff + b.bytes && b.eff < a.eff + a.bytes)) continue;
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

  // cost: values per vector iteration against the scalar loop's for the same iterations (a narrow byte load is three
  // instructions; an accumulation per reduction; an address per stream, the counter, its test and the branch)
  const scalar = values.length * F;
  const narrow8 = order.filter(p => p.kind === 'load' && NARROW_LOADS[p.lanes[0].v.kind]?.bytes === 1).length;
  const vector = order.length + 2 * narrow8 + reds.length + groups.size + 3;
  if (vector >= scalar) refuse(`no gain (${vector} values per vector iteration, ${scalar} scalar)`);
  return {
    L, H, exit: edges[1 - back].block, back, iv: ivp, S: S!, T, rel, n, W, VF, F, IL, Tv, rem, last,
    rec, invariantParams, order, splats, recurs, reds, groups, pairs, laneOf, idOf: id, cost: { scalar, vector },
  };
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

/** an i32 value, or a constant as a number (folded while building) */
type NV = V | number;

function transform(fn: Fn<any>, p: Plan): AnyBlock {
  const { L, H, iv, S, W, VF, F, IL } = p;
  const per = F * IL;
  const P = ensurePreheader(fn, L);
  const jump = P.terminator as V;
  const args = (jump.edges as EdgeOf[])[0].args;
  const params = H.params as V[];
  const entering = new Map<V, V>(params.map((q, i) => [q, args[i]]));
  let bp = fn.builder(jump) as unknown as AnyBuilder;
  let jumped = false;
  const B = (b: AnyBuilder) => b as any;
  // values of the loop computed before it: invariant parameters are their entering values
  const hoisted = new Map<V, V>();
  const hoist = (v: V): V => {
    if (v.block !== H) return v;
    if (v.kind === 'arg') return entering.get(v)!;
    let h = hoisted.get(v);
    if (!h) hoisted.set(v, (h = copyValue(bp, v, hoist)));
    return h;
  };
  const i32 = (b: AnyBuilder, n: number): V => B(b)['i32.const']({ value: n | 0 });
  const i64 = (b: AnyBuilder, n: number | bigint): V => B(b)['i64.const']({ value: BigInt(n) });
  const val = (b: AnyBuilder, x: NV): V => (typeof x === 'number' ? i32(b, x) : x);
  const num = (v: V): NV => {
    const c = constU32(v);
    return c === null ? v : c | 0;
  };
  const add = (b: AnyBuilder, x: NV, y: NV): NV =>
    typeof x === 'number' && typeof y === 'number' ? (x + y) | 0 : x === 0 ? y : y === 0 ? x : B(b)['i32.add'](val(b, x), val(b, y));
  const sub = (b: AnyBuilder, x: NV, y: NV): NV => (typeof x === 'number' && typeof y === 'number' ? (x - y) | 0 : y === 0 ? x : B(b)['i32.sub'](val(b, x), val(b, y)));
  const mul = (b: AnyBuilder, x: NV, k: number): NV =>
    typeof x === 'number' ? Math.imul(x, k) : k === 1 ? x : pow2(k) ? B(b)['i32.shl'](x, i32(b, log2(k))) : B(b)['i32.mul'](x, i32(b, k));
  const and = (x: V | null, y: V): V => (x ? B(bp)['i32.and'](x, y) : y);

  // the counter's start, and the vector part: Tv vector iterations, the counter advancing by K·S = Tv·F·IL·S
  const init = num(entering.get(iv)!);
  let ok: V | null = null;
  let Tv: NV;
  if (p.Tv !== null) Tv = p.Tv;
  else {
    // the iterations that certainly continue: (n - init - 1) / S, all of them when the test is lt and n > init (lt_u,
    // lt_s: no value up to n wraps), or ne (each sum (k + 1)·S up to that count is in [1, n - init - 1], so it is not
    // n - init modulo 2^32); the vector part takes a multiple of F·IL of them
    // At least MIN_VECTOR_TRIPS vector iterations: n - init - 1 >= MIN·F·IL·S, for lt as a 64-bit difference of the
    // operands extended as the test reads them (so n <= init fails it), for ne as the u32 difference.
    const n = num(hoist(p.n!));
    const qOf = (b: AnyBuilder) => sub(b, sub(b, n, init), 1);
    let q: NV | null = null;
    const least = MIN_VECTOR_TRIPS * per * S;
    if (p.rel === 'ne') ok = B(bp)['i32.ge_u'](val(bp, (q = qOf(bp))), i32(bp, least));
    else {
      const ext = p.rel === 'lt_s' ? 'i64.extend_i32_s' : 'i64.extend_i32_u';
      const d = B(bp)['i64.sub'](B(bp)[ext](val(bp, n)), B(bp)[ext](val(bp, init)));
      ok = B(bp)['i64.gt_s'](d, i64(bp, least));
    }
    // a loop that runs too few times for the vector loop (fannkuch's copies of 10 elements) branches to the scalar loop
    // on the count alone; the bounds and overlap tests are a block of their own after it
    const PT = fn.addBlock(`${H.name}.vtest`, { after: H });
    bp.br(ok!, PT.to(), H.to(...args));
    jump.erase();
    jumped = true;
    bp = fn.builder(PT) as unknown as AnyBuilder;
    ok = null;
    q ??= qOf(bp);
    Tv = typeof q === 'number' ? (q >>> (log2(S) + log2(per))) | 0 : B(bp)['i32.shr_u'](q, i32(bp, log2(S) + log2(per)));
  }
  const KS = mul(bp, Tv, per * S);
  // the test: every stream in bounds, and the streams that may meet apart
  const lo = new Map<string, V>();
  const lo64 = new Map<string, V>();
  const hi64 = new Map<string, V>();
  const u64 = (x: V) => B(bp)['i64.extend_i32_u'](x);
  for (const g of p.groups.values()) {
    // the terms, plus m · init + kmin
    let a = add(bp, mul(bp, init, g.m), g.kmin);
    for (const t of g.terms) a = add(bp, a, hoist(t));
    const av = val(bp, a);
    lo.set(g.key, av);
    if (p.Tv !== null) {
      ok = and(ok, B(bp)['mem.inbounds'](av, { end: g.end }));
      if (p.pairs.some(([x, y]) => x === g.key || y === g.key)) {
        lo64.set(g.key, u64(av));
        hi64.set(g.key, B(bp)['i64.add'](lo64.get(g.key)!, i64(bp, g.end)));
      }
    } else {
      // the extent: reach + (Tv·F·IL - 1)·m·S bytes, in 64 bits; the end must not wrap and must be in bounds
      const B1 = g.m * S;
      const ext = B(bp)['i64.add'](i64(bp, g.reach - B1), B(bp)['i64.mul'](u64(val(bp, Tv)), i64(bp, per * B1)));
      const l64 = u64(av),
        h64 = B(bp)['i64.add'](l64, ext);
      lo64.set(g.key, l64);
      hi64.set(g.key, h64);
      ok = and(ok, B(bp)['i64.lt_u'](h64, i64(bp, 2n ** 32n)));
      ok = and(ok, B(bp)['mem.inbounds'](B(bp)['i32.wrap_i64'](h64), { end: 0 }));
    }
  }
  for (const [x, y] of p.pairs) {
    const apart = B(bp)['i32.or'](B(bp)['i64.le_u'](hi64.get(x)!, lo64.get(y)!), B(bp)['i64.le_u'](hi64.get(y)!, lo64.get(x)!));
    ok = and(ok, apart);
  }
  // everything the vector loop needs from before it is computed here, before the branch replaces the jump
  const splatScalars = p.splats.map(s => hoist(s.scalar!));
  // the vector loop's counter o counts the counter's advance times `unit`: the streams' common coefficient m (bytes,
  // so a stream's address is lo + o, as for clang's byte counters), or 1 when they differ (lo + o·m each)
  const ms = new Set([...p.groups.values()].map(g => g.m));
  const unit = ms.size === 1 ? [...ms][0] : 1;
  const KSv = val(bp, mul(bp, KS, unit));
  const ivAfter = val(bp, add(bp, init, KS));
  const VP = fn.addBlock(`${H.name}.vpre`, { after: H });
  const VH = fn.addBlock(`${H.name}.vec`, { after: VP });
  const VX = p.T === null || p.rem ? fn.addBlock(`${H.name}.vrem`, { after: VH }) : null;
  // (a loop without accesses and with an exact count needs no test)
  bp.br(ok ?? i32(bp, 1), VP.to(), H.to(...args));
  if (!jumped) jump.erase();

  // before the vector loop: splats, the carried packs' first values (the last lane is the one read), and the
  // reductions' accumulators (the entering value in lane 0, the identity elsewhere)
  const bv = fn.builder(VP) as unknown as AnyBuilder;
  p.splats.forEach((s, i) => (s.vec = simd(bv, s.simd!, [splatScalars[i]])));
  const recParam = new Map<V, V>([...p.rec].map(([q, x]) => [x, q]));
  const carryInit = p.recurs.map(r => simd(bv, `${SHAPE[r.scalar!.type as string]}.splat`, [entering.get(recParam.get(r.scalar!)!)!]));
  const accInit: V[] = [];
  for (const r of p.reds) {
    const shape = SHAPE[r.type];
    const idv = r.type === 'i32' ? i32(bv, Number(BigInt.asIntN(32, REDUCE[r.op].id))) : i64(bv, REDUCE[r.op].id);
    const ident = simd(bv, `${shape}.splat`, [idv]);
    accInit.push(simd(bv, `${shape}.replace_lane`, [ident, entering.get(r.param)!], { lane: 0 }));
  }
  const bh = fn.builder(VH) as unknown as AnyBuilder;
  const [o, ...rest] = typedParams(bh, VH, ['i32', ...p.recurs.map(() => 'v128' as ValType), ...accInit.map(() => 'v128' as ValType)]);
  const carries = rest.slice(0, p.recurs.length);
  const accs = rest.slice(p.recurs.length);
  bv.jump(VH.to(i32(bv, 0), ...carryInit, ...accInit));
  const ptrs = new Map<string, V>();
  const ptr = (key: string): V => {
    const x = ptrs.get(key) ?? val(bh, add(bh, lo.get(key)!, mul(bh, o, p.groups.get(key)!.m / unit)));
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
  // copy u of the body does iterations [u·F, (u+1)·F) of the vector iteration: its accesses are u·F·m·S bytes further
  const mem = (k: Pack, u: number) => {
    const g = p.groups.get(k.key!)!;
    return { offset: k.eff! - g.kmin + u * F * g.m * S, align: k.lanes[0].v.attrs.align };
  };
  const shuffle = [...Array(W).keys()].map(i => (VF - 1) * W + i).concat([...Array((VF - 1) * W).keys()].map(i => 16 + i));
  let prev = carries;
  let vec = new Map<Pack, V>();
  /** each reduction's operand packs, one per copy */
  const parts: V[][] = p.reds.map(() => []);
  // a sum of bytes (sieve's count): the IL copies' bytes are 16 consecutive ones, which one load and two pairwise
  // widening adds sum into four i32 lanes (exact: a lane's sum of four bytes needs 10 bits; which bytes a lane sums
  // does not matter to a sum), instead of IL loads widened to i32 lanes one by one
  const byteSums = new Map<Pack, number>();
  p.reds.forEach((r, i) => {
    const l0 = r.seed.lanes[0].v;
    const nar = r.seed.kind === 'load' && NARROW_LOADS[l0.kind];
    if (r.op === 'i32.add' && nar && nar.bytes === 1 && IL * VF === 16 && r.seed.lanes.every(l => (l.v.uses as V[]).length === 1) && !p.order.some(k => k.ops.includes(r.seed)))
      byteSums.set(r.seed, i);
  });
  for (let u = 0; u < IL; u++) {
    vec = new Map<Pack, V>();
    for (const k of p.order) {
      if (byteSums.has(k)) continue;
      const arg = (o: Pack): V => (o.kind === 'splat' ? o.vec! : vec.get(o)!);
      switch (k.kind) {
        case 'load': {
          const nar = NARROW_LOADS[k.lanes[0].v.kind];
          const at = ptr(k.key!);
          if (!nar) vec.set(k, B(bh)['v128.load'](at, mem(k, u)));
          else if (nar.bytes === 2) vec.set(k, simd(bh, `v128.load16x4_${nar.signed ? 's' : 'u'}`, [at], mem(k, u)));
          else {
            const s = nar.signed ? 's' : 'u';
            const w = simd(bh, 'v128.load32_zero', [at], mem(k, u));
            vec.set(k, simd(bh, `i32x4.extend_low_i16x8_${s}`, [simd(bh, `i16x8.extend_low_i8x16_${s}`, [w])]));
          }
          break;
        }
        case 'op':
          vec.set(k, simd(bh, k.simd!, k.ops.map(arg)));
          break;
        case 'shift':
          vec.set(k, simd(bh, k.simd!, [arg(k.ops[0]), scalar(k.scalar!)]));
          break;
        case 'store':
          B(bh)['v128.store'](ptr(k.key!), arg(k.ops[0]), mem(k, u));
          break;
        case 'recur':
          // the previous copy's (or vector iteration's) last lane, then this copy's first VF - 1
          vec.set(k, simd(bh, 'i8x16.shuffle', [prev[p.recurs.indexOf(k)], arg(k.ops[0])], { lanes: shuffle }));
          break;
      }
    }
    const operand = (o: Pack): V => (o.kind === 'splat' ? o.vec! : vec.get(o)!);
    p.reds.forEach((r, i) => byteSums.has(r.seed) || parts[i].push(operand(r.seed)));
    prev = p.recurs.map(r => vec.get(r.ops[0])!);
  }
  for (const [k, i] of byteSums) {
    const s = NARROW_LOADS[k.lanes[0].v.kind].signed ? 's' : 'u';
    const bytes = B(bh)['v128.load'](ptr(k.key!), mem(k, 0));
    parts[i].push(simd(bh, 'i32x4.extadd_pairwise_i16x8_s', [simd(bh, `i16x8.extadd_pairwise_i8x16_${s}`, [bytes])]));
  }
  // the copies' operands combined pairwise, then into the accumulator: one accumulation per vector iteration on the
  // loop-carried value (IL accumulators would be IL loop-carried registers, which the allocator rotated each iteration)
  p.reds.forEach((r, i) => {
    let xs = parts[i];
    while (xs.length > 1) xs = xs.flatMap((x, j) => (j % 2 ? [] : j + 1 < xs.length ? [simd(bh, REDUCE[r.op].simd, [x, xs[j + 1]])] : [x]));
    accs[i] = simd(bh, REDUCE[r.op].simd, [accs[i], xs[0]]);
  });
  const next = B(bh)['i32.add'](o, i32(bh, per * S * unit));
  const cond = B(bh)['i32.ne'](next, KSv);
  const exitArgs = ((H.terminator as V).edges as EdgeOf[])[1 - p.back].args;
  vectorBodies.add(VH);
  if (!VX) bh.br(cond, VH.to(next, ...prev, ...accs), p.exit.to(...exitArgs));
  else {
    bh.br(cond, VH.to(next, ...prev, ...accs), VX.to());
    // the remaining iterations in the scalar loop: the counter, each carried value's last lane, the reductions' values
    const bx = fn.builder(VX) as unknown as AnyBuilder;
    const reducedValue = new Map<V, V>();
    p.reds.forEach((r, i) => {
      const shape = SHAPE[r.type];
      const a = accs[i];
      let s = simd(bx, `${shape}.extract_lane`, [a], { lane: 0 });
      for (let l = 1; l < VF; l++) s = B(bx)[r.op](s, simd(bx, `${shape}.extract_lane`, [a], { lane: l }));
      reducedValue.set(r.param, s);
    });
    const idOf = p.idOf;
    const hargs = params.map(q => {
      if (q === iv) return ivAfter;
      const red = reducedValue.get(q);
      if (red) return red;
      const x = p.rec.get(q);
      const at = x && p.laneOf.get(`${idOf(x)}@${F - 1}`);
      if (at) return simd(bx, `${SHAPE[x!.type as string]}.extract_lane`, [vec.get(at.pack)!], { lane: at.lane });
      // an invariant parameter, or a carried value that nothing reads (plan refused the others)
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
      const count = r.Tv !== null ? `${r.Tv} vector + ${r.rem} scalar iterations` : `a run-time count (${r.rel})`;
      log?.push({
        fn: fn.name,
        loop: L.header.name,
        verdict: 'vectorized',
        reason: `${r.VF} lanes, ${r.F * r.IL} iteration(s) per vector iteration (${r.IL} interleaved), ${count}, ${r.recurs.length} carried, ${r.reds.length} reduced, ${tests} test(s) before the loop (${r.pairs.length} for overlap); ${r.cost.vector} values per vector iteration against ${r.cost.scalar}`,
      });
      changed = true;
      break; // the analysis is stale now
    }
    if (!changed) break;
  }
  return n;
}

/** the pass, with its decisions appended to `log` when one is given (compileMid's `vectorizeLog`) */
export const vectorizeLoopsTo = (log?: VectorizeDecision[]) =>
  tk
    .pass('vectorize-loops')
    .about('counted one-block loops get a 128-bit SIMD copy that runs when a test before the loop passes')
    .run(fn => void vectorizeFn(fn as Fn<any>, log));

export const vectorizeLoops = vectorizeLoopsTo();
