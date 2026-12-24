// range.ts — what can be known about an integer without knowing it, and what each instruction does to that.
//
// A range holds bounds read as unsigned, bounds read as signed, and a step: the candidates are umin, umin + step,
// umin + 2 step, … umax. Both pairs of bounds are kept because each is tight where the other is not: -1..1 is
// 0..2^32 - 1 as unsigned. Everything works for any width, so the tests can check every case at 4 bits.

import { carried } from './words.ts';
import type { Carried } from './words.ts';

export interface Range {
  /** in bits */
  readonly width: number;
  readonly umin: bigint;
  readonly umax: bigint;
  readonly smin: bigint;
  readonly smax: bigint;
  /** the distance between candidates; 0 when there is only one */
  readonly step: bigint;
}

const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const max = (a: bigint, b: bigint): bigint => (a > b ? a : b);
const abs = (a: bigint): bigint => (a < 0n ? -a : a);
const pow = (k: number | bigint): bigint => 1n << BigInt(k);
const bitsOf = (n: bigint): number => (n ? n.toString(2).length : 0);
/** the lowest set bit */
const lowest = (n: bigint): bigint => n & -n;
function gcd(a: bigint, b: bigint): bigint {
  [a, b] = [abs(a), abs(b)];
  while (b) [a, b] = [b, a % b];
  return a;
}

/** the range with these bounds, each pair tightened by the other; null when no number is left */
export function range(width: number, umin: bigint, umax: bigint, smin: bigint, smax: bigint, step = 1n): Range | null {
  const half = pow(width - 1), all = pow(width);
  const from = (lo: bigint) => {
    // the first candidate at or above lo
    if (lo > umin) umin = step > 1n ? umin + ((lo - umin + step - 1n) / step) * step : lo;
  };
  for (let k = 0; k < 2; k++) {
    if (smin >= 0n) {
      from(smin);
      umax = min(umax, smax);
    } else if (smax < 0n) {
      from(smin + all);
      umax = min(umax, smax + all);
    } else {
      // as unsigned, these are the numbers up to smax and those from smin + 2^width up: maybe only one part is left
      const [negative, positive] = [umin > smax, umax < smin + all];
      if (negative) {
        from(smin + all);
        smax = -1n;
      }
      if (positive) {
        umax = min(umax, smax);
        smin = 0n;
      }
    }
    if (umin > umax || smin > smax) return null;
    if (step > 1n) {
      // the bounds are candidates themselves: also the greatest that is not negative, and the least that is
      umax -= (umax - umin) % step;
      if (smax >= umin) smax -= (smax - umin) % step;
      if (smin < 0n && smin + all <= umax) smin += (((umin - smin - all) % step) + step) % step;
    }
    if (umax < half) {
      smin = max(smin, umin);
      smax = min(smax, umax);
    } else if (umin >= half) {
      smin = max(smin, umin - all);
      smax = min(smax, umax - all);
    }
    if (smin > smax) return null;
  }
  if (umin === umax) return { width, umin, umax, smin: BigInt.asIntN(width, umin), smax: BigInt.asIntN(width, umin), step: 0n };
  if (smin === smax) return { width, umin: BigInt.asUintN(width, smin), umax: BigInt.asUintN(width, smin), smin, smax, step: 0n };
  return { width, umin, umax, smin, smax, step: step || 1n };
}
const unsigned = (w: number, lo: bigint, hi: bigint, step = 1n): Range | null => range(w, lo, hi, -pow(w - 1), pow(w - 1) - 1n, step);
const signed = (w: number, lo: bigint, hi: bigint): Range | null => range(w, 0n, pow(w) - 1n, lo, hi);

/** every number of a width */
export const anything = (width: number): Range => unsigned(width, 0n, pow(width) - 1n)!;
/** one number */
export const exactly = (width: number, n: number | bigint): Range => {
  const u = BigInt.asUintN(width, BigInt(n));
  return unsigned(width, u, u)!;
};
/** the numbers from lo to hi: read as signed when lo is negative, else as unsigned */
export function between(width: number, lo: number | bigint, hi: number | bigint): Range {
  const r = lo < 0 ? signed(width, BigInt(lo), BigInt(hi)) : unsigned(width, BigInt(lo), BigInt(hi));
  if (!r) throw new RangeError(`no ${width}-bit number is from ${lo} to ${hi}`);
  return r;
}

export const isOne = (r: Range): boolean => r.step === 0n;
/** the number, as Mid carries it, when there is only one */
export const constantOf = (r: Range): Carried | undefined => (isOne(r) ? carried(r.width === 64 ? 'i64' : 'i32', r.smin) : undefined);
export function has(r: Range, n: number | bigint): boolean {
  const u = BigInt.asUintN(r.width, BigInt(n)), s = BigInt.asIntN(r.width, u);
  return u >= r.umin && u <= r.umax && s >= r.smin && s <= r.smax && (isOne(r) || (u - r.umin) % r.step === 0n);
}
/** whether every candidate, read as signed, is from lo to hi */
export const within = (r: Range, lo: number | bigint, hi: number | bigint): boolean => r.smin >= BigInt(lo) && r.smax <= BigInt(hi);
/** whether every candidate, read as unsigned, is below n: an index is inside an array of length n */
export const below = (r: Range, n: number | bigint): boolean => r.umax < BigInt(n);
export const sameRange = (a: Range, b: Range): boolean =>
  a.umin === b.umin && a.umax === b.umax && a.smin === b.smin && a.smax === b.smax && a.step === b.step;

export function textRange(r: Range): string {
  if (isOne(r)) return String(r.smin);
  const [lo, hi] = r.smin < 0n ? [r.smin, r.smax] : [r.umin, r.umax];
  return `${lo}..${hi}${r.step > 1n ? ` step ${r.step}` : ''}`;
}

/** what either can be */
export function join(a: Range, b: Range): Range {
  if (a === b) return a;
  const step = gcd(gcd(a.step, b.step), a.umin - b.umin);
  return range(a.width, min(a.umin, b.umin), max(a.umax, b.umax), min(a.smin, b.smin), max(a.smax, b.smax), step)!;
}
/** what both can be; null for nothing */
export function meet(a: Range, b: Range): Range | null {
  if (isOne(a)) return has(b, a.umin) ? a : null;
  if (isOne(b)) return has(a, b.umin) ? b : null;
  // the steps of only one are kept: the larger
  const [x, y] = a.step >= b.step ? [a, b] : [b, a];
  const from = y.umin <= x.umin ? x.umin : x.umin + ((y.umin - x.umin + x.step - 1n) / x.step) * x.step;
  return range(x.width, from, min(x.umax, y.umax), max(x.smin, y.smin), min(x.smax, y.smax), x.step);
}
/**
 * Where a loop makes a range grow: each bound that moved goes to the next of `marks`, the numbers the function
 * compares with, or as far as it can. So the growth ends, and often at the loop's own bound.
 */
export function widen(before: Range, after: Range, marks: readonly bigint[]): Range {
  const w = before.width, half = pow(w - 1), r = join(before, after);
  const up = (n: bigint, last: bigint, read: (m: bigint) => bigint) => marks.map(read).reduce((r, m) => (m >= n && m < r ? m : r), last);
  const down = (n: bigint, last: bigint, read: (m: bigint) => bigint) => marks.map(read).reduce((r, m) => (m <= n && m > r ? m : r), last);
  const U = (m: bigint) => BigInt.asUintN(w, m), S = (m: bigint) => BigInt.asIntN(w, m);
  const umax = r.umax > before.umax ? up(r.umax, pow(w) - 1n, U) : r.umax;
  let umin = r.umin < before.umin ? down(r.umin, 0n, U) : r.umin;
  const smax = r.smax > before.smax ? up(r.smax, half - 1n, S) : r.smax;
  const smin = r.smin < before.smin ? down(r.smin, -half, S) : r.smin;
  if (r.step > 1n) umin += (r.umin - umin) % r.step; // keep the candidates where they were
  return range(w, umin, umax, smin, smax, r.step)!;
}

// ------------------------------------------------------------------ what each instruction does
type On1 = (w: number, a: Range) => Range;
type On2 = (w: number, a: Range, b: Range) => Range;

const maybe = (yes: boolean, no: boolean): Range => (yes ? exactly(32, 1) : no ? exactly(32, 0) : between(32, 0, 1));
/** the range that both of these say, for a result that exists: a bound that would wrap is left out (null) */
const both = (w: number, u: [bigint, bigint, bigint] | null, s: [bigint, bigint] | null): Range => {
  const [lo, hi, step] = u ?? [0n, pow(w) - 1n, 1n], [from, to] = s ?? [-pow(w - 1), pow(w - 1) - 1n];
  return range(w, lo, hi, from, to, step) ?? anything(w);
};
const fits = (w: number, lo: bigint, hi: bigint): boolean => lo >= -pow(w - 1) && hi < pow(w - 1);
/** results from lo to hi, a step apart, before they wrap */
function wrapped(w: number, lo: bigint, hi: bigint, step: bigint): [bigint, bigint, bigint] | null {
  const all = pow(w), turn = lo >= 0n ? lo / all : -((-lo + all - 1n) / all);
  if (lo - turn * all >= 0n && hi - turn * all < all) return [lo - turn * all, hi - turn * all, step];
  // some wrap and some do not: what stays is the remainder by a power of two that divides the step
  const p = step === 0n ? all : gcd(step, all);
  return p > 1n ? [((lo % p) + p) % p, all - 1n, p] : null;
}
const corners = (f: (x: bigint, y: bigint) => bigint, a: Range, b: Range): [bigint, bigint] => {
  const r = [f(a.smin, b.smin), f(a.smin, b.smax), f(a.smax, b.smin), f(a.smax, b.smax)];
  return [r.reduce(min), r.reduce(max)];
};
const ifFits = (w: number, [lo, hi]: [bigint, bigint]): [bigint, bigint] | null => (fits(w, lo, hi) ? [lo, hi] : null);
/** the shift amounts, which are taken modulo the width */
const amounts = (w: number, b: Range): [bigint, bigint] =>
  b.umax < BigInt(w) ? [b.umin, b.umax] : isOne(b) ? [b.umin % BigInt(w), b.umin % BigInt(w)] : [0n, BigInt(w - 1)];
/** a power of two that divides every candidate */
const alignment = (w: number, a: Range): bigint => (isOne(a) ? (a.umin ? lowest(a.umin) : pow(w)) : lowest(a.umin | a.step));

const add: On2 = (w, a, b) =>
  both(w, wrapped(w, a.umin + b.umin, a.umax + b.umax, gcd(a.step, b.step)), ifFits(w, [a.smin + b.smin, a.smax + b.smax]));
const sub: On2 = (w, a, b) =>
  both(w, wrapped(w, a.umin - b.umax, a.umax - b.umin, gcd(a.step, b.step)), ifFits(w, [a.smin - b.smax, a.smax - b.smin]));
const mul: On2 = (w, a, b) => {
  const step = gcd(gcd(a.umin * b.step, b.umin * a.step), a.step * b.step);
  return both(w, wrapped(w, a.umin * b.umin, a.umax * b.umax, step), ifFits(w, corners((x, y) => x * y, a, b)));
};
/** a number times itself, which is never negative unless it wraps */
export const square: On1 = (w, a) => {
  const [lo, hi] = [a.smin * a.smin, a.smax * a.smax].sort((x, y) => (x < y ? -1 : 1)), zero = a.smin <= 0n && a.smax >= 0n;
  return fits(w, 0n, hi) ? signed(w, zero ? 0n : lo, hi)! : mul(w, a, a);
};
const div_u: On2 = (w, a, b) => (b.umax === 0n ? anything(w) : unsigned(w, a.umin / b.umax, a.umax / max(b.umin, 1n))!);
const div_s: On2 = (w, a, b) => {
  if (a.smin >= 0n && b.smin >= 0n) return div_u(w, a, b);
  if (b.smin <= 0n && b.smax >= 0n) {
    const most = max(abs(a.smin), abs(a.smax));
    return fits(w, -most, most) ? signed(w, -most, most)! : anything(w);
  }
  const [lo, hi] = corners((x, y) => x / y, a, b), zero = a.smin <= 0n && a.smax >= 0n;
  return both(w, null, ifFits(w, zero ? [min(lo, 0n), max(hi, 0n)] : [lo, hi]));
};
const rem_u: On2 = (w, a, b) => (b.umax === 0n ? anything(w) : b.umin > a.umax ? a : unsigned(w, 0n, min(a.umax, b.umax - 1n))!);
const rem_s: On2 = (w, a, b) => {
  const most = max(abs(b.smin), abs(b.smax)) - 1n;
  if (most < 0n) return anything(w);
  if (a.smin >= 0n && b.smin > a.smax) return a;
  return signed(w, a.smin < 0n ? max(a.smin, -most) : 0n, a.smax > 0n ? min(a.smax, most) : 0n)!;
};
const and: On2 = (w, a, b) => {
  if (isOne(a)) [a, b] = [b, a];
  if (isOne(a)) return exactly(w, a.umin & b.umin);
  if (isOne(b)) {
    const m = b.umin, rest = pow(w) - 1n - m;
    if (m === 0n) return b;
    if ((m & (m + 1n)) === 0n && a.umax <= m) return a; // a mask of low bits that keeps everything
    if ((rest & (rest + 1n)) === 0n) return unsigned(w, a.umin & m, a.umax & m, rest + 1n)!; // rounding down
    return unsigned(w, 0n, min(a.umax, m) & ~(lowest(m) - 1n), lowest(m))!;
  }
  const negative = a.smin < 0n && b.smin < 0n;
  return both(w, [0n, min(a.umax, b.umax), 1n], negative ? [-pow(bitsOf(max(~a.smin, ~b.smin))), max(a.smax, b.smax)] : null);
};
const or: On2 = (w, a, b) => {
  if (isOne(a) && isOne(b)) return exactly(w, a.umin | b.umin);
  // one below the lowest bit the other can have: an addition
  if (a.umax < alignment(w, b) || b.umax < alignment(w, a)) return unsigned(w, a.umin + b.umin, a.umax + b.umax, gcd(a.step, b.step))!;
  return unsigned(w, max(a.umin, b.umin), pow(bitsOf(max(a.umax, b.umax))) - 1n)!;
};
const xor: On2 = (w, a, b) => {
  if (isOne(a)) [a, b] = [b, a];
  if (isOne(a)) return exactly(w, a.umin ^ b.umin);
  const half = pow(w - 1);
  if (isOne(b) && b.umin === pow(w) - 1n) return unsigned(w, b.umin - a.umax, b.umin - a.umin, a.step)!;
  if (isOne(b) && b.umin === half) return unsigned(w, a.smin + half, a.smax + half)!; // signed order as unsigned order
  return unsigned(w, 0n, pow(bitsOf(max(a.umax, b.umax))) - 1n)!;
};
const shl: On2 = (w, a, b) => {
  const [least, most] = amounts(w, b);
  if (least === most) return mul(w, a, exactly(w, pow(least)));
  if (a.umax << most < pow(w)) return unsigned(w, a.umin << least, a.umax << most)!;
  return unsigned(w, 0n, pow(w) - pow(least), pow(least))!;
};
const shr_u: On2 = (w, a, b) => {
  const [least, most] = amounts(w, b), keeps = least === most && a.step % pow(least) === 0n;
  return unsigned(w, a.umin >> most, a.umax >> least, keeps ? a.step >> least : 1n)!;
};
const shr_s: On2 = (w, a, b) => {
  if (a.smin >= 0n) return shr_u(w, a, b);
  const [least, most] = amounts(w, b);
  return signed(w, a.smin >> least, a.smax >> (a.smax < 0n ? most : least))!;
};
const rotl: On2 = (w, a, b) => {
  if (!isOne(b)) return anything(w);
  const k = b.umin % BigInt(w);
  if (isOne(a)) return exactly(w, (a.umin << k) | (a.umin >> (BigInt(w) - k)));
  return a.umax << k < pow(w) ? shl(w, a, exactly(w, k)) : anything(w);
};
const swap = (f: On2): On2 => (w, a, b) => f(w, b, a);
const lt_u: On2 = (_, a, b) => maybe(a.umax < b.umin, a.umin >= b.umax);
const lt_s: On2 = (_, a, b) => maybe(a.smax < b.smin, a.smin >= b.smax);
const le_u: On2 = (_, a, b) => maybe(a.umax <= b.umin, a.umin > b.umax);
const le_s: On2 = (_, a, b) => maybe(a.smax <= b.smin, a.smin > b.smax);

export const ONE: Record<string, On1> = {
  eqz: (w, a) => maybe(a.umax === 0n, !has(a, 0)),
  clz: (w, a) => unsigned(w, BigInt(w - bitsOf(a.umax)), BigInt(w - bitsOf(a.umin)))!,
  ctz: (w, a) => {
    if (isOne(a)) return exactly(w, a.umin ? bitsOf(lowest(a.umin)) - 1 : w);
    const zeros = BigInt(bitsOf(lowest(a.umin | a.step)) - 1);
    return a.umin === 0n ? unsigned(w, 0n, BigInt(w))! : unsigned(w, zeros, BigInt(w - 1))!;
  },
  popcnt: (w, a) => {
    if (isOne(a)) return exactly(w, a.umin.toString(2).split('1').length - 1);
    return unsigned(w, a.umin ? 1n : 0n, BigInt(bitsOf(a.umax)))!;
  },
};
export const TWO: Record<string, On2> = {
  add, sub, mul, div_u, div_s, rem_u, rem_s, and, or, xor, shl, shr_u, shr_s, rotl,
  rotr: (w, a, b) => (isOne(b) ? rotl(w, a, exactly(w, BigInt(w) - (b.umin % BigInt(w)))) : anything(w)),
  eq: (_, a, b) => maybe(isOne(a) && isOne(b) && a.umin === b.umin, meet(a, b) === null),
  ne: (_, a, b) => maybe(meet(a, b) === null, isOne(a) && isOne(b) && a.umin === b.umin),
  lt_u, lt_s, le_u, le_s,
  gt_u: swap(lt_u), gt_s: swap(lt_s), ge_u: swap(le_u), ge_s: swap(le_s),
};
/** the low `to` bits */
export function narrow(a: Range, to: number): Range {
  return both(to, wrapped(to, a.umin, a.umax, a.step), ifFits(to, [a.smin, a.smax]));
}
export const zeroExtend = (a: Range, to: number): Range => unsigned(to, a.umin, a.umax, a.step)!;
export const signExtend = (a: Range, to: number): Range => (a.smin >= 0n ? zeroExtend(a, to) : signed(to, a.smin, a.smax)!);

// ------------------------------------------------------------------ what a comparison teaches
/** the comparison that holds when this one does not */
export const OPPOSITE: Record<string, string> = {
  eq: 'ne', ne: 'eq', lt_u: 'ge_u', ge_u: 'lt_u', gt_u: 'le_u', le_u: 'gt_u', lt_s: 'ge_s', ge_s: 'lt_s', gt_s: 'le_s', le_s: 'gt_s',
};
const MIRROR: Record<string, string> = { gt_u: 'lt_u', gt_s: 'lt_s', ge_u: 'le_u', ge_s: 'le_s' };

/** what a and b can be when the comparison `a op b` comes out as `holds`; null when it cannot */
export function learn(op: string, a: Range, b: Range, holds: boolean): [Range, Range] | null {
  if (!holds) return learn(OPPOSITE[op], a, b, true);
  if (MIRROR[op]) {
    const r = learn(MIRROR[op], b, a, true);
    return r && [r[1], r[0]];
  }
  const w = a.width, top = pow(w) - 1n, half = pow(w - 1);
  const cut = (x: Range, y: Range | null) => y && meet(x, y);
  const pair = (x: Range | null, y: Range | null): [Range, Range] | null => (x && y ? [x, y] : null);
  switch (op) {
    case 'eq': {
      const m = meet(a, b);
      return m && [m, m];
    }
    case 'ne':
      return pair(except(a, b), except(b, a));
    case 'lt_u':
      return b.umax === 0n || a.umin === top ? null : pair(cut(a, unsigned(w, 0n, b.umax - 1n)), cut(b, unsigned(w, a.umin + 1n, top)));
    case 'le_u':
      return pair(cut(a, unsigned(w, 0n, b.umax)), cut(b, unsigned(w, a.umin, top)));
    case 'lt_s':
      if (b.smax === -half || a.smin === half - 1n) return null;
      return pair(cut(a, signed(w, -half, b.smax - 1n)), cut(b, signed(w, a.smin + 1n, half - 1n)));
    case 'le_s':
      return pair(cut(a, signed(w, -half, b.smax)), cut(b, signed(w, a.smin, half - 1n)));
  }
  return [a, b];
}
/** x without the one number y is, when that is at an end of it */
function except(x: Range, y: Range): Range | null {
  if (!isOne(y)) return x;
  if (isOne(x)) return x.umin === y.umin ? null : x;
  const { umin: u, smin: s } = y;
  return range(
    x.width,
    x.umin === u ? x.umin + x.step : x.umin,
    x.umax === u ? x.umax - x.step : x.umax,
    x.smin === s ? s + 1n : x.smin,
    x.smax === s ? s - 1n : x.smax,
    x.step,
  );
}
