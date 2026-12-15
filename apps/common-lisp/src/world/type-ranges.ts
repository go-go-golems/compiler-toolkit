import { realValue } from './arithmetic.ts';
import { integer, integerValue } from './bounds.ts';
import { floatFormat } from './float-formats.ts';
import { fault } from './faults.ts';
import type { Heap, Word } from './heap.ts';
import { unpack } from './list.ts';
import { asFraction, compare, decompose, formats, roundTo, type FloatFormat, type Fraction } from './real.ts';
import type { World } from './world.ts';

/** A signed byte width may itself be a bignum. Store its endpoints
 * symbolically as -2^bits and 2^bits-1, without shifting by that width. */
type Power = { bits: bigint, negative: boolean };
type Point = Fraction | Power;
type End = { point: Point, open: boolean };
export type Band = { kind: 'integer' | 'ratio' | FloatFormat, lo?: End, hi?: End };

function againstPower(x: Fraction, p: Power): bigint {
  // Powers occur only in integer bands. Complementing negatives maps
  // both endpoints to the all-ones integer of the requested width.
  const value = p.negative ? ~x[0] : x[0];
  const width = value <= 0n ? 0n : BigInt(value.toString(2).length);
  const order = value < 0n || width < p.bits ? -1n : width > p.bits ? 1n :
    (value & (value + 1n)) === 0n ? 0n : -1n;
  return p.negative ? -order : order;
}

function order(a: Point, b: Point): bigint {
  if (!('bits' in a)) return 'bits' in b ? againstPower(a, b) : compare(a, b);
  if (!('bits' in b)) return -againstPower(b, a);
  if (a.negative !== b.negative) return a.negative ? -1n : 1n;
  return a.negative ? b.bits - a.bits : a.bits - b.bits;
}

function covers(outer: End | undefined, inner: End | undefined, upper: boolean) {
  if (!outer) return true;
  if (!inner) return false;
  const d = order(outer.point, inner.point);
  return d === 0n ? !outer.open || inner.open : upper ? d > 0n : d < 0n;
}

function nonempty({ lo, hi }: Band) {
  if (!lo || !hi) return true;
  const d = order(lo.point, hi.point);
  return d < 0n || (d === 0n && !lo.open && !hi.open);
}

export function includesBands(left: Band[], right: Band[]) {
  return left.every(x => right.some(y => x.kind === y.kind && covers(y.lo, x.lo, false) && covers(y.hi, x.hi, true)));
}

export function intersect(left: Band[], right: Band[]): Band[] {
  const result: Band[] = [];
  for (const a of left) for (const b of right) if (a.kind === b.kind) {
    const z = { kind: a.kind, lo: covers(a.lo, b.lo, false) ? b.lo : a.lo,
      hi: covers(a.hi, b.hi, true) ? b.hi : a.hi };
    if (nonempty(z)) result.push(z);
  }
  return result;
}

const closed = (point: Point): End => ({ point, open: false });
const whole = (n: bigint) => closed([n, 1n]);

export function containsReal(h: Heap, bands: Band[], value: Word) {
  const tag = h.kind(value);
  if (!integer(tag) && tag !== 'ratio' && tag !== 'float') return false;
  const kind = tag === 'float' ? h.floatFormat(value) : tag === 'ratio' ? 'ratio' : 'integer';
  const point = closed(asFraction(realValue(h, value)));
  return bands.some(b => b.kind === kind && covers(b.lo, point, false) && covers(b.hi, point, true));
}

/** A rational complex with zero imaginary part is represented as a real.
 * Remove the rational family if zero is the only available rational part. */
export function complexParts(bands: Band[]) {
  const exact = bands.filter(b => b.kind === 'integer' || b.kind === 'ratio');
  return includesBands(exact, [{ kind: 'integer', lo: whole(0n), hi: whole(0n) }])
    ? bands.filter(b => b.kind !== 'integer') : bands;
}

// At a normal power of two the predecessor towards zero can be a half
// spacing away. At the normal/subnormal boundary the spacing stays fixed.
function adjacent(value: number, format: FloatFormat, direction: number) {
  const { digits, min } = formats[format], least = min - digits + 1;
  if (value === 0) return direction * 2 ** least;
  const { significand, exponent } = decompose({ value, format });
  const halve = Math.sign(value) !== direction && exponent > least && significand === 1n << BigInt(digits - 1);
  return value + direction * 2 ** (halve ? exponent - 1 : exponent);
}

type Bound = { point: Fraction, open: boolean };
function floating(format: FloatFormat, end: Bound | undefined, direction: number) {
  const { digits, max } = formats[format];
  const limit = (2 - 2 ** (1 - digits)) * 2 ** max;
  let value = -direction * limit;
  if (end) {
    const rounded = roundTo(...end.point, format).value;
    if (!Number.isFinite(rounded)) {
      if (Math.sign(rounded) === direction) return;
    } else {
      const d = compare({ value: rounded, format }, end.point);
      value = (d === 0n ? end.open : d * BigInt(direction) < 0n) ? adjacent(rounded, format, direction) : rounded;
    }
  }
  if (Number.isFinite(value)) return closed(asFraction({ value, format }));
}

function integral(end: Bound | undefined, direction: bigint) {
  if (!end) return;
  const [n, d] = end.point;
  const move = d === 1n ? end.open : n * direction > 0n;
  return whole(n / d + (move ? direction : 0n));
}

function fractional(end?: Bound) {
  if (end) return { point: end.point, open: end.open || end.point[1] === 1n };
}

/** Partition real intervals at semantic representation boundaries. Ratios
 * are dense except for integers. Each float format is a discrete set. */
export function ranges(w: World, head: Word, op: string, args: Word[]): Band[] | undefined {
  const h = w.heap, any = w.cl('*');
  const endpoint = (x: Word = any): Bound | undefined => {
    if (x === any) return;
    const open = h.kind(x) === 'pair';
    if (open) [x] = unpack(w, x);
    return { point: asFraction(realValue(h, x)), open };
  };
  switch (op) {
    case 'FIXNUM': return [{ kind: 'integer', lo: whole(-(1n << 62n)), hi: whole((1n << 62n) - 1n) }];
    case 'BIGNUM': return [{ kind: 'integer', hi: whole(-(1n << 62n) - 1n) },
      { kind: 'integer', lo: whole(1n << 62n) }];
    case 'BIT': return [{ kind: 'integer', lo: whole(0n), hi: whole(1n) }];
    case 'MOD': return [{ kind: 'integer' as const, lo: whole(0n), hi: whole(integerValue(w, args[0]) - 1n) }].filter(nonempty);
    case 'SIGNED-BYTE': case 'UNSIGNED-BYTE': {
      const signed = op === 'SIGNED-BYTE';
      if ((args[0] ?? any) === any) return [{ kind: 'integer', lo: signed ? undefined : whole(0n) }];
      const bits = integerValue(w, args[0]) - (signed ? 1n : 0n);
      if (bits < 0n) fault('invalid byte width');
      return [{ kind: 'integer', lo: signed ? closed({ bits, negative: true }) : whole(0n),
        hi: closed({ bits, negative: false }) }];
    }
  }
  const format = floatFormat(w, head);
  if (!format && !['INTEGER', 'RATIONAL', 'RATIO', 'REAL', 'FLOAT'].includes(op)) return;
  const lo = endpoint(args[0]), hi = endpoint(args[1]), out: Band[] = [];
  if (op === 'INTEGER' || op === 'RATIONAL' || op === 'REAL')
    out.push({ kind: 'integer', lo: integral(lo, 1n), hi: integral(hi, -1n) });
  if (op === 'RATIO' || op === 'RATIONAL' || op === 'REAL')
    out.push({ kind: 'ratio', lo: fractional(lo), hi: fractional(hi) });
  for (const kind of ['single', 'double'] as const) {
    if (op !== 'FLOAT' && op !== 'REAL' && format !== kind) continue;
    const a = floating(kind, lo, 1), b = floating(kind, hi, -1);
    if (a && b) out.push({ kind, lo: a, hi: b });
  }
  return out.filter(nonempty);
}
