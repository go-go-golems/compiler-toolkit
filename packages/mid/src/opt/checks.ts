// opt/checks.ts — fewer bounds checks, after the bounds legalization (legalize.ts) put a `mem.check` before
// every access. Three passes on mid, target-independent (x86-64's checked build and RV32 run them), each
// exact: the module traps where and when the legalized one does, with the same stores done before the trap. The
// interpreter checks that (`npm run spec -- --legalize bounds,checks`): a legalized module runs in strict mode, in
// which an access that no check covered fails as a bug (ir.ts, accessEa).
//
// The address of a check is split into a base and a constant: i32.add chains with i32.const operands on top of a base
// value (or of nothing, for constant addresses), the constant modulo 2^32 as i32.add computes it.
//
//   merge-checks       Checks of one base in one block, between which nothing can be observed (no store, call,
//                      global.set, memory or table operation, and no other trap), become one `mem.checks` at the
//                      place of the first: its members are exactly the checks it replaces, so it traps exactly when
//                      one of them would, only earlier, which nothing can observe.
//   dominated-checks   A check whose condition a dominating check implies is removed. A passed check of (base, c)
//                      with end E (u32(base + c) + E <= memsize) implies one of (base, c') with end e' when
//                      c <= c' and (c' - c) + e' <= E, also under wrapping. Memory never shrinks, so this holds
//                      across stores, calls and memory.grow.
//   version-loops      An innermost loop whose checks' addresses are a loop-invariant base plus a part of known
//                      range (induction variables, constants, masks; opt/ranges.ts; a part of known signed range,
//                      such as a counter from -4080 up to 0, when every address it gives stays above the base:
//                      CTK-013) runs in two versions: the
//                      preheader tests, per base, `mem.inbounds(base, max part + end)`, and runs a copy of the loop
//                      without those checks when every test passes, the original loop otherwise. Hoisting a check
//                      without a copy would trap before the loop's earlier iterations have done their stores.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, Loop } from '@go-go-golems/compiler-toolkit';
import { LOADS } from '../opcodes.ts';
import { analyzeRanges, analyzeSignedRanges, constU32 } from './ranges.ts';
import type { Ranges, SignedRanges } from './ranges.ts';
import { V128_ACCESS_KINDS } from '../ir.ts';
import { canClone, cloneLoop, ensurePreheader } from './clone.ts';

type V = AnyValue;
type AnyBlock = Block<any>;
type Item = [c: number, end: number];

/** the base of constant addresses */
const CONST = Symbol('const');
type Base = V | typeof CONST;

/** an address as a base and a constant modulo 2^32 */
export function splitAddress(a: V): { base: Base; c: number } {
  let c = 0;
  let x: V = a;
  for (;;) {
    const k = constU32(x);
    if (k !== null) return { base: CONST, c: (c + k) >>> 0 };
    if (x.kind !== 'i32.add') return { base: x, c };
    const k0 = constU32(x.arg(0)),
      k1 = constU32(x.arg(1));
    if (k1 !== null) ((c = (c + k1) >>> 0), (x = x.arg(0)));
    else if (k0 !== null) ((c = (c + k0) >>> 0), (x = x.arg(1)));
    else return { base: x, c };
  }
}

/** the checks a check value makes, as (base, items) */
function itemsOf(v: V): { base: Base; items: Item[] } {
  if (v.kind === 'mem.check') {
    const { base, c } = splitAddress(v.arg(0));
    return { base, items: [[c, v.attrs.offset + v.attrs.bytes]] };
  }
  const { base, c } = splitAddress(v.arg(0));
  return { base, items: (v.attrs.items as Item[]).map(([d, e]) => [(c + d) >>> 0, e]) };
}

/** whether a fact (c0, E0) implies the check (c, e) */
const covers = ([c0, E0]: Item, [c, e]: Item): boolean => c >= c0 && c - c0 + e <= E0;

/** drop the items another item implies; the rest, sorted */
function minimal(items: Item[]): Item[] {
  // two distinct items cannot imply each other, so after removing duplicates the filter keeps one of each class
  const uniq = [...new Map(items.map(i => [`${i[0]}:${i[1]}`, i])).values()];
  return uniq.filter((it, i) => !uniq.some((o, j) => j !== i && covers(o, it))).sort((a, b) => a[0] - b[0]);
}

const isCheck = (v: V): boolean => v.kind === 'mem.check' || v.kind === 'mem.checks';
const READS: ReadonlySet<string> = new Set<string>([
  ...LOADS, ...[...V128_ACCESS_KINDS].filter(k => k !== 'v128.store' && k !== 'v128.store_lane'), 'global.get', 'memory.size', 'mem.inbounds',
]);
/** whether something between two checks makes trapping at the first instead of the second observable */
const barrier = (v: V): boolean => !v.pure && !isCheck(v) && !READS.has(v.kind) && v.kind !== 'arg';

/** the operand that stands for a base, built where b is (an i32.const 0 for constant addresses) */
const baseValue = (b: AnyBuilder, base: Base): V => (base === CONST ? b['i32.const'](0) : base);

// ------------------------------------------------------------------------------------------------ merge-checks

export const mergeChecks = tk
  .pass('merge-checks')
  .doc({ summary: 'checks of one base in a block with nothing observable between them become one mem.checks' })
  .run(fn => {
    for (const blk of fn.blocks as AnyBlock[]) {
      let groups = new Map<Base, { first: V; members: V[]; items: Item[] }>();
      const flush = () => {
        for (const [base, g] of groups) {
          if (g.members.length < 2) continue;
          const b = fn.builder(g.first) as unknown as AnyBuilder;
          b['mem.checks'](baseValue(b, base), { items: minimal(g.items) });
          for (const m of g.members) m.erase();
        }
        groups = new Map();
      };
      for (const v of blk.values() as V[]) {
        if (barrier(v)) {
          flush();
          continue;
        }
        if (!isCheck(v)) continue;
        const { base, items } = itemsOf(v);
        // the fast path adds the largest c + end to the base: keep it a positive 32-bit displacement
        if (items.some(([c, e]) => c >= 2 ** 31 || c + e >= 2 ** 31)) continue;
        const g = groups.get(base);
        if (g) (g.members.push(v), g.items.push(...items));
        else groups.set(base, { first: v, members: [v], items: [...items] });
      }
      flush();
    }
  });

// ------------------------------------------------------------------------------------------------ dominated-checks

export const dominatedChecks = tk
  .pass('dominated-checks')
  .doc({ summary: 'remove checks that a dominating check implies (memory never shrinks)' })
  .run(fn => {
    const dom = tk.std.dominators(fn);
    const kids = new Map<AnyBlock, AnyBlock[]>();
    for (const [c, p] of dom.idom) if (c !== p) kids.set(p as AnyBlock, [...(kids.get(p as AnyBlock) ?? []), c as AnyBlock]);
    const facts = new Map<Base, Item[]>();
    const walk = (blk: AnyBlock) => {
      const added: [Base, number][] = [];
      for (const v of blk.values() as V[]) {
        if (!isCheck(v)) continue;
        const { base, items } = itemsOf(v);
        const known = facts.get(base) ?? [];
        const left = items.filter(it => !known.some(f => covers(f, it)));
        if (!left.length) {
          v.erase();
          continue;
        }
        if (v.kind === 'mem.checks' && left.length < items.length) {
          const { c } = splitAddress(v.arg(0));
          v.setAttr('items', left.map(([d, e]) => [(d - c) >>> 0, e]));
        }
        if (!facts.has(base)) facts.set(base, []);
        facts.get(base)!.push(...left);
        added.push([base, left.length]);
      }
      for (const k of kids.get(blk) ?? []) walk(k);
      for (const [base, n] of added.reverse()) facts.get(base)!.splice(-n, n);
    };
    walk(fn.entry as AnyBlock);
  });

// ------------------------------------------------------------------------------------------------ version-loops

/** the blocks that are the headers of versioned loops (both versions), so a pass does not version them again */
const VERSIONED = new WeakSet<AnyBlock>();

/**
 * an address in loop L as an invariant base plus a part in [lo, hi] (exact when the sum stays below 2^32), or null. Two
 * parts add when their sums all stay below 2^32 or all wrap: the address is base + part modulo 2^32 either way. A part
 * may be negative where it comes from a signed range (`signed()`, the signed analysis, made when first needed): the
 * address is still base + part modulo 2^32, and versionOne takes it only where every address's part is >= 0.
 */
function decompose(a: V, L: Loop<AnyBlock>, R: Ranges, signed: () => SignedRanges): { base: Base; lo: number; hi: number } | null {
  const k = constU32(a);
  if (k !== null) return { base: CONST, lo: k, hi: k };
  if (!L.contains(a)) return { base: a, lo: 0, hi: 0 };
  if (a.kind === 'i32.add') {
    const x = decompose(a.arg(0), L, R, signed),
      y = decompose(a.arg(1), L, R, signed);
    // the parts' sums either all stay below 2^32 or all wrap (then each is the sum minus 2^32, as i32.add computes it)
    const wraps = x && y && x.lo + y.lo >= 2 ** 32 ? 2 ** 32 : 0;
    if (x && y && (x.base === CONST || y.base === CONST) && x.hi + y.hi - wraps < 2 ** 32)
      return { base: x.base === CONST ? y.base : x.base, lo: x.lo + y.lo - wraps, hi: x.hi + y.hi - wraps };
  }
  const r = R.of(a) ?? signed().of(a);
  return r ? { base: CONST, lo: r.lo, hi: r.hi } : null;
}

const innermost = (L: Loop<AnyBlock>, all: Loop<AnyBlock>[]): boolean => !all.some(o => o !== L && L.body.includes(o.header));

/**
 * version one loop of fn if one qualifies; whether it did. Only checks in blocks the entry reaches are hoisted: the
 * copy has only those (cloneLoop copies the loop's blocks in reverse postorder), while the loops can have others (an
 * unreached block that branches to itself is a loop; one that jumps into a loop is in its body).
 */
function versionOne(fn: Fn<any>): boolean {
  const R = analyzeRanges(fn);
  let S: SignedRanges | null = null;
  const signed = (): SignedRanges => (S ??= analyzeSignedRanges(fn, R));
  const { rpo } = tk.std.depthFirst(fn);
  const reached = new Set(rpo);
  for (const L of R.loops.all as Loop<AnyBlock>[]) {
    if (VERSIONED.has(L.header) || !innermost(L, R.loops.all as Loop<AnyBlock>[])) continue;
    const need = new Map<Base, number>();
    const hoisted: V[] = [];
    for (const v of L.values() as V[]) {
      if (!isCheck(v) || !reached.has(v.block!)) continue;
      const d = decompose(v.arg(0), L, R, signed);
      if (!d) continue;
      // per item, the addresses u32(base + part + c): the part's range moved by c, which must not wrap for some values
      // and not for others (all wrapping is exact: clang's merged checks of a negative index plus an array's end)
      const items: Item[] = v.kind === 'mem.check' ? [[0, v.attrs.offset + v.attrs.bytes]] : v.attrs.items;
      let n = 0;
      for (const [c, e] of items) {
        const wraps = d.lo + c >= 2 ** 32 ? 2 ** 32 : 0;
        if (!wraps && d.hi + c >= 2 ** 32) n = Infinity;
        // a negative part (a signed range): base + part + c could fall below the base and wrap; not hoisted
        if (!wraps && d.lo + c < 0) n = Infinity;
        n = Math.max(n, d.hi + c - wraps + e);
      }
      if (n >= 2 ** 32) continue;
      need.set(d.base, Math.max(need.get(d.base) ?? 0, n));
      hoisted.push(v);
    }
    if (!hoisted.length || !canClone(L)) {
      VERSIONED.add(L.header);
      continue;
    }
    const P = ensurePreheader(fn, L);
    const copy = cloneLoop(fn, L, rpo);
    for (const v of hoisted) copy.values.get(v)!.erase();
    const jump = P.terminator as V;
    const b = fn.builder(jump) as unknown as AnyBuilder;
    let ok: V | null = null;
    for (const [base, n] of need) {
      const t = b['mem.inbounds'](baseValue(b, base), { end: n });
      ok = ok ? b['i32.and'](ok, t) : t;
    }
    const args = (jump.edges as { args: V[] }[])[0].args;
    b.br(ok!, copy.header.to(...args), L.header.to(...args));
    jump.erase();
    VERSIONED.add(L.header);
    VERSIONED.add(copy.header);
    return true;
  }
  return false;
}

export const versionLoops = tk
  .pass('version-loops')
  .doc({ summary: 'innermost loops whose checks have invariant bases and ranged offsets run without them when a preheader test passes' })
  .run(fn => {
    for (let n = 0; n < 64 && versionOne(fn as Fn<any>); n++);
  });

/**
 * the ops of mid that only this optimization makes (a target that runs it must select them; RV32's
 * legalization lists them as legal once it runs checkOpt)
 */
export const CHECK_OPT_OPS: readonly string[] = ['mem.checks', 'mem.inbounds'];

/** the bounds-check optimization, in order: merge, remove dominated, version loops, remove dominated again */
export const checkOpt = tk.seq(mergeChecks, dominatedChecks, versionLoops, dominatedChecks);
