// opt/ranges.ts — unsigned ranges of the i32 values of a function of the wasm IR, with induction variables.
//
// A range is an interval [lo, hi] of u32 values that a value takes in every execution (null: unknown). It serves two
// clients: loop versioning of bounds checks (opt/checks.ts), which needs the largest address a loop's accesses reach,
// and the x86-64 selector, which folds `i32.add(x, c)` into an address only where x + c cannot wrap.
//
// Induction variables. A loop's header parameter p is an induction variable when its one back edge passes
// i32.add(p, s) with a constant step s, and its entering edges pass values of known ranges. The add may be a chain of
// adds of constants through parameters of blocks with one incoming edge (each is its edge's argument): an unrolled
// loop (opt/unroll.ts) passes p + s + s + … from its last copy, which is p + k·s. The loop's trip count
// comes from the latch's exit test: a `br` whose condition compares the next value n = p + s (or p itself) with a
// constant bound B (ne, eq, the orders, signed or unsigned; or n itself, which is n != 0). From the test and the
// initial value follows every value p takes in the header; for an `ne` test the step must divide the distance, and
// no value may wrap. The other parameters of the same loop with a constant step are derived: they take as many steps.
//
// Everything else: the usual transfer functions on intervals (add, sub, mul, shifts, and, or, rem, div, narrow
// loads, comparisons, select) in reverse postorder; block parameters that are not induction variables join their
// incoming arguments, and are widened to unknown when they keep changing.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, Fn, Loop } from '@go-go-golems/compiler-toolkit';

type V = AnyValue;
type AnyBlock = Block<any>;

export interface Range {
  lo: number;
  hi: number;
}
const MAX = 0xffffffff;
const pt = (x: number): Range => ({ lo: x, hi: x });
const join = (a: Range | null, b: Range | null): Range | null => (a && b ? { lo: Math.min(a.lo, b.lo), hi: Math.max(a.hi, b.hi) } : null);
const same = (a: Range | null | undefined, b: Range | null | undefined) => (!a && !b) || (!!a && !!b && a.lo === b.lo && a.hi === b.hi);
/** a u32 constant as a signed step (an add of 0xfffffff8 is a step of -8) */
const signed = (x: number): number => x | 0;

/** a constant i32 operand's value as u32, or null */
export function constU32(v: V): number | null {
  return v.kind === 'i32.const' ? v.attrs.value >>> 0 : null;
}

/** what an induction variable is */
export interface Induction {
  loop: Loop<AnyBlock>;
  /** the constant step per iteration (signed) */
  step: number;
  /** how many times the header runs at most per entry of the loop */
  trips: number;
  /**
   * whether it runs exactly `trips` times per entry: the counting parameter starts at one value, and the loop has no
   * exit but the latch's (one block)
   */
  exact: boolean;
}

export interface Ranges {
  /** the unsigned range of an i32 value, or null when unknown */
  of(v: V): Range | null;
  /** a loop header's parameter that is an induction variable, with its loop's trip count */
  induction(p: V): Induction | undefined;
  loops: ReturnType<typeof tk.std.loops>;
}

interface Edge {
  t: V;
  k: number;
  args: V[];
}

/** the edges into a block, as (terminator, edge index, arguments) */
function edgesInto(fn: Fn<any>): Map<AnyBlock, Edge[]> {
  const m = new Map<AnyBlock, Edge[]>(fn.blocks.map(b => [b, []]));
  for (const b of fn.blocks) {
    const t = b.terminator as V | null;
    if (!t || !t.targets) continue;
    (t.edges as { block: AnyBlock; args: V[] }[]).forEach((e, k) => m.get(e.block)?.push({ t, k, args: e.args }));
  }
  return m;
}

/**
 * x = p + a constant: through i32.add(y, const), i32.add(const, y) and i32.sub(y, const), and through the parameters
 * of blocks with one incoming edge (the parameter is that edge's argument); the constant (u32, modulo 2^32 like the
 * adds), else null.
 */
function stepOf(x: V, p: V, into: Map<AnyBlock, Edge[]>): number | null {
  let s = 0;
  for (let n = 0; n < 256; n++) {
    if (x === p) return s;
    if (x.kind === 'i32.sub' && constU32(x.arg(1)) !== null) {
      s = (s - constU32(x.arg(1))!) >>> 0;
      x = x.arg(0);
      continue;
    }
    if (x.kind === 'i32.add') {
      const k1 = constU32(x.arg(1)),
        k0 = constU32(x.arg(0));
      if (k1 === null && k0 === null) return null;
      s = (s + (k1 ?? k0)!) >>> 0;
      x = k1 !== null ? x.arg(0) : x.arg(1);
      continue;
    }
    if (x.kind !== 'arg' || !x.block) return null;
    const es = into.get(x.block as AnyBlock);
    const i = (x.block.params as V[]).indexOf(x);
    if (!es || es.length !== 1 || i < 0) return null;
    x = es[0].args[i];
  }
  return null;
}

type Rel = 'ne' | 'eq' | 'lt_u' | 'le_u' | 'gt_u' | 'ge_u' | 'lt_s' | 'le_s' | 'gt_s' | 'ge_s';
const NEG: Record<Rel, Rel> = {
  ne: 'eq', eq: 'ne', lt_u: 'ge_u', ge_u: 'lt_u', le_u: 'gt_u', gt_u: 'le_u', lt_s: 'ge_s', ge_s: 'lt_s', le_s: 'gt_s', gt_s: 'le_s',
};
const SWAP: Record<Rel, Rel> = {
  ne: 'ne', eq: 'eq', lt_u: 'gt_u', gt_u: 'lt_u', le_u: 'ge_u', ge_u: 'le_u', lt_s: 'gt_s', gt_s: 'lt_s', le_s: 'ge_s', ge_s: 'le_s',
};

/**
 * The values a header parameter p takes, from its initial range, its step, and the latch's test "continue while x
 * REL B" (x is p's next value n = p + step, or p itself): [lo, hi] and the header's trip count, or null.
 */
export function inductionRange(init: Range, step: number, rel: Rel, B: number, onNext: boolean): { r: Range; trips: number } | null {
  if (step === 0) return null;
  let signedTest = false;
  if (rel.endsWith('_s')) {
    // x > -1 (x >= 0, signed), counting down from a value below 2^31: the values stay in [0, init]
    if (rel === 'gt_s' && B === MAX && step < 0 && init.hi < 2 ** 31) {
      if (!onNext) return null;
      return { r: { lo: 0, hi: init.hi }, trips: Math.floor(init.hi / -step) + 1 };
    }
    // signed tests on values that stay in [0, 2^31) are the unsigned tests (checked below: no value reaches 2^31)
    if (init.hi >= 2 ** 31 || B >= 2 ** 31) return null;
    rel = rel.replace('_s', '_u') as Rel;
    signedTest = true;
  }
  if (rel === 'le_u') {
    if (B === MAX) return null;
    (rel = 'lt_u'), (B = B + 1);
  }
  if (rel === 'ge_u') {
    if (B === 0) return null;
    (rel = 'gt_u'), (B = B - 1);
  }
  if (rel === 'ne') {
    if (init.lo !== init.hi) return null;
    const a = init.lo;
    if (step > 0) {
      const d = (B - a) >>> 0;
      if (d === 0 || d % step) return null;
      const T = onNext ? d / step : d / step + 1;
      const hi = a + (T - 1) * step;
      if (hi > MAX) return null;
      return { r: { lo: a, hi }, trips: T };
    }
    const s = -step;
    const d = (a - B) >>> 0;
    if (d === 0 || d % s) return null;
    const T = onNext ? d / s : d / s + 1;
    const lo = a - (T - 1) * s;
    if (lo < 0) return null;
    return { r: { lo, hi: a }, trips: T };
  }
  if (rel === 'lt_u' && step > 0) {
    // the header sees the initial value, then values < B (next values that passed); none may wrap
    const top = onNext ? Math.max(init.hi, B - 1) : Math.max(init.hi, B - 1 + step);
    if (B === 0 || top + step > (signedTest ? 2 ** 31 - 1 : MAX)) return null;
    const trips = Math.max(1, Math.ceil((B - init.lo) / step) + (onNext ? 0 : 1));
    return { r: { lo: init.lo, hi: top }, trips };
  }
  if (rel === 'gt_u' && step < 0) {
    const s = -step;
    const bottom = onNext ? Math.min(init.lo, B + 1) : Math.min(init.lo, B + 1 - s);
    if (bottom < 0 || bottom - s < 0) return null;
    const trips = Math.max(1, Math.ceil((init.hi - B) / s) + (onNext ? 0 : 1));
    return { r: { lo: bottom, hi: init.hi }, trips };
  }
  return null;
}

/** the latch test of a loop as "continue while x REL B": x, the relation and the constant bound, or null */
function latchTest(L: Loop<AnyBlock>): { x: V; rel: Rel; B: number } | null {
  if (L.latches.length !== 1) return null;
  const t = L.latches[0].terminator as V | null;
  if (!t || t.kind !== 'br') return null;
  const [e0, e1] = t.edges as { block: AnyBlock }[];
  const back0 = e0.block === L.header,
    back1 = e1.block === L.header;
  if (back0 === back1) return null;
  // the other edge must leave the loop: else the latch branch does not decide the trip count
  if (L.body.includes((back0 ? e1 : e0).block)) return null;
  let c = t.arg(0) as V;
  let rel: Rel, x: V, B: number | null;
  if (c.kind === 'i32.eqz') ((rel = 'eq'), (x = c.arg(0)), (B = 0));
  else {
    const m = /^i32\.(ne|eq|lt_u|le_u|gt_u|ge_u|lt_s|le_s|gt_s|ge_s)$/.exec(c.kind);
    if (m) {
      rel = m[1] as Rel;
      const k1 = constU32(c.arg(1)),
        k0 = constU32(c.arg(0));
      if (k1 !== null) ((x = c.arg(0)), (B = k1));
      else if (k0 !== null) ((x = c.arg(1)), (B = k0), (rel = SWAP[rel]));
      else return null;
    } else ((rel = 'ne'), (x = c), (B = 0));
  }
  if (!back0) rel = NEG[rel];
  return { x, rel, B };
}

export function analyzeRanges(fn: Fn<any>): Ranges {
  const loops = tk.std.loops(fn);
  const into = edgesInto(fn);
  const R = new Map<V, Range | null>();
  const ivs = new Map<V, Induction>();
  const of = (v: V): Range | null => (constU32(v) !== null ? pt(constU32(v)!) : (R.get(v) ?? null));

  // per loop: its latch test and the parameter it counts
  interface LoopInfo {
    L: Loop<AnyBlock>;
    entering: Edge[];
    back: Edge | null;
    test: { x: V; rel: Rel; B: number } | null;
    trips: number | null;
    exact: boolean;
  }
  const info = new Map<AnyBlock, LoopInfo>();
  for (const L of loops.all) {
    const ins = into.get(L.header)!;
    const back = ins.filter(e => L.body.includes(e.t.block!));
    info.set(L.header, {
      L,
      entering: ins.filter(e => !L.body.includes(e.t.block!)),
      back: back.length === 1 ? back[0] : null,
      test: latchTest(L),
      trips: null,
      exact: false,
    });
  }
  const initRange = (li: LoopInfo, i: number): Range | null => {
    let r: Range | null = null;
    for (const e of li.entering) {
      const x = of(e.args[i]);
      if (!x) return null;
      r = r ? join(r, x) : x;
    }
    return r;
  };
  /** a header parameter's range: an induction variable's, or null (then the parameter joins its arguments) */
  const paramRange = (p: V, li: LoopInfo): Range | null | undefined => {
    if (!li.back || !li.entering.length) return undefined;
    const i = (li.L.header.params as V[]).indexOf(p);
    const next = li.back.args[i];
    const init = initRange(li, i);
    if (next === p) return init ?? undefined; // invariant parameter
    const st = stepOf(next, p, into);
    if (st === 0) return init ?? undefined; // invariant through the copies of an unrolled loop
    if (st === null || !init) return undefined;
    const step = signed(st);
    // the counting parameter: the latch tests its next value or itself
    if (li.test && (li.test.x === next || li.test.x === p)) {
      const r = inductionRange(init, step, li.test.rel, li.test.B, li.test.x === next);
      if (r) {
        li.trips = r.trips;
        li.exact = init.lo === init.hi && li.L.body.length === 1;
        ivs.set(p, { loop: li.L, step, trips: r.trips, exact: li.exact });
        return r.r;
      }
    }
    return undefined;
  };
  const derived = (p: V, li: LoopInfo): Range | null | undefined => {
    if (!li.back || li.trips === null) return undefined;
    const i = (li.L.header.params as V[]).indexOf(p);
    const st = stepOf(li.back.args[i], p, into);
    const init = initRange(li, i);
    if (st === null || st === 0 || !init) return undefined;
    const step = signed(st);
    const span = (li.trips - 1) * Math.abs(step);
    const r = step > 0 ? { lo: init.lo, hi: init.hi + span } : { lo: init.lo - span, hi: init.hi };
    if (r.lo < 0 || r.hi > MAX) return undefined;
    ivs.set(p, { loop: li.L, step, trips: li.trips, exact: li.exact });
    return r;
  };

  const { rpo } = tk.std.depthFirst(fn);
  const changes = new Map<V, number>();
  let changed = true;
  for (let round = 0; changed && round < 20; round++) {
    changed = false;
    for (const blk of rpo) {
      const li = info.get(blk);
      const params = (blk.params as V[]).filter(p => p.type === 'i32');
      const set = (p: V, r: Range | null) => {
        if (!same(R.get(p), r) || !R.has(p)) {
          if (R.has(p)) changes.set(p, (changes.get(p) ?? 0) + 1);
          R.set(p, r);
          changed = true;
        }
      };
      // a loop header's counting parameter first (it sets the trip count), then the derived ones, then the rest
      const known = new Map<V, Range | null>();
      if (li) {
        for (const p of params) {
          const r = paramRange(p, li);
          if (r !== undefined) known.set(p, r);
        }
        for (const p of params) {
          if (known.has(p)) continue;
          const r = derived(p, li);
          if (r !== undefined) known.set(p, r);
        }
      }
      for (const p of params) {
        if (known.has(p)) {
          set(p, known.get(p)!);
          continue;
        }
        let r: Range | null = null;
        let first = true;
        for (const e of into.get(blk)!) {
          const x = of(e.args[(blk.params as V[]).indexOf(p)]);
          r = first ? x : join(r, x);
          first = false;
          if (!r) break;
        }
        if ((changes.get(p) ?? 0) > 3) r = null; // widen
        set(p, r);
      }
      for (const v of blk.values() as V[]) {
        if (v.kind === 'arg' || v.type !== 'i32') continue;
        const r = transfer(v, of);
        if (!same(R.get(v), r) || !R.has(v)) {
          R.set(v, r);
          changed = true;
        }
      }
    }
  }
  // not a fixpoint after 20 rounds: the ranges may be too narrow, so none is given
  if (changed) return { of: v => (constU32(v) !== null ? pt(constU32(v)!) : null), induction: () => undefined, loops };
  return { of, induction: p => ivs.get(p), loops };
}

const bitsUp = (x: number): number => (x === 0 ? 0 : 2 ** Math.ceil(Math.log2(x + 1)) - 1);

/** the range of an i32 value from its operands' ranges */
function transfer(v: V, of: (v: V) => Range | null): Range | null {
  const a = () => of(v.arg(0));
  const b = () => of(v.arg(1));
  const k1 = () => constU32(v.arg(1));
  switch (v.kind) {
    case 'i32.const':
      return pt(v.attrs.value >>> 0);
    case 'i32.add': {
      const x = a(),
        y = b();
      if (x && y && x.hi + y.hi <= MAX) return { lo: x.lo + y.lo, hi: x.hi + y.hi };
      // every sum wraps (the smallest is at least 2^32): the values are the sums minus 2^32, still an interval. This
      // covers adding a negative constant (k >= 2^31) to a range that stays >= 2^32 - k, and clang's loops that count
      // a negative index up to 0 and add the end of an array to it (crc32's buffer, quicksort's fill)
      if (x && y && x.lo + y.lo > MAX) return { lo: x.lo + y.lo - 2 ** 32, hi: x.hi + y.hi - 2 ** 32 };
      return null;
    }
    case 'i32.sub': {
      const x = a(),
        y = b();
      return x && y && x.lo >= y.hi ? { lo: x.lo - y.hi, hi: x.hi - y.lo } : null;
    }
    case 'i32.mul': {
      const x = a(),
        y = b();
      return x && y && x.hi * y.hi <= MAX ? { lo: x.lo * y.lo, hi: x.hi * y.hi } : null;
    }
    case 'i32.shl': {
      const k = k1(),
        x = a();
      if (k === null || !x) return null;
      const m = 2 ** (k & 31);
      return x.hi * m <= MAX ? { lo: x.lo * m, hi: x.hi * m } : null;
    }
    case 'i32.shr_u': {
      const k = k1();
      if (k === null) return null;
      const x = a() ?? { lo: 0, hi: MAX };
      return { lo: x.lo >>> (k & 31), hi: x.hi >>> (k & 31) };
    }
    case 'i32.and': {
      const x = a(),
        y = b();
      const h = Math.min(x?.hi ?? MAX, y?.hi ?? MAX);
      return h === MAX ? null : { lo: 0, hi: h };
    }
    case 'i32.or':
    case 'i32.xor': {
      const x = a(),
        y = b();
      return x && y ? { lo: v.kind === 'i32.or' ? Math.max(x.lo, y.lo) : 0, hi: bitsUp(Math.max(x.hi, y.hi)) } : null;
    }
    case 'i32.rem_u': {
      const m = k1();
      if (m === null || m === 0) return null;
      return { lo: 0, hi: Math.min(m - 1, a()?.hi ?? MAX) };
    }
    case 'i32.div_u': {
      const m = k1();
      if (m === null || m === 0) return null;
      const x = a() ?? { lo: 0, hi: MAX };
      return { lo: Math.floor(x.lo / m), hi: Math.floor(x.hi / m) };
    }
    case 'i32.load8_u':
      return { lo: 0, hi: 255 };
    case 'i32.load16_u':
      return { lo: 0, hi: 65535 };
    case 'i32.clz':
    case 'i32.ctz':
    case 'i32.popcnt':
    case 'i64.clz':
    case 'i64.ctz':
    case 'i64.popcnt':
      return v.type === 'i32' ? { lo: 0, hi: 64 } : null;
    case 'mem.inbounds':
    case 'i32.eqz':
    case 'i64.eqz':
    case 'ref.is_null':
      return { lo: 0, hi: 1 };
    case 'memory.size':
      return { lo: 0, hi: 65536 };
    case 'select':
      return join(a(), b());
  }
  if (/^(i32|i64|f32|f64)\.(eq|ne|lt|gt|le|ge)/.test(v.kind)) return { lo: 0, hi: 1 };
  return null;
}

// ------------------------------------------------------------------------------------------------ signed ranges
//
// Signed ranges (CTK-013), beside the unsigned ones: the same analysis in the signed view of an i32, s32(v) in
// [-2^31, 2^31). It sees what the unsigned view cannot: values that pass through zero (a counter from -4080 up to 0,
// clang's loops over the end of an array) and sums of such a value and a positive one (`row + counter`), whose
// unsigned values neither all stay below 2^32 nor all wrap.
//
// Transfer functions work on the signed interval of each operand; a result that may leave [-2^31, 2^31) is unknown
// (signed overflow means wrapping, which the interval cannot follow). Where they do not overflow, the adds,
// subtractions, multiplications and left shifts have the "no signed wrap" fact (`nsw`, as LLVM calls it): the i32
// result is the exact integer result, so a backend may compute it in 64 bits on sign-extended operands and get the
// sign-extended result. Induction variables: a header parameter with a constant step and a latch test (ne, or a signed
// order; the unsigned orders are the unsigned analysis's), as in the unsigned analysis, with every value in the signed
// domain; derived parameters take the loop's trip count from either analysis. Every value's range is then met with
// what the unsigned analysis knows (an unsigned range below 2^31 or above it is a signed range too), so the signed
// analysis knows at least as much.

/** the signed view of an analysis: ranges of s32(v) */
export interface SignedRanges {
  /** the signed range of an i32 value: every s32(v) lies in [lo, hi] (-2^31 <= lo <= hi < 2^31), or null */
  of(v: V): Range | null;
  /** whether an i32.add, i32.sub, i32.mul or i32.shl never wraps as a signed operation (its operands' ranges prove it) */
  nsw(v: V): boolean;
  /** the unsigned analysis it was met with */
  unsigned: Ranges;
}

const SMIN = -(2 ** 31),
  SMAX = 2 ** 31 - 1;
const fits = (lo: number, hi: number): Range | null => (lo >= SMIN && hi <= SMAX ? { lo, hi } : null);
/** the signed range an unsigned range implies (the values all below 2^31, or all at or above it), or null */
export function signedOfUnsigned(r: Range | null): Range | null {
  if (!r) return null;
  if (r.hi < 2 ** 31) return r;
  if (r.lo >= 2 ** 31) return { lo: r.lo - 2 ** 32, hi: r.hi - 2 ** 32 };
  return null;
}
const meet = (a: Range | null, b: Range | null): Range | null => {
  if (!a) return b;
  if (!b) return a;
  const lo = Math.max(a.lo, b.lo),
    hi = Math.min(a.hi, b.hi);
  // empty: the value is never computed (dead code); keep one of them rather than an empty range
  return lo <= hi ? { lo, hi } : a;
};

/**
 * The signed version of inductionRange: the values a header parameter takes, from its initial signed range, its step
 * and the latch's test "continue while x REL B" (x is the next value or the parameter itself), every value in
 * [-2^31, 2^31) without wrapping; or null. Unsigned orders are left to the unsigned analysis.
 */
export function inductionRangeSigned(init: Range, step: number, rel: Rel, B: number, onNext: boolean): { r: Range; trips: number } | null {
  if (step === 0 || rel.endsWith('_u')) return null;
  let b = B | 0;
  if (rel === 'le_s') {
    if (b === SMAX) return null;
    (rel = 'lt_s'), (b = b + 1);
  }
  if (rel === 'ge_s') {
    if (b === SMIN) return null;
    (rel = 'gt_s'), (b = b - 1);
  }
  if (rel === 'ne') {
    if (init.lo !== init.hi) return null;
    const a = init.lo;
    const d = step > 0 ? b - a : a - b;
    const s = Math.abs(step);
    if (d <= 0 || d % s) return null;
    const T = onNext ? d / s : d / s + 1;
    const last = a + (T - 1) * step;
    return { r: step > 0 ? { lo: a, hi: last } : { lo: last, hi: a }, trips: T };
  }
  // from one initial value, the values are init + k*step: the extreme one is the last that passes the test
  const exact = init.lo === init.hi;
  if (rel === 'lt_s' && step > 0) {
    // the header sees the initial value, then values < b; the step after the largest must not wrap past 2^31 - 1
    const last = exact && b - 1 >= init.lo ? init.lo + Math.floor((b - 1 - init.lo) / step) * step : b - 1;
    const top = onNext ? Math.max(init.hi, last) : Math.max(init.hi, last + step);
    if (top + step > SMAX) return null;
    const trips = Math.max(1, Math.ceil((b - init.lo) / step) + (onNext ? 0 : 1));
    return { r: { lo: init.lo, hi: top }, trips };
  }
  if (rel === 'gt_s' && step < 0) {
    const s = -step;
    const last = exact && b + 1 <= init.hi ? init.hi - Math.floor((init.hi - b - 1) / s) * s : b + 1;
    const bottom = onNext ? Math.min(init.lo, last) : Math.min(init.lo, last - s);
    if (bottom - s < SMIN) return null;
    const trips = Math.max(1, Math.ceil((init.hi - b) / s) + (onNext ? 0 : 1));
    return { r: { lo: bottom, hi: init.hi }, trips };
  }
  return null;
}

/** the signed range of an i32 value from its operands' signed ranges, and whether it is an op without signed wrap */
function transferSigned(v: V, of: (v: V) => Range | null): { r: Range | null; nsw?: boolean } {
  const a = () => of(v.arg(0));
  const b = () => of(v.arg(1));
  const k1 = () => constU32(v.arg(1));
  const arith = (r: Range | null) => ({ r, nsw: !!r });
  switch (v.kind) {
    case 'i32.const':
      return { r: pt(v.attrs.value | 0) };
    case 'i32.add': {
      const x = a(),
        y = b();
      return arith(x && y ? fits(x.lo + y.lo, x.hi + y.hi) : null);
    }
    case 'i32.sub': {
      const x = a(),
        y = b();
      return arith(x && y ? fits(x.lo - y.hi, x.hi - y.lo) : null);
    }
    case 'i32.mul': {
      const x = a(),
        y = b();
      if (!x || !y) return { r: null };
      const c = [x.lo * y.lo, x.lo * y.hi, x.hi * y.lo, x.hi * y.hi];
      return arith(fits(Math.min(...c), Math.max(...c)));
    }
    case 'i32.shl': {
      const k = k1(),
        x = a();
      if (k === null || !x) return { r: null };
      const m = 2 ** (k & 31);
      return arith(fits(x.lo * m, x.hi * m));
    }
    case 'i32.shr_s': {
      const k = k1(),
        x = a();
      if (k === null || !x) return { r: null };
      const m = 2 ** (k & 31);
      return { r: { lo: Math.floor(x.lo / m), hi: Math.floor(x.hi / m) } };
    }
    case 'i32.shr_u': {
      const k = k1();
      if (k === null || (k & 31) === 0) return { r: null };
      const m = 2 ** (k & 31),
        x = a();
      if (x && x.lo >= 0) return { r: { lo: Math.floor(x.lo / m), hi: Math.floor(x.hi / m) } };
      return { r: { lo: 0, hi: Math.floor(0xffffffff / m) } };
    }
    case 'i32.and': {
      const x = a(),
        y = b();
      const hs = [x, y].filter(r => r && r.lo >= 0).map(r => r!.hi);
      return { r: hs.length ? { lo: 0, hi: Math.min(...hs) } : null };
    }
    case 'i32.or':
    case 'i32.xor': {
      const x = a(),
        y = b();
      if (!x || !y || x.lo < 0 || y.lo < 0) return { r: null };
      return { r: { lo: v.kind === 'i32.or' ? Math.max(x.lo, y.lo) : 0, hi: bitsUp(Math.max(x.hi, y.hi)) } };
    }
    case 'i32.rem_s': {
      const m = k1();
      if (m === null || m === 0) return { r: null };
      const M = Math.abs(m | 0) - 1,
        x = a() ?? { lo: SMIN, hi: SMAX };
      return { r: { lo: Math.max(-M, Math.min(0, x.lo)), hi: Math.min(M, Math.max(0, x.hi)) } };
    }
    case 'i32.div_s': {
      const m = k1();
      if (m === null || (m | 0) <= 0) return { r: null };
      const x = a() ?? { lo: SMIN, hi: SMAX };
      return { r: { lo: Math.trunc(x.lo / (m | 0)), hi: Math.trunc(x.hi / (m | 0)) } };
    }
    case 'i32.load8_s':
    case 'i32.extend8_s':
      return { r: { lo: -128, hi: 127 } };
    case 'i32.load16_s':
    case 'i32.extend16_s':
      return { r: { lo: -32768, hi: 32767 } };
    case 'select':
      return { r: join(a(), b()) };
  }
  return { r: null };
}

/** The signed ranges of a function's i32 values, met with the unsigned analysis R (made when not given). */
export function analyzeSignedRanges(fn: Fn<any>, R: Ranges = analyzeRanges(fn)): SignedRanges {
  const loops = R.loops;
  const into = edgesInto(fn);
  const S = new Map<V, Range | null>();
  const fromU = (v: V): Range | null => signedOfUnsigned(R.of(v));
  const of = (v: V): Range | null => (constU32(v) !== null ? pt(v.attrs.value | 0) : S.has(v) ? (S.get(v) ?? null) : fromU(v));

  interface LoopInfo {
    L: Loop<AnyBlock>;
    entering: Edge[];
    back: Edge | null;
    test: { x: V; rel: Rel; B: number } | null;
    trips: number | null;
  }
  const info = new Map<AnyBlock, LoopInfo>();
  for (const L of loops.all) {
    const ins = into.get(L.header)!;
    const back = ins.filter(e => L.body.includes(e.t.block!));
    // the trip count either analysis finds: the unsigned one's, if one of the header's parameters counts there
    const ut = (L.header.params as V[]).map(p => R.induction(p)).find(x => x)?.trips ?? null;
    info.set(L.header, {
      L,
      entering: ins.filter(e => !L.body.includes(e.t.block!)),
      back: back.length === 1 ? back[0] : null,
      test: latchTest(L),
      trips: ut,
    });
  }
  const initRange = (li: LoopInfo, i: number): Range | null => {
    let r: Range | null = null;
    for (const e of li.entering) {
      const x = of(e.args[i]);
      if (!x) return null;
      r = r ? join(r, x) : x;
    }
    return r;
  };
  const paramRange = (p: V, li: LoopInfo): Range | null | undefined => {
    if (!li.back || !li.entering.length) return undefined;
    const i = (li.L.header.params as V[]).indexOf(p);
    const next = li.back.args[i];
    const init = initRange(li, i);
    if (next === p) return init ?? undefined;
    const st = stepOf(next, p, into);
    if (st === 0) return init ?? undefined;
    if (st === null || !init) return undefined;
    if (li.test && (li.test.x === next || li.test.x === p)) {
      const r = inductionRangeSigned(init, signed(st), li.test.rel, li.test.B, li.test.x === next);
      if (r) {
        li.trips = li.trips === null ? r.trips : Math.min(li.trips, r.trips);
        return r.r;
      }
    }
    return undefined;
  };
  const derived = (p: V, li: LoopInfo): Range | null | undefined => {
    if (!li.back || li.trips === null) return undefined;
    const i = (li.L.header.params as V[]).indexOf(p);
    const st = stepOf(li.back.args[i], p, into);
    const init = initRange(li, i);
    if (st === null || st === 0 || !init) return undefined;
    const step = signed(st);
    const span = (li.trips - 1) * Math.abs(step);
    return (step > 0 ? fits(init.lo, init.hi + span) : fits(init.lo - span, init.hi)) ?? undefined;
  };

  const { rpo } = tk.std.depthFirst(fn);
  const changes = new Map<V, number>();
  const set = (v: V, r: Range | null): boolean => {
    r = meet(r, fromU(v));
    if (S.has(v) && same(S.get(v), r)) return false;
    if (S.has(v)) changes.set(v, (changes.get(v) ?? 0) + 1);
    S.set(v, r);
    return true;
  };
  let changed = true;
  for (let round = 0; changed && round < 20; round++) {
    changed = false;
    for (const blk of rpo) {
      const li = info.get(blk);
      const params = (blk.params as V[]).filter(p => p.type === 'i32');
      const known = new Map<V, Range | null>();
      if (li) {
        for (const p of params) {
          const r = paramRange(p, li);
          if (r !== undefined) known.set(p, r);
        }
        for (const p of params) {
          if (known.has(p)) continue;
          const r = derived(p, li);
          if (r !== undefined) known.set(p, r);
        }
      }
      for (const p of params) {
        let r: Range | null = null;
        if (known.has(p)) r = known.get(p)!;
        else {
          let first = true;
          for (const e of into.get(blk)!) {
            const x = of(e.args[(blk.params as V[]).indexOf(p)]);
            r = first ? x : join(r, x);
            first = false;
            if (!r) break;
          }
          if ((changes.get(p) ?? 0) > 3) r = null; // widen
        }
        if (set(p, r)) changed = true;
      }
      for (const v of blk.values() as V[]) {
        if (v.kind === 'arg' || v.type !== 'i32') continue;
        if (set(v, transferSigned(v, of).r)) changed = true;
      }
    }
  }
  // not a fixpoint after 20 rounds: only what the unsigned analysis knows
  if (changed) return { of: v => (constU32(v) !== null ? pt(v.attrs.value | 0) : fromU(v)), nsw: () => false, unsigned: R };
  const nsw = (v: V): boolean => v.type === 'i32' && /^i32\.(add|sub|mul|shl)$/.test(v.kind) && !!transferSigned(v, of).nsw;
  return { of, nsw, unsigned: R };
}
