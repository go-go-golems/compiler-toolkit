// numerics.ts — SUM and AVG of FLOATs. `exactSum` is the exactly rounded sum (independent of the order of its
// terms), which the reference evaluator uses; `sumBound` bounds how far a sum added in any order can be from it, which
// is how far an executor that adds in arrival order may be from the reference (Higham, Accuracy and Stability of
// Numerical Algorithms, eq. 4.4).

/**
 * The exactly rounded sum of binary64 values (round to nearest, ties to even), independent of their order:
 * Shewchuk's adaptive-precision summation keeps the sum as non-overlapping partials, then rounds them once, with the
 * half-way correction of Python's `math.fsum`. For finite inputs whose absolute values sum to at most
 * `Number.MAX_VALUE`. The empty sum is 0.
 */
export function exactSum(xs: readonly number[]): number {
  const partials: number[] = [];
  for (let x of xs) {
    let i = 0;
    for (let y of partials) {
      if (Math.abs(x) < Math.abs(y)) [x, y] = [y, x];
      const hi = x + y,
        lo = y - (hi - x);
      if (lo !== 0) partials[i++] = lo;
      x = hi;
    }
    partials.length = i;
    partials.push(x);
  }
  let n = partials.length;
  if (n === 0) return 0;
  let hi = partials[--n],
    lo = 0;
  while (n > 0) {
    const x = hi,
      y = partials[--n];
    hi = x + y;
    lo = y - (hi - x);
    if (lo !== 0) break;
  }
  // the rest of the partials lie below lo: if they push it past the half-way point, round the other way
  if (n > 0 && ((lo < 0 && partials[n - 1] < 0) || (lo > 0 && partials[n - 1] > 0))) {
    const y = lo * 2,
      x = hi + y;
    if (y === x - hi) hi = x;
  }
  return hi;
}

/** binary64: the unit roundoff, and half the smallest subnormal. */
export const BINARY64 = { u: 2 ** -53, eta: 2 ** -1075, max: Number.MAX_VALUE } as const;

/**
 * The bound of a sum of `n` binary64 terms in any order: `errors` is the sum of the terms' own bounds, `magnitudes`
 * the sum of |term| + its bound. Any order does n - 1 additions, and |S^ - S| <= gamma(n-1) * sum |x_i| (Higham
 * eq. 4.4). Infinity when a partial sum could overflow.
 */
export function sumBound(n: number, magnitudes: number, errors: number): number {
  if (n <= 1) return errors < Infinity ? errors : Infinity;
  const k = (n - 1) * BINARY64.u,
    gamma = k / (1 - k);
  return k < 1 && (1 + gamma) * magnitudes <= BINARY64.max ? errors + gamma * magnitudes : Infinity;
}
