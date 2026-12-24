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
 * how fast a value grows with each voltage that a law can name:
 * from the control to b, from the control to a, and from a to b.
 * null where it does not depend on one. That is not the same as a
 * slope of 0, which is a number like any other and falsy: test for
 * null by name
 */
export type Slopes<N> = [u: N | null, w: N | null, v: N | null];

export interface Dual<N> {
  v: N;
  d: Slopes<N>;
  /**
   * for max(x, 0): the slopes of x. A power of it needs no choice
   * between the two sides, because the power is 0 on one of them
   */
  open?: Slopes<N>;
}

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
  plus(x: N | null, y: N | null): N | null {
    return x === null ? y : y === null ? x : this.s.add(x, y);
  }
  minus(x: N | null, y: N | null): N | null {
    return y === null
      ? x
      : x === null
        ? this.s.neg(y)
        : this.s.sub(x, y);
  }
  each(
    a: Dual<N>,
    b: Dual<N>,
    f: (x: N | null, y: N | null) => N | null
  ): Slopes<N> {
    return a.d.map((x, i) => f(x, b.d[i])) as Slopes<N>;
  }
  scale(d: Slopes<N>, f: N): Slopes<N> {
    return d.map((x) =>
      x === null ? null : this.s.mul(f, x)
    ) as Slopes<N>;
  }
  /**
   * a function of one number. Its slope is computed once, and only
   * if the number moves at all
   */
  chain(v: N, slope: () => N, d: Slopes<N>): Dual<N> {
    return d.every((x) => x === null)
      ? { v, d }
      : { v, d: this.scale(d, slope()) };
  }
  add(a: Dual<N>, b: Dual<N>): Dual<N> {
    return {
      v: this.s.add(a.v, b.v),
      d: this.each(a, b, (x, y) => this.plus(x, y)),
    };
  }
  sub(a: Dual<N>, b: Dual<N>): Dual<N> {
    return {
      v: this.s.sub(a.v, b.v),
      d: this.each(a, b, (x, y) => this.minus(x, y)),
    };
  }
  neg(a: Dual<N>): Dual<N> {
    return {
      v: this.s.neg(a.v),
      d: a.d.map((x) => (x === null ? null : this.s.neg(x))) as Slopes<N>,
    };
  }
  mul(a: Dual<N>, b: Dual<N>): Dual<N> {
    const { s } = this;
    return {
      v: s.mul(a.v, b.v),
      d: this.each(a, b, (x, y) =>
        this.plus(
          x === null ? null : s.mul(x, b.v),
          y === null ? null : s.mul(a.v, y)
        )
      ),
    };
  }
  /**
   * a quotient. A divisor that does not move is turned over once,
   * outside of Newton's loop
   */
  div(a: Dual<N>, b: Dual<N>): Dual<N> {
    const { s } = this;
    const r = s.inv(b.v);
    const v = s.mul(a.v, r);
    if (this.isStill(b)) return { v, d: this.scale(a.d, r) };
    // (a / b)′ = (a′ − (a / b) b′) / b
    const d = this.each(a, b, (x, y) =>
      this.minus(x, y === null ? null : s.mul(v, y))
    );
    return { v, d: this.scale(d, r) };
  }
  /** products, by squares: x to the n for a whole n of at least 1 */
  product(x: N, n: number): N {
    if (n === 1) return x;
    const half = this.product(x, Math.floor(n / 2));
    const square = this.s.mul(half, half);
    return n % 2 ? this.s.mul(square, x) : square;
  }
  /** x to a whole number, right for negative x too */
  whole(x: Dual<N>, n: number): Dual<N> {
    if (n === 0) return this.k(1);
    if (n < 0) return this.div(this.k(1), this.whole(x, -n));
    if (n === 1) return x;
    const { s } = this;
    const below = this.product(x.v, n - 1);
    return this.chain(
      s.mul(below, x.v),
      () => s.mul(s.k(n), below),
      x.open ?? x.d
    );
  }
  /** x to any still power, for x above 0; almost nothing below */
  power(x: Dual<N>, n: Dual<N>): Dual<N> {
    const { s } = this;
    const base = s.op('max', x.v, s.k(1e-30));
    const v = s.op('exp', s.mul(n.v, s.op('log', base)));
    return this.chain(
      v,
      () => s.op('div', s.mul(n.v, v), base),
      x.open ?? x.d
    );
  }
  choose(test: Dual<N>, a: Dual<N>, b: Dual<N>): Dual<N> {
    const { s } = this;
    const zero = s.k(0);
    return {
      v: s.op('select', test.v, a.v, b.v),
      d: this.each(a, b, (x, y) =>
        x === null && y === null
          ? null
          : s.op('select', test.v, x ?? zero, y ?? zero)
      ),
    };
  }
}
