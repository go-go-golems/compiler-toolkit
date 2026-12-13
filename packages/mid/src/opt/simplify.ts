// opt/simplify.ts — constant folding, algebraic simplification and control-flow cleanup on mid: what ctk-c's tree
// passes `fold` and `peep` (its opt.ts) did, written once for every front end (design §7.1). It runs until nothing
// changes:
//
//   fold        a numeric op whose operands are constants becomes the constant its eval computes (Wasm's semantics,
//               numeric.ts), unless it traps or a fact it carries is violated (POISON: left for run time);
//   identities  x + 0, x * 1, x & -1, x | 0, x ^ 0, x << 0, x - x, x ^ x, x & x … ; constants to the right of
//               commutative ops; x - c as x + (-c); (x + a) + b as x + (a + b); multiplications by powers of two and
//               divisions and remainders by them as shifts and masks (signed ones rounding toward zero); divisions
//               and remainders by other constants as multiplications by a magic number (divide.ts); inverted
//               comparisons for `eqz`;
//   rotates     (x << k) | (x >> (w - k)) and its variants as `rotl`/`rotr` (exact under Wasm's shift semantics, the
//               counts taken modulo the width; mid's SSA makes "the same x" one value);
//   addresses   `ptr.add(p, c)` with c ≥ 0 and `inbounds` or `nuw` folded into a load's or store's offset (design §4.3:
//               valid by the fact; without it the backend proves what it can), `ptr.add` chains of constants merged;
//               a constant split off an index, `ptr.add(p, x + c)` as `ptr.add(ptr.add(p, x), c)`, so that the
//               accesses at p + x + c for several c share p + x (and, for 0 < c ≤ OptOptions.lowestObject on an
//               `inbounds` sum, take c into their offsets: the outer sum is `nuw`, see there). Not for a static
//               object's address p: legalizeMid puts that in the offset, with the whole index as the address;
//   bytes       four byte loads assembling a little-endian word as one i32.load, four byte stores of one as one
//               i32.store, masks before narrow stores dropped; small constant-size copies as loads and stores;
//   branches    a branch or switch on a constant becomes a jump, `br (eqz x)` swaps its edges, `br (x != 0)` tests x;
//               a branch whose two edges meet at once (or through a block of a few pure values) becomes a `select`;
//   the CFG     blocks nothing reaches go, a jump to a block only it reaches merges the two, edges skip blocks that
//               only forward a jump, block parameters every edge gives the same value go, and so do dead ones;
//   dce         pure values nothing uses; frame slots only written (their stores go too).
//   value facts comparisons and overflow tests that the ranges of values with facts (values.ts) decide, and
//               `extend_s(wrap(r))` as r where r's range fits an i32; only where a fact was read, each fold reported to
//               OptOptions.onFact; a `refine` of a constant is the constant, one nothing reads goes (CTK-045).
//
// Facts. A value a rule makes carries a fact only where the rule shows that it holds (x - c as x + (-c) keeps `nsw`
// for c ≠ MIN; a power-of-two multiplication keeps its facts as a shift); otherwise the new value has none, which is
// always correct. A rule never makes a POISON value reach something it did not reach before.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { BINARY, UNARY } from '../numeric.ts';
import { POISON } from '../facts.ts';
import { LOADS, STORES } from '../opcodes.ts';
import { V128_ACCESS_KINDS } from '../ir.ts';
import { VALUE_FACTS, decideByFacts, extendOfWrapByFacts } from '../values.ts';
import { divideByConstant } from './divide.ts';
import { attrsOf, constValue, dce, deadSlots, edgesOf, i32Of, intConst, intOf, isConst, jumpAlong, makeConst, removeRedundantParams, simplifyCfg } from './util.ts';
import type { AnyBlock, AnyFn, OptOptions, V } from './util.ts';

const NUMERIC: ReadonlySet<string> = new Set([...Object.keys(UNARY), ...Object.keys(BINARY)]);
const ACCESSES: ReadonlySet<string> = new Set([...LOADS, ...STORES, ...V128_ACCESS_KINDS]);
const STORE_KINDS: ReadonlySet<string> = new Set([...STORES, 'v128.store', 'v128.store_lane']);
const COMMUTATIVE: ReadonlySet<string> = new Set(['add', 'mul', 'and', 'or', 'xor', 'eq', 'ne']);
/** a comparison with its operands swapped */
const SWAPPED: Record<string, string> = {
  eq: 'eq', ne: 'ne', lt_s: 'gt_s', gt_s: 'lt_s', le_s: 'ge_s', ge_s: 'le_s', lt_u: 'gt_u', gt_u: 'lt_u', le_u: 'ge_u', ge_u: 'le_u',
};
/** an integer comparison's negation */
const INVERSE: Record<string, string> = {
  eq: 'ne', ne: 'eq', lt_s: 'ge_s', ge_s: 'lt_s', gt_s: 'le_s', le_s: 'gt_s', lt_u: 'ge_u', ge_u: 'lt_u', gt_u: 'le_u', le_u: 'gt_u',
};
/** x cmp x */
const REFLEXIVE: Record<string, number> = { eq: 1, ne: 0, lt_s: 0, gt_s: 0, le_s: 1, ge_s: 1, lt_u: 0, gt_u: 0, le_u: 1, ge_u: 1 };
/** ops whose result is 0 or 1 */
const BOOLEAN = /^(i32|i64)\.(eqz|eq|ne|[lg][te]_[su])$|^(f32|f64)\.(eq|ne|[lg][te])$/;

const width = (w: string): number => (w === 'i32' ? 32 : 64);
const isPow2 = (c: bigint): boolean => c > 0n && (c & (c - 1n)) === 0n;
const log2 = (c: bigint): number => c.toString(2).length - 1;
/** c fits the signed range of w */
const fitsSigned = (w: string, c: bigint): boolean => BigInt.asIntN(width(w), c) === c;

/** the facts nsw and nuw of v that are set, for a value computing the same as v */
function wrapFacts(v: V, keep: { nsw?: boolean; nuw?: boolean } = { nsw: true, nuw: true }): Record<string, boolean> {
  const f: Record<string, boolean> = {};
  if (keep.nsw && v.attrs.nsw) f.nsw = true;
  if (keep.nuw && v.attrs.nuw) f.nuw = true;
  return f;
}
const make = (b: AnyBuilder, kind: string, args: V[], attrs: Record<string, unknown> = {}): V =>
  Object.keys(attrs).length ? (b as any)[kind](...args, attrs) : (b as any)[kind](...args);

// ------------------------------------------------------------------ folding

/** the constant v computes when its operands are constants, or null */
function fold(v: V): V | null {
  if (!NUMERIC.has(v.kind) || !v.args.length || !(v.args as V[]).every(isConst)) return null;
  let r: unknown;
  try {
    r = (v.op.spec.eval as (a: unknown[], at: unknown, ctx: unknown) => unknown)((v.args as V[]).map(constValue), v.attrs, null);
  } catch {
    return null; // it traps: left for run time
  }
  if (r === POISON) return null;
  return makeConst(v.fn.builder(v) as unknown as AnyBuilder, v.type as string, r);
}

// ------------------------------------------------------------------ value facts (values.ts)

/**
 * a comparison or overflow test the value facts decide, as a constant; `extend_s(wrap(r))` as r when r's range fits
 * an i32 — only where a fact was read (a range from constants and ops alone is left to the other rules), each use
 * reported to OptOptions.onFact
 */
function byFacts(v: V): V | null {
  const used = new Set<V>();
  const r = extendOfWrapByFacts(v, used);
  if (r && used.size) {
    onFact?.(v, [...used]);
    return r;
  }
  used.clear();
  const d = decideByFacts(v, used);
  if (d === null || !used.size) return null;
  onFact?.(v, [...used]);
  return (v.fn.builder(v) as unknown as AnyBuilder)['i32.const'](d);
}

// ------------------------------------------------------------------ rotates

/** v = x << k and u = x >>> (w - k) (k a value or a constant), for a rotate of x left by k: [x, k]. With `or` any k
 * works (k ≡ 0 gives x | x = x); with `xor` only a constant k ≢ 0, whose halves have no bit in common */
function rotatePair(w: string, l: V, r: V, constOnly: boolean): [V, V] | null {
  if (l.kind !== `${w}.shl` || r.kind !== `${w}.shr_u` || l.args[0] !== r.args[0]) return null;
  const x = l.args[0] as V,
    k = l.args[1] as V,
    k2 = r.args[1] as V;
  const bits = BigInt(width(w));
  const a = intOf(k),
    c = intOf(k2);
  if (a !== null && c !== null) return ((a + c) % bits + bits) % bits === 0n && a % bits !== 0n ? [x, k] : null;
  if (constOnly) return null;
  // k2 = w - k, or (-k) & (w - 1), or (w - k) & (w - 1)
  let n = k2;
  if (n.kind === `${w}.and` && intOf(n.args[1] as V) === bits - 1n) n = n.args[0] as V;
  if (n.kind === `${w}.sub` && n.args[1] === k) {
    const s = intOf(n.args[0] as V);
    if (s !== null && (s === bits || s === 0n)) return [x, k];
  }
  return null;
}

/** or/xor of the two halves of a rotate: rotl(x, k) */
function rotate(v: V): V | null {
  const w = v.kind.slice(0, 3);
  const [a, b] = v.args as V[];
  const xor = v.kind.endsWith('xor');
  const p = rotatePair(w, a, b, xor) ?? rotatePair(w, b, a, xor);
  if (!p) return null;
  return make(v.fn.builder(v) as unknown as AnyBuilder, `${w}.rotl`, p);
}

// ------------------------------------------------------------------ little-endian bytes

/** the terms of an `or` tree */
function orTerms(v: V, out: V[], depth = 0): V[] {
  if (v.kind === 'i32.or' && depth < 4 && (depth === 0 || v.uses.length === 1)) {
    orTerms(v.args[0] as V, out, depth + 1);
    orTerms(v.args[1] as V, out, depth + 1);
  } else out.push(v);
  return out;
}
/** a byte load, shifted left: its load and shift */
function byteTerm(t: V): { load: V; shift: number } | null {
  let shift = 0;
  if (t.kind === 'i32.shl' && i32Of(t.args[1] as V) !== null) {
    shift = i32Of(t.args[1] as V)! & 31;
    t = t.args[0] as V;
  }
  if (t.kind !== 'i32.load8_u' || t.attrs.volatile) return null;
  return { load: t, shift };
}
/** whether no value between a and b (both in one block, a first) writes or calls */
function quietBetween(a: V, b: V): boolean {
  const vs = a.block!.values() as V[];
  const i = vs.indexOf(a),
    j = vs.indexOf(b);
  if (i < 0 || j < 0 || i > j) return false;
  for (let k = i + 1; k < j; k++) {
    const e = vs[k]!.spec.effect;
    if (e === 'write' || e === 'call') return false;
  }
  return true;
}
/** p[o] | p[o+1] << 8 | p[o+2] << 16 | p[o+3] << 24 as one unaligned i32.load (it traps exactly when one byte would) */
function loadWord(v: V): V | null {
  const terms = orTerms(v, []);
  if (terms.length !== 4) return null;
  const bs = terms.map(byteTerm);
  if (bs.some(x => !x)) return null;
  const lo = bs.find(x => x!.shift === 0);
  if (!lo) return null;
  const p = lo.load.args[0],
    o = lo.load.attrs.offset as number;
  if (!bs.every(x => x!.load.args[0] === p && (x!.load.attrs.offset as number) === o + x!.shift / 8 && x!.load.block === v.block)) return null;
  if (new Set(bs.map(x => x!.shift)).size !== 4) return null;
  const vs = v.block!.values() as V[];
  const first = bs.map(x => x!.load).sort((x, y) => vs.indexOf(x) - vs.indexOf(y))[0]!;
  if (!quietBetween(first, v)) return null;
  return (v.fn.builder(v) as unknown as AnyBuilder)['i32.load'](p, { offset: o, align: 0 });
}
/** four byte stores of v, v >> 8, v >> 16, v >> 24 at consecutive offsets, one after the other: one i32.store */
function storeWord(s: V): boolean {
  if (s.kind !== 'i32.store8' || s.attrs.volatile) return false;
  const vs = s.block!.values() as V[];
  // the store and the next three values with an effect (pure values may lie between)
  const run: V[] = [];
  for (let i = vs.indexOf(s); i < vs.length && run.length < 4; i++) if (!vs[i]!.pure) run.push(vs[i]!);
  if (run.length < 4) return false;
  const p = s.args[0],
    x = s.args[1] as V,
    o = s.attrs.offset as number;
  const parts = run.map(t => {
    if (t.kind !== 'i32.store8' || t.attrs.volatile || t.args[0] !== p) return null;
    let y = t.args[1] as V,
      shift = 0;
    if (y.kind === 'i32.shr_u' && i32Of(y.args[1] as V) !== null) {
      shift = i32Of(y.args[1] as V)! & 31;
      y = y.args[0] as V;
    }
    return y === x ? { off: (t.attrs.offset as number) - o, shift } : null;
  });
  if (!parts.every((q, k) => q && q.off === k && q.shift === 8 * k)) return false;
  (s.fn.builder(run[3]!) as unknown as AnyBuilder)['i32.store'](p, x, { offset: o, align: 0 });
  for (const t of run) t.erase();
  return true;
}

// ------------------------------------------------------------------ the rules

/** a value to replace v with, or null; for stores (no result) true when it was replaced in place */
function rewrite(v: V): V | null | true {
  const k = v.kind;
  if (NUMERIC.has(k)) {
    const f = fold(v);
    if (f) return f;
    if (valueFacts) {
      const r = byFacts(v);
      if (r) return r;
    }
    return arith(v);
  }
  switch (k) {
    case 'refine':
      // a fact about a constant says nothing the constant does not
      return isConst(v.args[0] as V) ? (v.args[0] as V) : null;
    case 'i32.add_overflow':
    case 'i32.sub_overflow':
      return valueFacts ? byFacts(v) : null;
    case 'select': {
      const [a, b, c] = v.args as V[];
      if (a === b) return a;
      const kc = intOf(c);
      if (kc !== null) return kc !== 0n ? a : b;
      if (c.kind === 'i32.eqz') return make(v.fn.builder(v) as unknown as AnyBuilder, 'select', [b, a, c.args[0] as V]);
      return null;
    }
    case 'ptr.toint':
      return v.args[0].kind === 'ptr.fromint' ? (v.args[0].args[0] as V) : null;
    case 'ptr.fromint':
      return v.args[0].kind === 'ptr.toint' ? (v.args[0].args[0] as V) : null;
    case 'ptr.add': {
      const [p, off] = v.args as V[];
      const c = i32Of(off);
      if (c === 0) return p;
      if (c !== null && p.kind === 'ptr.add' && i32Of(p.args[1] as V) !== null) {
        const b = v.fn.builder(v) as unknown as AnyBuilder;
        const c1 = i32Of(p.args[1] as V)!;
        // both inbounds: the sum is in the object as the outer one was; both nuw with non-negative constants: no wrap
        const facts: Record<string, boolean> = {};
        if (v.attrs.inbounds && p.attrs.inbounds) facts.inbounds = true;
        if (v.attrs.nuw && p.attrs.nuw && c >= 0 && c1 >= 0 && c + c1 <= 0x7fffffff) facts.nuw = true;
        return make(b, 'ptr.add', [p.args[0] as V, b['i32.const']((c + c1) | 0)], facts);
      }
      // ptr.add(p, x + c) as ptr.add(ptr.add(p, x), c) (the header, addresses)
      if (off.kind === 'i32.add' && p.kind !== 'global.addr') {
        const k = i32Of(off.args[1] as V);
        if (k !== null && k !== 0) {
          const b = v.fn.builder(v) as unknown as AnyBuilder;
          const q = make(b, 'ptr.add', [p, off.args[0] as V], {});
          const nuw = !!v.attrs.inbounds && k > 0 && k <= lowestObject;
          return make(b, 'ptr.add', [q, off.args[1] as V], nuw ? { nuw: true } : {});
        }
      }
      return null;
    }
  }
  if (ACCESSES.has(k)) return access(v);
  if (k === 'memory.copy') return copy(v);
  return null;
}

/** the largest constant-size `memory.copy` expanded into loads and stores */
export const COPY_MAX = 32;

/**
 * `memory.copy(d, s, n)` with a constant n ≤ COPY_MAX as loads of 8, 4, 2 and 1 bytes, all before the stores (an
 * overlap reads what memmove reads), at byte alignment (mid's copy has none). Only where an access out of bounds is
 * undefined (OptOptions.memoryUB): Wasm's copy checks both ranges before writing, the stores may write part of the
 * destination before trapping. CTK-014's prototype on the tree took Embench's wikisort (66 % memory.copy) from 7.0 to
 * 2.2 times the reference's instructions.
 */
function copy(v: V): true | null {
  const n = i32Of(v.args[2] as V);
  if (!memoryUB || n === null || n <= 0 || n > COPY_MAX) return null;
  const [d, s] = v.args as V[];
  const b = v.fn.builder(v) as unknown as AnyBuilder;
  const parts: { off: number; w: number; x: V }[] = [];
  for (let off = 0; off < n; ) {
    const w = n - off >= 8 ? 8 : n - off >= 4 ? 4 : n - off >= 2 ? 2 : 1;
    const ld = w === 8 ? 'i64.load' : w === 4 ? 'i32.load' : w === 2 ? 'i32.load16_u' : 'i32.load8_u';
    parts.push({ off, w, x: b[ld](s, { offset: off, align: 0 }) });
    off += w;
  }
  for (const { off, w, x } of parts) b[w === 8 ? 'i64.store' : w === 4 ? 'i32.store' : w === 2 ? 'i32.store16' : 'i32.store8'](d, x, { offset: off, align: 0 });
  v.erase();
  return true;
}

/** an access whose address is `ptr.add(p, c)` with c ≥ 0 and `inbounds` or `nuw` reads p with c in its offset; narrow
 * stores without their mask */
function access(v: V): V | true | null {
  const a = v.args[0] as V;
  const fn = v.fn;
  // with inbounds the sum does not wrap; nor does a static object's address plus a constant below 2^32
  const base = a.kind === 'ptr.add' ? (a.args[0] as V) : null;
  const c0 = a.kind === 'ptr.add' ? i32Of(a.args[1] as V) : null;
  if (base && c0 !== null && (a.attrs.inbounds || a.attrs.nuw || (base.kind === 'global.addr' && c0 >= 0 && (base.attrs.addr >>> 0) + c0 <= 0xffffffff))) {
    const c = c0;
    const o = v.attrs.offset as number;
    if (c !== null && c >= 0 && o + c <= 0xffffffff) {
      const attrs = { ...attrsOf(v), offset: o + c };
      const b = fn.builder(v) as unknown as AnyBuilder;
      const out = make(b, v.kind, [a.args[0] as V, ...(v.args as V[]).slice(1)], attrs);
      if (STORE_KINDS.has(v.kind)) {
        v.erase();
        return true;
      }
      return out;
    }
  }
  if (STORE_KINDS.has(v.kind)) {
    const x = v.args[1] as V;
    const bits = v.kind.endsWith('store8') ? 8n : v.kind.endsWith('store16') ? 16n : v.kind === 'i64.store32' ? 32n : 0n;
    if (bits && (x.kind === 'i32.and' || x.kind === 'i64.and')) {
      const m = intOf(x.args[1] as V);
      const mask = (1n << bits) - 1n;
      if (m !== null && (m & mask) === mask) {
        make(fn.builder(v) as unknown as AnyBuilder, v.kind, [a, x.args[0] as V], attrsOf(v));
        v.erase();
        return true;
      }
    }
    if (storeWord(v)) return true;
  }
  return null;
}

/** the integer rules (fold has been tried) */
/**
 * x is a block parameter and `next` its argument on some edge into x's block: next is x's value for the next iteration
 * of a loop (`j - 1` for `j`). `(x + a) + b` then stays as it is: folded to `x + (a + b)` it would keep x live past next,
 * so both are live on the back edge, which then copies (quicksort's `j + 1` after its `do j--; while (…)` loop folded
 * to the previous j; phase 4b). Computing the sum from next costs the same instruction.
 */
function carriedStep(x: V, next: V): boolean {
  if (x.kind !== 'arg') return false;
  const B = x.block as AnyBlock;
  const j = (B.params as V[]).indexOf(x);
  for (const P of B.preds as AnyBlock[]) for (const e of edgesOf(P.terminator as V | null)) if (e.block === B && e.args[j] === next) return true;
  return false;
}

/** the bits of 2.0 in f32 and f64 */
const TWO: Record<string, number | bigint> = { 'f32.const': 0x40000000, 'f64.const': 0x4000000000000000n };

function arith(v: V): V | null {
  const k = v.kind;
  const w = k.slice(0, 3);
  // x * 2 as x + x: both are the exact double of x rounded once (NaN, the infinities and -0 alike), an addition in
  // place of a multiplication (apps/js's mandel: 2 * zr, CTK-JS-014)
  if ((k === 'f64.mul' || k === 'f32.mul') && v.args.length === 2) {
    const [x, y] = v.args as V[];
    const two = (c: V): boolean => c.kind === `${w}.const` && c.attrs.bits === TWO[c.kind];
    if (two(y) || two(x)) {
      const z = two(y) ? x : y;
      return make(v.fn.builder(v) as unknown as AnyBuilder, `${w}.add`, [z, z]);
    }
  }
  if (w !== 'i32' && w !== 'i64') return null;
  const op = k.slice(4);
  const fn = v.fn;
  const B = () => fn.builder(v) as unknown as AnyBuilder;
  const C = (n: number | bigint) => intConst(B(), w, n);
  if (v.args.length === 1) {
    const x = v.args[0] as V;
    if (op === 'eqz') {
      const r = x.kind.slice(4);
      if (x.kind.startsWith(w) && r in INVERSE) return make(B(), `${w}.${INVERSE[r]}`, x.args as V[]);
      if (w === 'i32' && x.kind === 'i32.eqz' && BOOLEAN.test((x.args[0] as V).kind)) return x.args[0] as V;
    }
    if (k === 'i32.wrap_i64' && (x.kind === 'i64.extend_i32_s' || x.kind === 'i64.extend_i32_u')) return x.args[0] as V;
    return null;
  }
  if (v.args.length !== 2) return null;
  let [x, y] = v.args as V[];
  // constants to the right
  if (isConst(x) && !isConst(y)) {
    if (COMMUTATIVE.has(op)) {
      v.swapArgs();
      [x, y] = [y, x];
    } else if (op in SWAPPED) return make(B(), `${w}.${SWAPPED[op]}`, [y, x]);
  }
  const ky = intOf(y);
  const bits = BigInt(width(w));
  const all = (1n << bits) - 1n;
  const norm = (n: bigint) => BigInt.asIntN(width(w), n);
  if (x === y) {
    if (op === 'sub' || op === 'xor') return C(0);
    if (op === 'and' || op === 'or') return x;
    if (op in REFLEXIVE) return B()['i32.const'](REFLEXIVE[op]);
  }
  switch (op) {
    case 'add':
      if (ky === 0n) return x;
      if (ky !== null && x.kind === k && intOf(x.args[1] as V) !== null && !carriedStep(x.args[0] as V, x)) {
        const a = intOf(x.args[1] as V)!;
        const s = a + ky;
        const nsw = !!(v.attrs.nsw && x.attrs.nsw && fitsSigned(w, s));
        return make(B(), k, [x.args[0] as V, C(s)], nsw ? { nsw: true } : {});
      }
      return null;
    case 'sub':
      if (ky === 0n) return x;
      if (ky !== null && norm(-ky) !== ky) return make(B(), `${w}.add`, [x, C(-ky)], wrapFacts(v, { nsw: true }));
      return null;
    case 'mul':
      if (ky === 0n) return C(0);
      if (ky === 1n) return x;
      if (ky !== null && isPow2(ky) && log2(ky) < width(w) - 1) return make(B(), `${w}.shl`, [x, C(log2(ky))], wrapFacts(v));
      if (ky !== null && x.kind === `${w}.add` && intOf(x.args[1] as V) !== null) {
        const b = B();
        return make(b, `${w}.add`, [make(b, k, [x.args[0] as V, intConst(b, w, ky)]), intConst(b, w, intOf(x.args[1] as V)! * ky)]);
      }
      return null;
    case 'and':
      if (ky === 0n) return C(0);
      if (ky !== null && (ky & all) === all) return x;
      if (ky !== null && x.kind === k && intOf(x.args[1] as V) !== null) return make(B(), k, [x.args[0] as V, C(intOf(x.args[1] as V)! & ky)]);
      return null;
    case 'or':
      if (ky === 0n) return x;
      if (ky !== null && (ky & all) === all) return C(-1);
      return rotate(v) ?? (w === 'i32' ? loadWord(v) : null);
    case 'xor':
      if (ky === 0n) return x;
      return rotate(v);
    case 'shl':
      if (ky !== null && ky % bits === 0n) return x;
      // (x + a) << k = (x << k) + (a << k) in wrapping arithmetic: constants outward, so addresses share a base
      if (ky !== null && x.kind === `${w}.add` && intOf(x.args[1] as V) !== null && x.uses.length === 1) {
        const b = B();
        // the count as Wasm takes it, masked to [0, bits): a negative constant's remainder would shift the other way
        // (PR #16 review)
        const s = ky & (bits - 1n);
        return make(b, `${w}.add`, [make(b, k, [x.args[0] as V, intConst(b, w, s)]), intConst(b, w, intOf(x.args[1] as V)! << s)]);
      }
      return null;
    case 'shr_s':
    case 'shr_u':
    case 'rotl':
    case 'rotr':
      return ky !== null && ky % bits === 0n ? x : null;
    case 'div_u':
      if (ky !== null && isPow2(BigInt.asUintN(width(w), ky))) return make(B(), `${w}.shr_u`, [x, C(log2(BigInt.asUintN(width(w), ky)))], v.attrs.exact ? { exact: true } : {});
      return ky !== null ? divideByConstant(B(), w as 'i32' | 'i64', op, x, ky, !!v.attrs.exact) : null;
    case 'div_s':
    case 'rem_s':
      // by 2^k: (x + (2^k - 1 if x < 0, else 0)) >> k, rounding toward zero; the remainder x - that << k
      if (ky !== null && isPow2(ky) && log2(ky) > 0 && log2(ky) < width(w) - 1) {
        const b = B();
        const n = log2(ky);
        const bias = make(b, `${w}.shr_u`, [make(b, `${w}.shr_s`, [x, intConst(b, w, width(w) - 1)]), intConst(b, w, width(w) - n)]);
        const sum = make(b, `${w}.add`, [x, bias]);
        if (op === 'div_s') return make(b, `${w}.shr_s`, [sum, intConst(b, w, n)]);
        return make(b, `${w}.sub`, [x, make(b, `${w}.and`, [sum, intConst(b, w, -ky)])]);
      }
      return ky !== null ? divideByConstant(B(), w as 'i32' | 'i64', op, x, ky, !!v.attrs.exact) : null;
    case 'rem_u':
      if (ky !== null && isPow2(BigInt.asUintN(width(w), ky))) return make(B(), `${w}.and`, [x, C(BigInt.asUintN(width(w), ky) - 1n)]);
      return ky !== null ? divideByConstant(B(), w as 'i32' | 'i64', op, x, ky, false) : null;
    case 'ne':
      // (a cmp b) != 0 is the comparison itself
      if (ky === 0n && w === 'i32' && BOOLEAN.test(x.kind)) return x;
      return null;
    case 'eq':
      if (ky === 0n) return make(B(), `${w}.eqz`, [x]);
      return null;
    case 'lt_u':
      if (ky === 0n) return B()['i32.const'](0);
      return null;
    case 'ge_u':
      if (ky === 0n) return B()['i32.const'](1);
      return null;
  }
  return null;
}

// ------------------------------------------------------------------ branches

/** a branch or switch to simplify: whether it changed */
/** at most this many values (constants not counted) move into a branch's block on one side to make it a select */
const SPECULATE_MAX = 4;

interface Arm {
  J: AnyBlock;
  args: V[];
  moved: V[];
}
/** an edge of a branch in block `from` as it reaches a join: directly, or through a block of its own (see selects) */
function arms(e: { block: AnyBlock; args: V[] }, from: AnyBlock): Arm[] {
  const out: Arm[] = [{ J: e.block, args: e.args, moved: [] }];
  const B = e.block;
  const t = B.terminator as V | null;
  if (B === from || t?.kind !== 'jump' || (B.params as V[]).length || (B.preds as AnyBlock[]).length !== 1) return out;
  const vs = (B.values() as V[]).slice(0, -1);
  if (vs.every(v => v.pure) && vs.filter(v => !isConst(v)).length <= SPECULATE_MAX) {
    const j = edgesOf(t)[0]!;
    out.push({ J: j.block, args: j.args, moved: vs });
  }
  return out;
}

/**
 * `br c, J(a…), J(b…)` as `jump J(select(a, b, c)…)`, also where an edge reaches J through a block of its own whose
 * few values are pure: they move before the branch (if-conversion of a diamond or a triangle; a pure value may run where
 * it did not: a violated fact makes POISON, which `select` passes on only when it selects it). Not for a branch with
 * a hint, which says the branch predicts well.
 */
function selects(t: V): boolean {
  if (t.attrs.hint !== undefined) return false;
  const from = t.block as AnyBlock;
  const es = edgesOf(t);
  for (const a of arms(es[0]!, from))
    for (const b of arms(es[1]!, from)) {
      if (a.J !== b.J || a.J === from || carried(a.J, a.args.map((x, i) => x !== b.args[i]), t.args[0] as V)) continue;
      for (const v of [...a.moved, ...b.moved]) v.moveTo(from);
      const bb = t.fn.builder(t) as unknown as AnyBuilder;
      const c = t.args[0] as V;
      const args = a.args.map((x, i) => (x === b.args[i] ? x : bb.select(x, b.args[i]!, c)));
      bb.jump(a.J.to(...args));
      t.erase();
      return true;
    }
  return false;
}

/**
 * Whether a join's parameters that would be selects (`which`) go round a loop through their own condition: J passes one
 * on an edge back to a block laid out before it (the CFG cleanup lays blocks out in reverse postorder, so that is a back
 * edge), and the branch's condition `c` depends on the parameter that edge feeds. A select there puts the compare and the
 * cmov on the loop's chain of dependences, where a branch the processor predicts costs nothing (aha-mont64's modul64,
 * `if ((x | t) >= z) { x -= z; y++; }`, ran 1.9 times slower as cmov); LLVM's x86 backend turns such cmovs back into
 * branches for the same reason. A condition that does not read the carried value (huffbench's `if (code[c] & mask)
 * bout |= 1`, a bit of the data) is often unpredictable, and the select only adds a cmov to the chain: it stays a select
 * (phase 4b; phase 4a's rule kept every carried select a branch, and huffbench went from 1.24 to 1.49).
 */
function carried(J: AnyBlock, which: boolean[], c: V): boolean {
  const ps = (J.params as V[]).filter((_, i) => which[i]);
  if (!ps.length) return false;
  const blocks = J.fn.blocks as AnyBlock[];
  const at = blocks.indexOf(J);
  for (const e of edgesOf(J.terminator as V)) {
    if (blocks.indexOf(e.block) > at) continue;
    const fed = e.args.flatMap((x, m) => (ps.includes(x) ? [(e.block.params as V[])[m]!] : []));
    if (fed.length && reads(c, new Set(fed))) return true;
  }
  return false;
}

/** whether v depends on one of `on` through operands (at most READS_MAX values looked at; past that, assumed so) */
const READS_MAX = 64;
function reads(v: V, on: Set<V>): boolean {
  const seen = new Set<V>();
  const work = [v];
  while (work.length) {
    const x = work.pop()!;
    if (on.has(x)) return true;
    if (seen.has(x) || x.kind === 'arg' || x.kind === 'param') continue;
    seen.add(x);
    if (seen.size > READS_MAX) return true;
    for (const a of x.args as V[]) work.push(a);
  }
  return false;
}

function branch(t: V): boolean {
  const fn = t.fn as AnyFn;
  if (t.kind === 'br') {
    const c = t.args[0] as V;
    const kc = intOf(c);
    const es = edgesOf(t);
    if (kc !== null) return jumpAlong(fn, t, kc !== 0n ? 0 : 1), true;
    if (es[0]!.block === es[1]!.block && es[0]!.args.every((a, i) => a === es[1]!.args[i])) return jumpAlong(fn, t, 0), true;
    if (selects(t)) return true;
    let cond: V | null = null,
      swap = false;
    if (c.kind === 'i32.eqz') ((cond = c.args[0] as V), (swap = true));
    else if (c.kind === 'i32.ne' && i32Of(c.args[1] as V) === 0) cond = c.args[0] as V;
    if (!cond) return false;
    const [a, b] = swap ? [es[1]!, es[0]!] : [es[0]!, es[1]!];
    // a hint says which way the condition goes: it does not survive the swap
    const hint = swap ? undefined : t.attrs.hint;
    (fn.builder(t) as unknown as AnyBuilder).br(cond, a.block.to(...a.args), b.block.to(...b.args), ...(hint === undefined ? [] : [hint]));
    t.erase();
    return true;
  }
  if (t.kind === 'switch') {
    const kc = intOf(t.args[0] as V);
    if (kc === null) return false;
    const cases = t.attrs.cases as unknown[];
    const i = cases.indexOf(Number(kc));
    jumpAlong(fn, t, i < 0 ? cases.length : i);
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ the pass

/** one sweep over every value; whether anything changed */
function sweep(fn: AnyFn): boolean {
  let changed = false;
  for (const blk of [...fn.blocks] as AnyBlock[]) {
    for (const v of [...(blk.values() as V[])]) {
      if (v.erased) continue;
      if (v.op.terminator) {
        if (branch(v)) changed = true;
        continue;
      }
      const r = rewrite(v);
      if (r === true) changed = true;
      else if (r && r !== v) {
        v.replaceWith(r);
        changed = true;
      }
    }
  }
  return changed;
}

/** OptOptions.lowestObject, .memoryUB and .onFact of the function being simplified, and whether it has value facts */
let lowestObject = 0;
let memoryUB = false;
let onFact: OptOptions['onFact'];
let valueFacts = false;

/** simplify one function until nothing changes; whether anything did */
export function simplifyFunction(fn: AnyFn, opts: OptOptions = {}): boolean {
  lowestObject = opts.lowestObject ?? 0;
  memoryUB = !!opts.memoryUB;
  onFact = opts.onFact;
  valueFacts = (fn.values() as V[]).some(v => VALUE_FACTS.has(v));
  let any = false;
  for (let round = 0; round < 20; round++) {
    let changed = false;
    for (let s = 0; s < 8 && sweep(fn); s++) changed = true;
    if (simplifyCfg(fn)) changed = true;
    if (removeRedundantParams(fn)) changed = true;
    if (dce(fn, opts)) changed = true;
    if (deadSlots(fn, { memoryUB })) changed = true;
    if (!changed) break;
    any = true;
  }
  return any;
}

/** the pass: simplifyFunction on every function */
export const simplifyPass = (opts: OptOptions = {}) =>
  tk
    .pass('simplify')
    .doc({ summary: 'fold constants, algebraic identities, rotates, address offsets, branches on constants, CFG cleanup, dce' })
    .run(fn => void simplifyFunction(fn as AnyFn, opts));
