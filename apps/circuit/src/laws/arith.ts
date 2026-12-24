// arith.ts — the arithmetic a law is built in: the front end's, on
// symbols, or plain numbers. And a value together with its slopes.

/** what a law needs of its numbers */
export interface Arith<N> {
  k(x: number): N;
  add(a: N, b: N): N;
  sub(a: N, b: N): N;
  mul(a: N, b: N): N;
  neg(a: N): N;
  inv(a: N): N;
  op(kind: string, ...a: N[]): N;
  name(v: N, n: string): N;
}

const OPS: Record<string, (...a: number[]) => number> = {
  exp: Math.exp,
  log: Math.log,
  sqrt: Math.sqrt,
  abs: Math.abs,
  max: Math.max,
  div: (a, b) => a / b,
  lt: (a, b) => +(a < b),
  le: (a, b) => +(a <= b),
  select: (c, a, b) => (c ? a : b),
};

export const NUMBERS: Arith<number> = {
  k: (x) => x,
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  neg: (a) => -a,
  inv: (a) => 1 / a,
  op: (kind, ...a) => OPS[kind](...a),
  name: (v) => v,
};

/**
 * how fast a value grows with one voltage, as a product of two
 * factors; null stands for 1. The still one is made of numbers and
 * parameters. Kept apart, the still factors that meet on the way
 * through a formula become one, outside of Newton's loop: the slope
 * of Is * exp(x / VT) is Is / VT, once, times the exponential
 */
export interface Slope<N> {
  still: N | null;
  moving: N | null;
}

/**
 * one slope for each voltage that a law can name: from the control
 * to b, from the control to a, and from a to b. null where the value
 * does not depend on it. That is not the same as a slope of 0
 */
export type Slopes<N> = [
  u: Slope<N> | null,
  w: Slope<N> | null,
  v: Slope<N> | null,
];

export interface Dual<N> {
  v: N;
  d: Slopes<N>;
  /**
   * for max(x, 0): the slopes of x. A power of it needs no choice
   * between the two sides, because the power is 0 on one of them
   */
  open?: Slopes<N>;
}

/** the slope of a voltage with itself */
export const ONE: Slope<never> = { still: null, moving: null };

/** values with their slopes, by the rules of calculus */
export class Calculus<N> {
  declare s: Arith<N>;
  constructor(s: Arith<N>) {
    this.s = s;
  }
  k(x: number): Dual<N> {
    return this.still(this.s.k(x));
  }
  /** a value that no voltage changes */
  still(v: N): Dual<N> {
    return { v, d: [null, null, null] };
  }
  isStill(a: Dual<N>): boolean {
    return a.d.every((x) => x === null);
  }

  private times(a: N | null, b: N | null): N | null {
    return a === null ? b : b === null ? a : this.s.mul(a, b);
  }
  /** a slope as one number */
  whole(x: Slope<N>): N {
    return this.times(x.still, x.moving) ?? this.s.k(1);
  }
  scale(x: Slope<N>, f: Slope<N>): Slope<N> {
    return {
      still: this.times(x.still, f.still),
      moving: this.times(x.moving, f.moving),
    };
  }
  /** a value as a factor of a slope */
  factor(a: Dual<N>): Slope<N> {
    return this.isStill(a)
      ? { still: a.v, moving: null }
      : { still: null, moving: a.v };
  }
  /** a sum moves if one of its sides does */
  private sum(x: Slope<N>, y: Slope<N>, v: N): Slope<N> {
    return x.moving === null && y.moving === null
      ? { still: v, moving: null }
      : { still: null, moving: v };
  }
  plus(x: Slope<N> | null, y: Slope<N> | null): Slope<N> | null {
    return x === null
      ? y
      : y === null
        ? x
        : this.sum(x, y, this.s.add(this.whole(x), this.whole(y)));
  }
  minus(x: Slope<N> | null, y: Slope<N> | null): Slope<N> | null {
    return y === null
      ? x
      : x === null
        ? this.scale(y, { still: this.s.k(-1), moving: null })
        : this.sum(x, y, this.s.sub(this.whole(x), this.whole(y)));
  }
  each(
    a: Slopes<N>,
    b: Slopes<N>,
    f: (x: Slope<N> | null, y: Slope<N> | null) => Slope<N> | null
  ): Slopes<N> {
    return a.map((x, i) => f(x, b[i])) as Slopes<N>;
  }
  scaled(d: Slopes<N>, f: Slope<N>): Slopes<N> {
    return d.map((x) => x && this.scale(x, f)) as Slopes<N>;
  }
  /**
   * a function of one number. Its slope is computed once, and only
   * if the number moves at all
   */
  chain(
    v: N,
    d: Slopes<N>,
    slope: () => { still?: N; moving: N }
  ): Dual<N> {
    return d.every((x) => x === null)
      ? { v, d }
      : { v, d: this.scaled(d, { still: null, ...slope() }) };
  }

  add(a: Dual<N>, b: Dual<N>): Dual<N> {
    return {
      v: this.s.add(a.v, b.v),
      d: this.each(a.d, b.d, (x, y) => this.plus(x, y)),
    };
  }
  sub(a: Dual<N>, b: Dual<N>): Dual<N> {
    return {
      v: this.s.sub(a.v, b.v),
      d: this.each(a.d, b.d, (x, y) => this.minus(x, y)),
    };
  }
  neg(a: Dual<N>): Dual<N> {
    return {
      v: this.s.neg(a.v),
      d: a.d.map((x) => this.minus(null, x)) as Slopes<N>,
    };
  }
  mul(a: Dual<N>, b: Dual<N>): Dual<N> {
    return {
      v: this.s.mul(a.v, b.v),
      d: this.each(
        this.scaled(a.d, this.factor(b)),
        this.scaled(b.d, this.factor(a)),
        (x, y) => this.plus(x, y)
      ),
    };
  }
  /**
   * a quotient. A divisor that does not move is turned over once,
   * outside of the loop
   */
  div(a: Dual<N>, b: Dual<N>): Dual<N> {
    const { s } = this;
    const r: Dual<N> = { v: s.inv(b.v), d: b.d };
    const v = s.mul(a.v, r.v);
    if (this.isStill(b)) return { v, d: this.scaled(a.d, this.factor(r)) };
    // (a / b)′ = (a′ − (a / b) b′) / b
    const less = this.scaled(b.d, { still: null, moving: v });
    const d = this.each(a.d, less, (x, y) => this.minus(x, y));
    return { v, d: this.scaled(d, this.factor(r)) };
  }
  /** products, by squares: x to the n for a whole n of at least 1 */
  product(x: N, n: number): N {
    if (n === 1) return x;
    const half = this.product(x, Math.floor(n / 2));
    const square = this.s.mul(half, half);
    return n % 2 ? this.s.mul(square, x) : square;
  }
  /** x to a whole number, right for negative x too */
  repeat(x: Dual<N>, n: number): Dual<N> {
    if (n === 0) return this.k(1);
    if (n < 0) return this.div(this.k(1), this.repeat(x, -n));
    if (n === 1) return x;
    const { s } = this;
    const below = this.product(x.v, n - 1);
    return this.chain(s.mul(below, x.v), x.open ?? x.d, () => ({
      still: s.k(n), moving: below,
    }));
  }
  /** x to any still power, for x above 0; almost nothing below */
  power(x: Dual<N>, n: Dual<N>): Dual<N> {
    const { s } = this;
    const base = s.op('max', x.v, s.k(1e-30));
    const v = s.op('exp', s.mul(n.v, s.op('log', base)));
    return this.chain(v, x.open ?? x.d, () => ({
      still: n.v, moving: s.op('div', v, base),
    }));
  }
  choose(test: Dual<N>, a: Dual<N>, b: Dual<N>): Dual<N> {
    const { s } = this;
    const side = (x: Slope<N> | null) => (x ? this.whole(x) : s.k(0));
    return {
      v: s.op('select', test.v, a.v, b.v),
      d: this.each(a.d, b.d, (x, y) =>
        x || y
          ? {
              still: null,
              moving: s.op('select', test.v, side(x), side(y)),
            }
          : null
      ),
    };
  }
}
