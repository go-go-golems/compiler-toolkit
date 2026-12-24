// functions.ts — what a law can call, each with its slope. A
// function whose slope is known in a better form than the rules
// would find has its place here: shorter, or without the difference
// of two numbers that are nearly equal.

import type { Calculus, Dual } from './arith.ts';

export interface LawFunction {
  /** how many arguments it takes */
  args: number;
  /** what it computes, for help and messages */
  what: string;
  rule: <N>(c: Calculus<N>, x: Dual<N>) => Dual<N>;
}

export const FUNCTIONS: Record<string, LawFunction> = {
  exp: {
    args: 1,
    what: 'e to the x',
    rule(c, x) {
      const v = c.s.op('exp', x.v);
      return c.chain(v, x.d, () => ({ moving: v }));
    },
  },
  log: {
    args: 1,
    what: 'the natural logarithm of x, for x above 0',
    rule: (c, x) =>
      c.chain(c.s.op('log', x.v), x.d, () => ({ moving: c.s.inv(x.v) })),
  },
  sqrt: {
    args: 1,
    what: 'the square root of x',
    rule(c, x) {
      const v = c.s.op('sqrt', x.v);
      return c.chain(v, x.d, () => ({
        still: c.s.k(0.5), moving: c.s.inv(v),
      }));
    },
  },
  abs: {
    args: 1,
    what: 'x without its sign',
    rule(c, x) {
      const { s } = c;
      return c.chain(s.op('abs', x.v), x.d, () => ({
        moving: s.op('select', s.op('lt', x.v, s.k(0)), s.k(-1), s.k(1)),
      }));
    },
  },
  pos: {
    args: 1,
    what: 'x above 0, else 0',
    rule(c, x) {
      const { s } = c;
      const zero = s.k(0);
      const open = () => ({
        moving: s.op('select', s.op('lt', zero, x.v), s.k(1), zero),
      });
      return { ...c.chain(s.op('max', x.v, zero), x.d, open), open: x.d };
    },
  },
  softplus: {
    args: 1,
    what: 'ln(1 + e^x): 0 far below 0, x far above, and smooth',
    rule(c, x) {
      const { s } = c;
      const zero = s.k(0);
      const one = s.k(1);
      // never above 1, so nothing overflows
      const t = s.op('exp', s.neg(s.op('abs', x.v)));
      const sum = s.add(one, t);
      const v = s.add(s.op('max', x.v, zero), s.op('log', sum));
      // 1 / (1 + e^−x), from the exponential that is there already
      return c.chain(v, x.d, () => ({
        moving: s.op(
          'div',
          s.op('select', s.op('lt', x.v, zero), t, one),
          sum
        ),
      }));
    },
  },
  level: {
    args: 1,
    what: 'x / sqrt(1 + x^2): x near 0, and level at 1 and -1',
    rule(c, x) {
      const { s } = c;
      const r = s.inv(s.op('sqrt', s.add(s.k(1), s.mul(x.v, x.v))));
      return c.chain(s.mul(x.v, r), x.d, () => ({
        moving: s.mul(r, s.mul(r, r)),
      }));
    },
  },
};
