// facts.ts — what a front end's facts mean, and what happens when one is wrong (design §4.3, §4.4).
//
// A fact is an optional attribute that a front end asserts and the optimizer may rely on: `nsw`/`nuw` (no signed /
// unsigned wrap) on adds, subtractions, multiplications and left shifts; `exact` (no remainder, no 1 bit shifted out)
// on divisions and right shifts; `inbounds` and `nuw` on `ptr.add`; `volatile` and `nontrap` on loads and stores; and
// the parameter facts `noalias`, `nonnull`, `deref(n)` in a function's `meta.paramFacts`. Dropping a fact is always
// correct, only slower.
//
// In the interpreter a fact is checked, in the style of LLVM's poison, simplified:
//   - an op whose fact is violated evaluates to POISON instead of a number;
//   - an op without an effect propagates POISON (`select` only from the operand it selects, or from its condition), and
//     an edge carries it into a block parameter;
//   - POISON reaching an op with an effect (an address, a stored value, a call argument, a trapping division, …), a
//     branch or switch condition, or a returned value throws `UBError`: not a trap, but the interpreter's report that
//     the program or a pass broke a fact.
// So passes may speculate (an overflowing `nsw` add on a path nothing uses is no error), a front end's wrong fact shows
// as a `UBError` in a program without undefined behaviour, and a pass that keeps a fact it made false fails its
// differential test.
//
// `inbounds` needs to know which object an address points into. The interpreter knows the objects the program made
// itself: each `global.addr` (a static object, with its size) and each `stack.slot` (live while its frame is). A base
// address inside a known object must stay inside it, or one past its end; a base inside no known object (the heap,
// memory written from outside) is not checked.

import { Trap } from './numeric.ts';
import type { MidGlobal, MidRuntime } from './runtime.ts';

/** the value of an op whose fact was violated */
export const POISON: unique symbol = Symbol('poison');
export type Poison = typeof POISON;

/** POISON reached a branch, an address, a stored value, a call, a return, or an entry fact did not hold */
export class UBError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UBError';
  }
}
export const ub = (message: string): never => {
  throw new UBError(message);
};

// ------------------------------------------------------------------ facts on numeric ops

type Check = (a: any, b: any) => boolean;
const I32_MIN = -0x80000000,
  I32_MAX = 0x7fffffff,
  U32_MAX = 0xffffffff;
const U64 = (x: bigint): bigint => BigInt.asUintN(64, x);
const S64 = (x: bigint): bigint => BigInt.asIntN(64, x);
const U64_MAX = (1n << 64n) - 1n;
/** the low s bits of x are not all zero (0 <= s < 32) */
const lowBits32 = (x: number, s: number): boolean => s !== 0 && x << (32 - s) !== 0;

/** for each op with wrap facts: whether `nsw` / `nuw` is violated by these operands */
const WRAP: Record<string, { nsw: Check; nuw: Check }> = {
  'i32.add': { nsw: (a, b) => a + b < I32_MIN || a + b > I32_MAX, nuw: (a, b) => (a >>> 0) + (b >>> 0) > U32_MAX },
  'i32.sub': { nsw: (a, b) => a - b < I32_MIN || a - b > I32_MAX, nuw: (a, b) => a >>> 0 < b >>> 0 },
  'i32.mul': {
    // the exact product is below 2^62 in magnitude: a double holds it exactly up to 2^53, and anything larger overflows
    nsw: (a, b) => {
      const p = a * b;
      return !Number.isSafeInteger(p) || p < I32_MIN || p > I32_MAX;
    },
    nuw: (a, b) => (a >>> 0) * (b >>> 0) > U32_MAX,
  },
  'i32.shl': {
    nsw: (a, b) => ((a << (b & 31)) >> (b & 31)) !== a,
    nuw: (a, b) => (a << (b & 31)) >>> (b & 31) !== a >>> 0,
  },
  'i64.add': { nsw: (a: bigint, b: bigint) => S64(a + b) !== a + b, nuw: (a: bigint, b: bigint) => U64(a) + U64(b) > U64_MAX },
  'i64.sub': { nsw: (a: bigint, b: bigint) => S64(a - b) !== a - b, nuw: (a: bigint, b: bigint) => U64(a) < U64(b) },
  'i64.mul': { nsw: (a: bigint, b: bigint) => S64(a * b) !== a * b, nuw: (a: bigint, b: bigint) => U64(a) * U64(b) > U64_MAX },
  'i64.shl': {
    nsw: (a: bigint, b: bigint) => S64(a << (b & 63n)) >> (b & 63n) !== a,
    nuw: (a: bigint, b: bigint) => U64(a << (b & 63n)) >> (b & 63n) !== U64(a),
  },
};
/** for each op with `exact`: whether it is violated (a remainder, a 1 bit shifted out); after the op did not trap */
const EXACT: Record<string, Check> = {
  'i32.div_s': (a, b) => a % b !== 0,
  'i32.div_u': (a, b) => (a >>> 0) % (b >>> 0) !== 0,
  'i32.shr_s': (a, b) => lowBits32(a, b & 31),
  'i32.shr_u': (a, b) => lowBits32(a, b & 31),
  'i64.div_s': (a: bigint, b: bigint) => a % b !== 0n,
  'i64.div_u': (a: bigint, b: bigint) => U64(a) % U64(b) !== 0n,
  'i64.shr_s': (a: bigint, b: bigint) => (a & ((1n << (b & 63n)) - 1n)) !== 0n,
  'i64.shr_u': (a: bigint, b: bigint) => (a & ((1n << (b & 63n)) - 1n)) !== 0n,
};

/** the fact attributes each numeric op accepts (the ops of WRAP and EXACT) */
export const NUMERIC_FACTS: ReadonlyMap<string, readonly ('nsw' | 'nuw' | 'exact')[]> = new Map<string, readonly ('nsw' | 'nuw' | 'exact')[]>([
  ...Object.keys(WRAP).map(k => [k, ['nsw', 'nuw']] as [string, ('nsw' | 'nuw')[]]),
  ...Object.keys(EXACT).map(k => [k, ['exact']] as [string, 'exact'[]]),
]);
/** the fact attributes of loads and stores */
export const ACCESS_FACTS = { load: ['volatile', 'nontrap'], store: ['volatile'] } as const;
/** every fact attribute name an op of mid may carry */
export const FACT_ATTRS: ReadonlySet<string> = new Set(['nsw', 'nuw', 'exact', 'inbounds', 'volatile', 'nontrap']);

/**
 * The eval of a binary numeric op with its facts: `f` computes the result (and may trap); a violated fact makes it
 * POISON. Ops without facts get `f` back unchanged.
 */
export function withFacts(name: string, f: (a: any, b: any) => unknown): (args: any[], at: Record<string, unknown>) => unknown {
  const wrap = WRAP[name],
    exact = EXACT[name];
  if (wrap)
    return ([a, b], at) => {
      const r = f(a, b);
      if ((at.nsw && wrap.nsw(a, b)) || (at.nuw && wrap.nuw(a, b))) return POISON;
      return r;
    };
  if (exact)
    return ([a, b], at) => {
      const r = f(a, b);
      return at.exact && exact(a, b) ? POISON : r;
    };
  return ([a, b]) => f(a, b);
}

// ------------------------------------------------------------------ poison through evals

type Eval = (args: any[], attrs: any, ctx: any) => unknown;

/** an op without an effect: POISON in, POISON out */
export function propagating(f: Eval): Eval {
  return (args, attrs, ctx) => {
    for (let i = 0; i < args.length; i++) if (args[i] === POISON) return POISON;
    return f(args, attrs, ctx);
  };
}
/** an op with an effect: POISON in is undefined behaviour */
export function strict(name: string, f: Eval): Eval {
  return (args, attrs, ctx) => {
    for (let i = 0; i < args.length; i++) if (args[i] === POISON) ub(`${name}: operand ${i} is poison`);
    return f(args, attrs, ctx);
  };
}

// ------------------------------------------------------------------ the objects the interpreter knows

/**
 * The objects of one running program, for `inbounds`: static objects (`global.addr`), kept sorted by address, and the
 * stack objects of live frames (`stack.slot`), in the order they were made, so at falling addresses. Addresses are
 * unsigned. An object is [start, end); an address may be `end` (one past the end).
 */
class KnownObjects {
  declare gStart: number[];
  declare gEnd: number[];
  declare sStart: number[];
  declare sEnd: number[];
  constructor() {
    this.gStart = [];
    this.gEnd = [];
    this.sStart = [];
    this.sEnd = [];
  }
  addGlobal(start: number, size: number): void {
    const i = upper(this.gStart, start);
    if (i > 0 && this.gStart[i - 1] === start) return;
    this.gStart.splice(i, 0, start);
    this.gEnd.splice(i, 0, start + size);
  }
  /**
   * a stack object at [start, start + size), made below the stack pointer: every object that starts below its end is
   * gone, the ones below it (their frames left) and the ones it overlaps, which a frame that has returned left above
   * the stack pointer (CTK-015 phase 3: a frame's objects are not dropped when it leaves, so a later, shallower call's
   * slot came after them in the list, which then was no longer descending, and `inbounds` lost its object)
   */
  addStack(start: number, size: number): void {
    this.prune(start + size);
    this.sStart.push(start);
    this.sEnd.push(start + size);
  }
  prune(sp: number): void {
    while (this.sStart.length && this.sStart[this.sStart.length - 1] < sp) {
      this.sStart.pop();
      this.sEnd.pop();
    }
  }
  /** whether r is in an object that p is in (or one past its end), or p is in no known object */
  sameObject(p: number, r: number, sp: number): boolean {
    let known = false;
    // static objects: the last one starting at or below p, and the one before it (p may be its end)
    const i = upper(this.gStart, p) - 1;
    for (let k = i; k >= 0 && k >= i - 1; k--)
      if (p <= this.gEnd[k] && p >= this.gStart[k]) {
        if (r >= this.gStart[k] && r <= this.gEnd[k]) return true;
        known = true;
      }
    // stack objects at or above the stack pointer, at falling starts: the first one starting at or below p, and the
    // one after it (p may be its end)
    this.prune(sp);
    const j = firstAtOrBelow(this.sStart, p);
    for (let k = j; k < this.sStart.length && k <= j + 1; k++)
      if (p >= this.sStart[k] && p <= this.sEnd[k]) {
        if (r >= this.sStart[k] && r <= this.sEnd[k]) return true;
        known = true;
      }
    return !known;
  }
}
/** the index of the first element above x, in an ascending array */
function upper(xs: number[], x: number): number {
  let lo = 0,
    hi = xs.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    if (xs[m] <= x) lo = m + 1;
    else hi = m;
  }
  return lo;
}
/** the index of the first element at or below x, in a descending array */
function firstAtOrBelow(xs: number[], x: number): number {
  let lo = 0,
    hi = xs.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    if (xs[m] > x) lo = m + 1;
    else hi = m;
  }
  return lo;
}
const OBJECTS = new WeakMap<object, KnownObjects>();
function objectsOf(ctx: object): KnownObjects {
  let o = OBJECTS.get(ctx);
  if (!o) OBJECTS.set(ctx, (o = new KnownObjects()));
  return o;
}

/** the stack pointer of a running program (frame.enter, stack.slot, frame.leave) */
export function stackPointer(ctx: MidRuntime): MidGlobal {
  const sp = ctx.stackPointer;
  if (!sp) throw new Error('frame ops need a stack pointer: the module has no `meta.stackPointer`');
  return sp;
}
/** global.addr: make the static object known; its address as a ptr */
export function staticObject(ctx: MidRuntime, addr: number, size: number): number {
  objectsOf(ctx).addGlobal(addr >>> 0, size);
  return addr | 0;
}
/** stack.slot: take `size` bytes, aligned, below the stack pointer, and make them a known object */
export function stackObject(ctx: MidRuntime, size: number, align: number): number {
  const sp = stackPointer(ctx);
  const a = (((sp.value as number) >>> 0) - size) & -align;
  sp.value = a | 0;
  objectsOf(ctx).addStack(a >>> 0, size);
  return a | 0;
}
/**
 * global.set of the stack pointer: moved down by a program's own code (C's alloca, a variable length array), not by
 * `stack.slot`. Nothing live is below where it was (a frame's objects are at or above the stack pointer), so the
 * objects of frames that have returned there are gone: a block taken there is an unknown object, and one of them left
 * known would make the block's addresses look like theirs (an `inbounds` step across their end, POISON)
 */
export function stackPointerMoved(ctx: MidRuntime, from: unknown, to: unknown): void {
  if (typeof from === 'number' && typeof to === 'number' && to >>> 0 < from >>> 0) objectsOf(ctx).prune(from >>> 0);
}
/** ptr.add's result, or POISON when a fact is violated */
export function ptrAdd(ctx: MidRuntime, p: number, off: number, inbounds: boolean | undefined, nuw: boolean | undefined): number | Poison {
  const r = (p + off) | 0;
  if (nuw && (p >>> 0) + (off >>> 0) > U32_MAX) return POISON;
  if (inbounds) {
    const sp = ctx.stackPointer ? (ctx.stackPointer.value as number) >>> 0 : 0;
    if (!objectsOf(ctx).sameObject(p >>> 0, r >>> 0, sp)) return POISON;
  }
  return r;
}

// ------------------------------------------------------------------ parameter facts

/** what a front end says about one parameter of a function (`fn.meta.paramFacts[i]`), for a parameter of type ptr */
export interface ParamFacts {
  /** C's `restrict`: no other pointer the function uses reaches what this one does (not checked by the interpreter) */
  noalias?: boolean;
  /** never 0 */
  nonnull?: boolean;
  /** the first `deref` bytes it points to are in memory */
  deref?: number;
}

/** check the facts of a function's parameters when it is entered: `nonnull` and `deref`; a violation is a UBError */
export function checkParamFacts(name: string, facts: readonly (ParamFacts | undefined)[], args: readonly unknown[], ctx: MidRuntime): void {
  for (let i = 0; i < facts.length; i++) {
    const f = facts[i];
    if (!f) continue;
    const p = (args[i] as number) >>> 0;
    if (f.nonnull && p === 0) ub(`${name}: parameter ${i} is null, but nonnull`);
    if (f.deref !== undefined && p + f.deref > ctx.mem0().size) ub(`${name}: parameter ${i} does not point to ${f.deref} bytes in memory`);
  }
}

/** a load whose `nontrap` fact is violated: its access would trap */
export function nontrapViolated(name: string, e: unknown): never {
  if (e instanceof Trap) ub(`${name}: nontrap, but ${e.message}`);
  throw e;
}
