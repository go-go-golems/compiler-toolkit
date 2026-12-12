// values.ts — facts keyed to SSA values (CTK-045 design §4): what is known about one value, attached to the value
// itself in a side table, VALUE_FACTS. facts.ts's facts are attributes of ops (`nsw`: this add does not wrap); these
// are properties of a value (it lies in a range), and a property that holds only on one path is attached to a `refine`
// of the value placed on that path (ir.ts).
//
// The table has no `follows`: when a pass replaces a value by another, the facts stay behind, and when it erases the
// value they are gone with it, so a fact can never come to describe a value it was not stated for. A clone copies
// them (the toolkit copies side tables): the copy computes the same value under the same conditions. Dropping a fact
// is always correct, only slower.
//
// `rangeOf` derives a signed range for an i32 or i64 value from its facts, its constant, and a few ops over values
// with ranges; simplify (opt/simplify.ts) folds the comparisons and overflow tests the ranges decide. `assertFacts`
// makes a copy of a function in which every fact is tested where its value is defined (a failed test reaches
// `unreachable`), so a run checks the facts a compilation relied on.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';

type V = AnyValue;

/** a signed range [lo, hi] of an i32 or i64 value */
export interface IntRange {
  lo: bigint;
  hi: bigint;
}

/** what is known about one SSA value */
export interface ValueFacts {
  /** its signed value lies in [lo, hi] (i32 or i64) */
  range?: IntRange;
  /** where a fact came from, for the validation of the facts a compilation used (CTK-045 §6.3): the condition of a
   * branch and the edge it took (0: the condition was not zero) */
  from?: { cond: V; edge: number };
}

/** the side table of value facts (no `follows`: a fact never moves to another value) */
export const VALUE_FACTS = tk.attr<ValueFacts>('mid.value-facts');

/** the facts of a value, or undefined */
export const factsOf = (v: V): ValueFacts | undefined => VALUE_FACTS.get(v);

const I32: IntRange = { lo: -(1n << 31n), hi: (1n << 31n) - 1n };
const I64: IntRange = { lo: -(1n << 63n), hi: (1n << 63n) - 1n };
/** every value of a type: the range that says nothing */
export const fullRange = (t: unknown): IntRange | null => (t === 'i32' ? I32 : t === 'i64' ? I64 : null);
const meet = (a: IntRange, b: IntRange): IntRange => ({ lo: a.lo > b.lo ? a.lo : b.lo, hi: a.hi < b.hi ? a.hi : b.hi });
const inside = (r: IntRange, t: IntRange): boolean => r.lo >= t.lo && r.hi <= t.hi;

/**
 * The signed range of an i32 or i64 value: from its facts, its constant, and the ops below over values with ranges
 * (at most `depth` values deep; block parameters are not followed). null when nothing is known beyond its type.
 * `used` collects the values whose facts the answer read.
 */
export function rangeOf(v: V, used?: Set<V>, depth = 6): IntRange | null {
  const t = v.type;
  const full = fullRange(t);
  if (!full) return null;
  let r: IntRange | null = null;
  const f = VALUE_FACTS.get(v);
  if (f?.range) {
    r = meet(full, f.range);
    used?.add(v);
  }
  const d = depth > 0 ? derived(v, used, depth - 1) : null;
  if (d) r = r ? meet(r, d) : d;
  return r && (r.lo !== full.lo || r.hi !== full.hi) ? r : null;
}

function derived(v: V, used: Set<V> | undefined, depth: number): IntRange | null {
  const k = v.kind;
  const arg = (i: number) => rangeOf(v.args[i] as V, used, depth);
  switch (k) {
    case 'i32.const':
    case 'i64.const': {
      const c = BigInt(v.attrs.value as number | bigint);
      return { lo: c, hi: c };
    }
    case 'refine':
      return arg(0);
    case 'i64.extend_i32_s':
      return arg(0) ?? I32;
    case 'i64.extend_i32_u': {
      const a = arg(0);
      return a && a.lo >= 0n ? a : { lo: 0n, hi: (1n << 32n) - 1n };
    }
    case 'i32.wrap_i64': {
      const a = arg(0);
      return a && inside(a, I32) ? a : null;
    }
    case 'i32.add':
    case 'i64.add':
    case 'i32.sub':
    case 'i64.sub': {
      const a = arg(0),
        b = arg(1);
      if (!a || !b) return null;
      const r = k.endsWith('add') ? { lo: a.lo + b.lo, hi: a.hi + b.hi } : { lo: a.lo - b.hi, hi: a.hi - b.lo };
      // a sum that may wrap says nothing
      return inside(r, fullRange(v.type)!) ? r : null;
    }
    case 'i32.and':
    case 'i64.and': {
      // a non-negative mask bounds the result
      const b = arg(1);
      return b && b.lo === b.hi && b.lo >= 0n ? { lo: 0n, hi: b.lo } : null;
    }
  }
  return null;
}

/** the comparisons a range decides, as functions of the two ranges: 1, 0, or null (undecided) */
const DECIDE: Record<string, (a: IntRange, b: IntRange) => 0 | 1 | null> = {
  lt_s: (a, b) => (a.hi < b.lo ? 1 : a.lo >= b.hi ? 0 : null),
  le_s: (a, b) => (a.hi <= b.lo ? 1 : a.lo > b.hi ? 0 : null),
  gt_s: (a, b) => (a.lo > b.hi ? 1 : a.hi <= b.lo ? 0 : null),
  ge_s: (a, b) => (a.lo >= b.hi ? 1 : a.hi < b.lo ? 0 : null),
  eq: (a, b) => (a.hi < b.lo || b.hi < a.lo ? 0 : a.lo === a.hi && b.lo === b.hi && a.lo === b.lo ? 1 : null),
  ne: (a, b) => (a.hi < b.lo || b.hi < a.lo ? 1 : a.lo === a.hi && b.lo === b.hi && a.lo === b.lo ? 0 : null),
};

/**
 * What the facts decide about v, a comparison (`i32.lt_s`, `i64.ne`, `i32.eqz`, …) or an overflow test
 * (`i32.add_overflow`, …): 0 or 1, or null. `used` collects the values whose facts it read.
 */
export function decideByFacts(v: V, used?: Set<V>): 0 | 1 | null {
  const k = v.kind;
  const dot = k.indexOf('.');
  const w = k.slice(0, dot),
    op = k.slice(dot + 1);
  if (w !== 'i32' && w !== 'i64') return null;
  if (op === 'eqz') {
    const a = rangeOf(v.args[0] as V, used);
    return a ? DECIDE.eq(a, { lo: 0n, hi: 0n }) : null;
  }
  if (op === 'add_overflow' || op === 'sub_overflow') {
    const a = rangeOf(v.args[0] as V, used),
      b = rangeOf(v.args[1] as V, used);
    if (!a || !b) return null;
    const r = op === 'add_overflow' ? { lo: a.lo + b.lo, hi: a.hi + b.hi } : { lo: a.lo - b.hi, hi: a.hi - b.lo };
    return inside(r, I32) ? 0 : null;
  }
  const d = DECIDE[op];
  if (!d) return null;
  const a = rangeOf(v.args[0] as V, used),
    b = rangeOf(v.args[1] as V, used);
  const full = fullRange(w)!;
  if (!a && !b) return null;
  return d(a ?? full, b ?? full);
}

/**
 * `i64.extend_i32_s(i32.wrap_i64(r))` is r when r's range fits in an i32 (QuickJS's overflow test `(int)r != r`):
 * the value it is, or null. `used` collects the values whose facts it read.
 */
export function extendOfWrapByFacts(v: V, used?: Set<V>): V | null {
  if (v.kind !== 'i64.extend_i32_s' || (v.args[0] as V).kind !== 'i32.wrap_i64') return null;
  const r = (v.args[0] as V).args[0] as V;
  const rr = rangeOf(r, used);
  return rr && inside(rr, I32) ? r : null;
}

/**
 * Test every range fact of fn where its value is defined: each value with one (not a block parameter) is followed by
 * `lo <= v && v <= hi`, and a failed test reaches `unreachable` (a trap). Returns the number of facts tested. Meant for
 * a copy of a function (`module.clone()`), run on the same inputs as the original.
 */
export function assertFacts(fn: Fn<any>): number {
  const withFacts = (fn.values() as V[]).filter(v => v.kind !== 'arg' && VALUE_FACTS.get(v)?.range && (v.type === 'i32' || v.type === 'i64'));
  for (const v of withFacts) {
    const B = v.block as Block<any>;
    const f = VALUE_FACTS.get(v)!.range!;
    // split v's block after v: the test, then the rest
    const vs = B.values() as V[];
    const ok = fn.addBlock(`${B.name}.fact${v.id}`, { after: B });
    for (const r of vs.slice(vs.indexOf(v) + 1)) r.moveTo(ok);
    const bad = fn.addBlock(`${B.name}.factfail${v.id}`, { after: ok });
    const b = fn.builder(B) as unknown as AnyBuilder;
    const w = v.type as string;
    const c = (x: bigint) => (w === 'i32' ? b['i32.const'](Number(x)) : b['i64.const'](x));
    const lo = b[`${w}.ge_s`](v, c(f.lo));
    const hi = b[`${w}.le_s`](v, c(f.hi));
    b.br(b['i32.and'](lo, hi), ok.to(), bad.to());
    (fn.builder(bad) as unknown as AnyBuilder).unreachable();
  }
  return withFacts.length;
}
