// term.ts — terms: formulas over a function's inputs, which is what the checker compares.
//
// A term is an integer of a fixed width in bits, built from inputs and constants. Two terms built alike are one
// object: every constructor first applies algebra that holds for all values (x + 0 is x), then looks the result up by
// its parts. So when the results of two functions come out as the same object, they are equal for every input, and
// there is nothing left to solve. A condition is a term of width 1.
//
// Each term knows bounds, `min` and `max`, read as unsigned: `x & 7` is at most 7, so `(x & 7) < 8` is `yes`.

export type TermOp =
  | 'const' | 'input'
  | 'add' | 'sub' | 'mul' | 'udiv' | 'urem' | 'and' | 'or' | 'xor' | 'shl' | 'lshr' | 'ashr'
  | 'eq' | 'ult' | 'slt' | 'ite'
  | 'concat' | 'extract' | 'zext' | 'sext' | 'clz' | 'ctz' | 'popcnt';
/** the operations on two terms of one width that give that width */
export type BinOp = 'add' | 'sub' | 'mul' | 'udiv' | 'urem' | 'and' | 'or' | 'xor' | 'shl' | 'lshr' | 'ashr';

export interface Term {
  /** in the order they were made: a term's arguments have smaller numbers */
  readonly id: number;
  readonly op: TermOp;
  /** in bits */
  readonly width: number;
  readonly args: readonly Term[];
  /** a constant's value, from 0 to 2^width - 1; for `extract`, the lowest bit taken */
  readonly n: bigint;
  readonly min: bigint;
  readonly max: bigint;
  /** an input's name */
  readonly name?: string;
}

const SWAPS: ReadonlySet<TermOp> = new Set(['add', 'mul', 'and', 'or', 'xor', 'eq']);
const pow = (k: number): bigint => 1n << BigInt(k);
const ones = (width: number): bigint => pow(width) - 1n;
const bitsOf = (n: bigint): number => (n ? n.toString(2).length : 0);
const isPow2 = (n: bigint): boolean => n > 0n && (n & (n - 1n)) === 0n;
const less = (a: bigint, b: bigint) => (a < b ? a : b);
const more = (a: bigint, b: bigint) => (a > b ? a : b);

/** what an operation gives on constants: unsigned values in, any BigInt out */
function compute(op: BinOp, width: number, x: bigint, y: bigint): bigint {
  switch (op) {
    case 'add':
      return x + y;
    case 'sub':
      return x - y;
    case 'mul':
      return x * y;
    case 'udiv': // by zero: the terms still need a value; a program traps there, so nobody reads it
      return y ? x / y : ones(width);
    case 'urem':
      return y ? x % y : x;
    case 'and':
      return x & y;
    case 'or':
      return x | y;
    case 'xor':
      return x ^ y;
    case 'shl':
      return y >= width ? 0n : x << y;
    case 'lshr':
      return y >= width ? 0n : x >> y;
    case 'ashr':
      return BigInt.asIntN(width, x) >> (y >= width ? BigInt(width - 1) : y);
  }
}

/**
 * A term as a sum of products of other terms: for `3xy + 5`, the products '7 9' and '' (the numbers of x and y, and of
 * nothing) with the factors 3 and 5, modulo 2^width.
 */
type Sum = ReadonlyMap<string, bigint>;

export class Terms {
  /** every term, by how it is built, and by what it is as a sum */
  private readonly known = new Map<string, Term>();
  private readonly sums = new Map<Term, Sum>();
  /** by their numbers */
  private readonly all: Term[] = [];
  /** the conditions that never and always hold */
  declare readonly no: Term;
  declare readonly yes: Term;
  constructor() {
    this.no = this.const(1, 0n);
    this.yes = this.const(1, 1n);
  }

  // ---------------------------------------------------------------- making terms
  private make(op: TermOp, width: number, args: Term[], n = 0n, name?: string): Term {
    const key = `${op} ${width} ${n} ${args.map(a => a.id).join(' ')} ${name ?? ''}`;
    const old = this.known.get(key);
    if (old) return old;
    // x (y + z) and x y + x z are built differently and are the same sum: the first one made stands for both
    const sum = this.sum(op, width, args, n), asSum = sum && `sum ${width} ${[...sum].map(([p, k]) => `${k}*${p}`).sort().join(' + ')}`;
    const same = asSum && this.known.get(asSum);
    if (same) {
      this.known.set(key, same);
      return same;
    }
    const [min, max] = bounds(op, width, args, n);
    const t: Term = { id: this.all.length, op, width, args, n, min, max, name };
    this.all.push(t);
    this.known.set(key, t);
    if (sum) {
      this.sums.set(t, sum);
      this.known.set(asSum!, t);
    } else this.known.set(`sum ${width} 1*${t.id}`, t);
    return t;
  }
  /** what an operation makes as a sum; undefined for one that is not made of sums and products, or is too large */
  private sum(op: TermOp, width: number, [a, b]: Term[], n: bigint): Sum | undefined {
    const of = (t: Term): Sum => this.sums.get(t) ?? new Map([isC(t) ? ['', t.n] : [`${t.id}`, 1n]]);
    const out = new Map<string, bigint>();
    const plus = (p: string, k: bigint) => {
      const all = BigInt.asUintN(width, (out.get(p) ?? 0n) + k);
      if (all) out.set(p, all);
      else out.delete(p);
    };
    const add = (s: Sum, by: bigint) => s.forEach((k, p) => plus(p, k * by));
    const product = (s: Sum, t: Sum, by: bigint) => {
      for (const [p, k] of s)
        for (const [q, l] of t) plus(`${p} ${q}`.split(' ').filter(Boolean).sort((x, y) => +x - +y).join(' '), k * l * by);
    };
    switch (width === 1 ? 'eq' : op) {
      case 'add':
        add(of(a), 1n);
        add(of(b), 1n);
        break;
      case 'sub':
        add(of(a), 1n);
        add(of(b), -1n);
        break;
      case 'mul':
        if (of(a).size * of(b).size > 64) return undefined;
        product(of(a), of(b), 1n);
        break;
      case 'urem': // x % y = x - (x / y) y
        add(of(a), 1n);
        product(of(this.bin('udiv', a, b)), of(b), -1n);
        break;
      case 'concat': // a shift by a constant, and something in the bits below
        add(of(a), pow(b.width));
        add(of(this.zext(b, width)), 1n);
        break;
      case 'extract': // the low bits of a sum are the sum of the low bits
        if (n) return undefined;
        add(of(a), 1n);
        break;
      case 'xor': // with all ones: -1 - x
        if (!isC(b) || b.n !== ones(width)) return undefined;
        add(of(a), -1n);
        plus('', -1n);
        break;
      default:
        return undefined;
    }
    return out.size <= 32 && [...out.keys()].every(p => p.length < 60) ? out : undefined;
  }
  const(width: number, n: bigint | number): Term {
    return this.make('const', width, [], BigInt.asUintN(width, BigInt(n)));
  }
  /** an unknown: the same name is the same unknown */
  input(width: number, name: string): Term {
    return this.make('input', width, [], 0n, name);
  }

  bin(op: BinOp, x: Term, y: Term): Term {
    const w = x.width, c = this.const.bind(this, w);
    if (isC(x) && isC(y)) return c(compute(op, w, x.n, y.n));
    if (SWAPS.has(op) && (isC(x) || (!isC(y) && x.id > y.id))) [x, y] = [y, x];
    const k = isC(y) ? y.n : undefined, [a, b] = x.args;
    switch (op) {
      case 'add': {
        if (k === 0n) return x;
        const glued = this.glue(x, y);
        if (glued) return glued;
        if (k !== undefined && x.op === 'add' && isC(b)) return this.bin(op, a, c(b.n + k));
        if (k !== undefined && x.op === 'sub' && isC(a)) return this.bin('sub', c(a.n + k), b);
        if (x === y && w > 1) return this.bin('shl', x, c(1));
        break;
      }
      case 'sub':
        if (x === y) return c(0);
        if (k !== undefined) return this.bin('add', x, c(-k));
        if (x.op === 'add' && b === y) return a;
        if (x.op === 'add' && a === y) return b;
        break;
      case 'mul':
        if (k === 0n) return y;
        if (k === 1n) return x;
        if (k !== undefined && isPow2(k)) return this.bin('shl', x, c(bitsOf(k) - 1));
        if (k !== undefined && isPow2(pow(w) - k)) return this.neg(this.bin('shl', x, c(bitsOf(pow(w) - k) - 1)));
        if (k !== undefined && x.op === 'mul' && isC(b)) return this.bin(op, a, c(b.n * k));
        break;
      case 'udiv':
        if (k === 0n) return c(-1);
        if (k !== undefined && isPow2(k)) return this.bin('lshr', x, c(bitsOf(k) - 1));
        if (x.max < y.min) return c(0);
        break;
      case 'urem':
        if (k === 0n) return x;
        if (k !== undefined && isPow2(k)) return this.bin('and', x, c(k - 1n));
        if (x.max < y.min) return x;
        break;
      case 'and':
        if (k === 0n) return y;
        if (k === ones(w) || x === y) return x;
        if (w === 1 && (this.not(x) === y || this.not(y) === x)) return this.no;
        if (k !== undefined) {
          if (k < ones(w) && isPow2(k + 1n)) return this.zext(this.extract(x, 0, bitsOf(k)), w);
          if (x.op === 'and' && isC(b)) return this.bin(op, a, c(b.n & k));
          if (x.op === 'zext') return this.zext(this.bin(op, a, this.const(a.width, k)), w);
        }
        break;
      case 'or': {
        if (k === 0n || x === y) return x;
        if (k === ones(w)) return y;
        if (w === 1 && (this.not(x) === y || this.not(y) === x)) return this.yes;
        const glued = this.glue(x, y);
        if (glued) return glued;
        if (x.op === 'zext' && y.op === 'zext' && a.width === y.args[0].width) return this.zext(this.bin(op, a, y.args[0]), w);
        break;
      }
      case 'xor':
        if (k === 0n) return x;
        if (x === y) return c(0);
        if (k !== undefined && x.op === 'xor' && isC(b)) return this.bin(op, a, c(b.n ^ k));
        if (x.op === 'zext' && y.op === 'zext' && a.width === y.args[0].width) return this.zext(this.bin(op, a, y.args[0]), w);
        if (k === 1n && x.op === 'zext' && a.width === 1) return this.zext(this.not(a), w);
        break;
      case 'shl':
        if (k === undefined) break;
        if (k >= w) return c(0);
        return k ? this.concat(this.extract(x, 0, w - Number(k)), this.const(Number(k), 0)) : x;
      case 'lshr':
        if (k === undefined) break;
        if (k >= w) return c(0);
        return this.zext(this.extract(x, Number(k), w - Number(k)), w);
      case 'ashr':
        if (k === undefined) break;
        return this.sext(this.extract(x, Number(less(k, BigInt(w - 1))), w - Number(less(k, BigInt(w - 1)))), w);
    }
    return this.make(op, w, [x, y]);
  }
  /** x + y and x | y when no bit can be set in both: one is zero below bit k, the other smaller than 2^k */
  private glue(x: Term, y: Term): Term | undefined {
    const low = (t: Term) => (t.op === 'concat' && isC(t.args[1]) && t.args[1].n === 0n ? t.args[1].width : 0);
    if (!low(x)) [x, y] = [y, x];
    const k = low(x);
    return k && y.max < pow(k) ? this.concat(x.args[0], this.extract(y, 0, k)) : undefined;
  }
  /**
   * The bits of a product x m from bit `at` up, as the quotient x / d that compilers write this way. With m d = 2^at + e,
   * the product is 2^at times x / d and a little more, x e / d, which does not reach the next integer when x e < 2^at.
   * For a negative x, rounding down gives one less than the quotient of the sizes, negated: all bits flipped.
   */
  private quotient(product: Term, at: number, width: number): Term | undefined {
    const of = this.scaled(product);
    if (!of) return undefined;
    const { widened, m } = of, [x] = widened.args, signed = widened.op === 'sext', most = signed ? pow(x.width - 1) : x.max;
    at += of.shift;
    const d = (pow(at) + m - 1n) / m, e = m * d - pow(at);
    if (d < 2n || most * e > pow(at) || (most * e === pow(at) && !signed)) return undefined;
    const by = (y: Term) => (d > most ? this.const(x.width, 0) : this.bin('udiv', y, this.const(x.width, d)));
    const fit = (q: Term) => (q.width >= width ? this.extract(q, 0, width) : signed ? this.sext(q, width) : this.zext(q, width));
    if (!signed) return fit(by(x));
    const negative = this.slt(x, this.const(x.width, 0)), q = by(this.ite(negative, this.neg(x), x));
    return fit(this.ite(negative, this.bin('xor', q, this.const(x.width, -1)), q));
  }
  /**
   * A term that is `widened` times m, shifted right by `shift`, where nothing overflows: a product of a widened number and
   * a constant, or x + (x k >> n), which is x (2^n + k) >> n: a multiplier of one bit too many.
   */
  private scaled(t: Term): { widened: Term; m: bigint; shift: number } | undefined {
    const parts = [...(this.sums.get(t) ?? [])], single = (p = '') => (p && !p.includes(' ') ? this.all[+p] : undefined);
    const [x, y] = parts.map(([p]) => single(p));
    if (parts.length === 1 && x && (x.op === 'zext' || x.op === 'sext')) {
      const m = parts[0][1], most = x.op === 'sext' ? pow(x.args[0].width) : x.max; // for a sign, a bit more
      return most * m < pow(t.width) ? { widened: x, m, shift: 0 } : undefined;
    }
    if (parts.length !== 2 || x?.op !== 'zext' || y?.op !== 'zext' || parts.some(([, k]) => k !== 1n) || x.max + y.max >= pow(t.width)) return undefined;
    for (const [a, b] of [[x, y], [y, x]]) {
      const [high] = b.args, n = Number(high.n), whole = high.op === 'extract' && n + high.width === high.args[0].width;
      const of = whole ? this.scaled(high.args[0]) : undefined;
      if (of?.widened.op === 'zext' && of.widened.args[0] === a.args[0] && !of.shift) return { widened: a, m: pow(n) + of.m, shift: n };
    }
    return undefined;
  }
  not(x: Term): Term {
    return x === this.yes ? this.no : x === this.no ? this.yes : this.bin('xor', x, this.yes);
  }
  neg(x: Term): Term {
    return this.bin('sub', this.const(x.width, 0), x);
  }
  and(...xs: Term[]): Term {
    return xs.reduce((a, b) => this.bin('and', a, b), this.yes);
  }
  or(...xs: Term[]): Term {
    return xs.reduce((a, b) => this.bin('or', a, b), this.no);
  }

  // ---------------------------------------------------------------- conditions
  eq(x: Term, y: Term): Term {
    if (x === y) return this.yes;
    if (x.max < y.min || y.max < x.min) return this.no;
    if (isC(x)) [x, y] = [y, x];
    const w = x.width, [a, b, c] = x.args;
    if (isC(y)) {
      if (isC(x)) return this.no; // two constants that are not one object
      if (w === 1) return y.n ? x : this.not(x);
      const k = y.n;
      switch (x.op) {
        case 'zext':
          return k > ones(a.width) ? this.no : this.eq(a, this.const(a.width, k));
        case 'sext':
          return BigInt.asUintN(w, BigInt.asIntN(a.width, k)) === k ? this.eq(a, this.const(a.width, k)) : this.no;
        case 'add':
          if (isC(b)) return this.eq(a, this.const(w, k - b.n));
          break;
        case 'xor':
          if (isC(b)) return this.eq(a, this.const(w, k ^ b.n));
          break;
        case 'sub':
          if (isC(a)) return this.eq(b, this.const(w, a.n - k));
          if (k === 0n) return this.eq(a, b);
          break;
        case 'concat':
          return this.and(this.eq(a, this.extract(y, b.width, a.width)), this.eq(b, this.extract(y, 0, b.width)));
        case 'ite':
          if (isC(b) && isC(c)) return b === y ? a : c === y ? this.not(a) : this.no;
      }
    }
    if ((x.op === 'zext' || x.op === 'sext') && y.op === x.op && a.width === y.args[0].width) return this.eq(a, y.args[0]);
    if (!isC(y) && x.id > y.id) [x, y] = [y, x];
    return this.make('eq', 1, [x, y]);
  }
  ult(x: Term, y: Term): Term {
    if (x === y || x.min >= y.max) return this.no;
    if (x.max < y.min) return this.yes;
    if (isC(y) && y.n === 1n) return this.eq(x, this.const(x.width, 0));
    const [a] = x.args, [b] = y.args;
    if (x.op === 'zext' && y.op === 'zext' && a.width === b.width) return this.ult(a, b);
    // the bounds above have settled the constants that do not fit the narrower term
    if (x.op === 'zext' && isC(y)) return this.ult(a, this.const(a.width, y.n));
    if (y.op === 'zext' && isC(x)) return this.ult(this.const(b.width, x.n), b);
    return this.make('ult', 1, [x, y]);
  }
  slt(x: Term, y: Term): Term {
    if (x === y) return this.no;
    const w = x.width, half = pow(w - 1), signed = (t: Term) => BigInt.asIntN(w, t.n);
    if (x.max < half && y.max < half) return this.ult(x, y);
    if (isC(x) && isC(y)) return signed(x) < signed(y) ? this.yes : this.no;
    // being negative is a bit of the value, and so is not being
    if (isC(y) && y.n === 0n) return this.extract(x, w - 1, 1);
    if (isC(x) && x.n === ones(w)) return this.not(this.extract(y, w - 1, 1));
    const [a] = x.args, [b] = y.args;
    if (x.op === 'sext' && y.op === 'sext' && a.width === b.width) return this.slt(a, b);
    if (x.op === 'sext' && isC(y)) {
      const h = pow(a.width - 1), k = signed(y);
      return k <= -h ? this.no : k >= h ? this.yes : this.slt(a, this.const(a.width, k));
    }
    if (y.op === 'sext' && isC(x)) {
      const h = pow(b.width - 1), k = signed(x);
      return k < -h ? this.yes : k >= h - 1n ? this.no : this.slt(this.const(b.width, k), b);
    }
    return this.make('slt', 1, [x, y]);
  }
  /** x when the condition c holds, else y */
  ite(c: Term, x: Term, y: Term): Term {
    if (c === this.yes || x === y) return x;
    if (c === this.no) return y;
    if (c.op === 'xor' && c.args[1] === this.yes) return this.ite(c.args[0], y, x);
    if (x.width === 1) {
      if (x === this.yes) return this.or(c, y);
      if (x === this.no) return this.and(this.not(c), y);
      if (y === this.no) return this.and(c, x);
      if (y === this.yes) return this.or(this.not(c), x);
    }
    // the same condition again inside an arm is already decided
    if (x.op === 'ite' && x.args[0] === c) x = x.args[1];
    if (y.op === 'ite' && y.args[0] === c) y = y.args[2];
    if (x === y) return x;
    if (isC(x) && isC(y) && x.n === 1n && y.n === 0n) return this.zext(c, x.width);
    return this.make('ite', x.width, [c, x, y]);
  }
  /** the condition that a value is not zero */
  truth(x: Term): Term {
    return this.not(this.eq(x, this.const(x.width, 0)));
  }

  // ---------------------------------------------------------------- pieces of a value
  /** hi above lo; nested ones lean to the right */
  concat(hi: Term, lo: Term): Term {
    const w = hi.width + lo.width;
    if (isC(hi) && isC(lo)) return this.const(w, (hi.n << BigInt(lo.width)) | lo.n);
    if (isC(hi) && hi.n === 0n) return this.zext(lo, w);
    if (hi.op === 'concat') return this.concat(hi.args[0], this.concat(hi.args[1], lo));
    const joined = this.adjacent(hi, lo);
    if (joined) return joined;
    if (lo.op === 'concat') {
      const [mid, rest] = lo.args;
      if (isC(hi) && isC(mid)) return this.concat(this.concat(hi, mid), rest);
      const upper = this.adjacent(hi, mid);
      if (upper) return this.concat(upper, rest);
    }
    return this.make('concat', w, [hi, lo]);
  }
  /** two neighbouring pieces of one term as one piece */
  private adjacent(hi: Term, lo: Term): Term | undefined {
    const part = (t: Term): [Term, number] => (t.op === 'extract' ? [t.args[0], Number(t.n)] : [t, 0]);
    const [x, i] = part(hi), [y, j] = part(lo);
    return x === y && i === j + lo.width ? this.extract(x, j, hi.width + lo.width) : undefined;
  }
  /** `width` bits of x from bit `at` up */
  extract(x: Term, at: number, width: number): Term {
    if (at === 0 && width === x.width) return x;
    const [a, b, c] = x.args, end = at + width;
    switch (x.op) {
      case 'const':
        return this.const(width, x.n >> BigInt(at));
      case 'extract':
        return this.extract(a, Number(x.n) + at, width);
      case 'concat': {
        const k = b.width;
        if (at >= k) return this.extract(a, at - k, width);
        if (end <= k) return this.extract(b, at, width);
        return this.concat(this.extract(a, 0, end - k), this.extract(b, at, k - at));
      }
      case 'zext':
        if (at >= a.width) return this.const(width, 0);
        return end <= a.width ? this.extract(a, at, width) : this.zext(this.extract(a, at, a.width - at), width);
      case 'sext':
        if (end <= a.width) return this.extract(a, at, width);
        return this.sext(at < a.width ? this.extract(a, at, a.width - at) : this.extract(a, a.width - 1, 1), width);
      case 'and':
      case 'or':
      case 'xor':
        return this.bin(x.op, this.extract(a, at, width), this.extract(b, at, width));
      case 'add':
      case 'sub':
      case 'mul': // the low bits of these depend on low bits only
        if (at === 0) return this.bin(x.op, this.extract(a, 0, width), this.extract(b, 0, width));
        break;
      case 'ite':
        if (isC(b) || isC(c)) return this.ite(a, this.extract(b, at, width), this.extract(c, at, width));
    }
    const quotient = at ? this.quotient(x, at, width) : undefined;
    return quotient ?? this.make('extract', width, [x], BigInt(at));
  }
  zext(x: Term, width: number): Term {
    if (x.width === width) return x;
    if (isC(x)) return this.const(width, x.n);
    if (x.op === 'extract' && !x.n && x.args[0].max < pow(x.width)) {
      // the bits that were cut off are all zero
      const [y] = x.args;
      return y.width > width ? this.extract(y, 0, width) : this.zext(y, width);
    }
    return this.make('zext', width, [x.op === 'zext' ? x.args[0] : x]);
  }
  sext(x: Term, width: number): Term {
    if (x.width === width) return x;
    if (isC(x)) return this.const(width, BigInt.asIntN(x.width, x.n));
    if (x.max < pow(x.width - 1)) return this.zext(x, width);
    if (x.op === 'xor' && isC(x.args[1]) && x.args[1].n === ones(x.width)) // all bits flipped, before or after
      return this.bin('xor', this.sext(x.args[0], width), this.const(width, -1));
    return this.make('sext', width, [x.op === 'sext' ? x.args[0] : x]);
  }
  // ---------------------------------------------------------------- one term in another
  /** a term with every occurrence of `what` in it replaced, and the algebra applied again */
  replace(t: Term, what: Term, by: Term): Term {
    const at = new Map([[what, by]]), now = (u: Term) => at.get(u)!;
    for (const u of under([t])) if (!at.has(u)) at.set(u, u.args.every(a => now(a) === a) ? u : this.again(u, u.args.map(now)));
    return now(t);
  }
  private again({ op, width, n }: Term, [a, b, c]: Term[]): Term {
    switch (op) {
      case 'eq':
        return this.eq(a, b);
      case 'ult':
        return this.ult(a, b);
      case 'slt':
        return this.slt(a, b);
      case 'ite':
        return this.ite(a, b, c);
      case 'concat':
        return this.concat(a, b);
      case 'extract':
        return this.extract(a, Number(n), width);
      case 'zext':
        return this.zext(a, width);
      case 'sext':
        return this.sext(a, width);
      case 'clz':
      case 'ctz':
      case 'popcnt':
        return this.count(op, a);
    }
    return this.bin(op as BinOp, a, b);
  }
  /** the leading zeros, the trailing zeros, or the ones of x */
  count(op: 'clz' | 'ctz' | 'popcnt', x: Term): Term {
    return isC(x) ? this.const(x.width, counted(op, x.width, x.n)) : this.make(op, x.width, [x]);
  }
}

export const isC = (t: Term): boolean => t.op === 'const';

function counted(op: 'clz' | 'ctz' | 'popcnt', width: number, n: bigint): number {
  const s = n ? n.toString(2) : '';
  if (op === 'clz') return width - s.length;
  if (op === 'ctz') return n ? s.length - 1 - s.lastIndexOf('1') : width;
  return s.split('1').length - 1;
}

/** the least and the greatest value of a term, from those of its arguments */
function bounds(op: TermOp, width: number, args: readonly Term[], n: bigint): [bigint, bigint] {
  const [a, b, c] = args, top = ones(width);
  // results that do not fit wrap: when all of them do so equally often, they stay in order, else nothing is known
  const wrap = (lo: bigint, hi: bigint): [bigint, bigint] => {
    const all = top + 1n, turns = lo >= 0n ? lo / all : -((-lo + top) / all);
    return hi - turns * all <= top ? [lo - turns * all, hi - turns * all] : [0n, top];
  };
  switch (op) {
    case 'const':
      return [n, n];
    case 'add':
      return wrap(a.min + b.min, a.max + b.max);
    case 'sub':
      return wrap(a.min - b.max, a.max - b.min);
    case 'mul':
      return wrap(a.min * b.min, a.max * b.max);
    case 'udiv':
      return b.min ? [a.min / b.max, a.max / b.min] : [0n, top];
    case 'urem':
      return [0n, b.min ? less(a.max, b.max - 1n) : a.max];
    case 'and':
      return [0n, less(a.max, b.max)];
    case 'or':
      return [more(a.min, b.min), ones(bitsOf(more(a.max, b.max)))];
    case 'xor':
      return [0n, ones(bitsOf(more(a.max, b.max)))];
    case 'lshr':
      return [b.max < width ? a.min >> b.max : 0n, b.min < width ? a.max >> b.min : 0n];
    case 'ite':
      return [less(b.min, c.min), more(b.max, c.max)];
    case 'concat':
      return [(a.min << BigInt(b.width)) | b.min, (a.max << BigInt(b.width)) | b.max];
    case 'zext':
      return [a.min, a.max];
    case 'sext':
      return [0n, top]; // a value that is not negative was made a zext
    case 'extract':
      return n === 0n && a.max <= top ? [a.min, a.max] : [0n, less(top, a.max >> n)];
    case 'clz':
    case 'ctz':
    case 'popcnt':
      return [0n, BigInt(width)];
  }
  return [0n, top];
}

// ------------------------------------------------------------------ reading terms
/** the terms these are built from, and these, arguments first */
export function under(roots: readonly Term[]): Term[] {
  const seen = new Set<Term>(), todo = [...roots];
  for (let t = todo.pop(); t; t = todo.pop())
    if (!seen.has(t)) {
      seen.add(t);
      todo.push(...t.args);
    }
  return [...seen].sort((x, y) => x.id - y.id);
}

/** the value of every one of these terms, in the order `under` gives, for one value of each input */
export function evaluate(terms: readonly Term[], input: (t: Term) => bigint): Map<Term, bigint> {
  const at = new Map<Term, bigint>();
  for (const t of terms) {
    const [x, y, z] = t.args.map(a => at.get(a)!), w = t.args[0]?.width;
    let v: bigint;
    switch (t.op) {
      case 'const':
        v = t.n;
        break;
      case 'input':
        v = input(t);
        break;
      case 'eq':
        v = x === y ? 1n : 0n;
        break;
      case 'ult':
        v = x < y ? 1n : 0n;
        break;
      case 'slt':
        v = BigInt.asIntN(w, x) < BigInt.asIntN(w, y) ? 1n : 0n;
        break;
      case 'ite':
        v = x ? y : z;
        break;
      case 'concat':
        v = (x << BigInt(t.args[1].width)) | y;
        break;
      case 'extract':
        v = x >> t.n;
        break;
      case 'zext':
        v = x;
        break;
      case 'sext':
        v = BigInt.asIntN(w, x);
        break;
      case 'clz':
      case 'ctz':
      case 'popcnt':
        v = BigInt(counted(t.op, w, x));
        break;
      default:
        v = compute(t.op, w, x, y);
    }
    at.set(t, BigInt.asUintN(t.width, v));
  }
  return at;
}

const SIGN: Partial<Record<TermOp, string>> = {
  ...{ add: '+', sub: '-', mul: '*', udiv: '/u', urem: '%u', and: '&', or: '|', xor: '^' },
  ...{ shl: '<<', lshr: '>>u', ashr: '>>s', eq: '=', ult: '<u', slt: '<s' },
};
/** a term as text, for looking at one */
export function show(t: Term): string {
  const [a, b, c] = t.args.map(show);
  if (t.op === 'const') return String(BigInt.asIntN(t.width === 1 ? 2 : t.width, t.n));
  if (t.op === 'input') return t.name!;
  if (SIGN[t.op]) return `(${a} ${SIGN[t.op]} ${b})`;
  if (t.op === 'ite') return `(${a} ? ${b} : ${c})`;
  if (t.op === 'extract') return `${a}[${t.n + BigInt(t.width) - 1n}:${t.n}]`;
  if (t.op === 'concat') return `{${a}, ${b}}`;
  return `${t.op}${t.op === 'zext' || t.op === 'sext' ? t.width : ''}(${a})`;
}
