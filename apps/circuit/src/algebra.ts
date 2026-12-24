// algebra.ts — exp, log and sin, written once over an abstract
// arithmetic. The IR's eval runs them on JavaScript numbers, the
// lowering runs them on a Mid builder (one lane or several), and
// the JavaScript printer runs them on text. All three perform the
// same IEEE operations in the same order, so their results agree
// bit for bit and a compiled kernel needs no imports. That matters
// twice: an AudioWorklet pays for every call out of WebAssembly,
// and a SIMD lane has no Math.exp to call.

/**
 * arithmetic on some carrier N: numbers, Mid values or source text
 */
export interface Algebra<N> {
  k(x: number): N;
  add(a: N, b: N): N;
  sub(a: N, b: N): N;
  mul(a: N, b: N): N;
  div(a: N, b: N): N;
  min(a: N, b: N): N;
  max(a: N, b: N): N;
  floor(a: N): N;
  /** round to the nearest integer, ties to even */
  nearest(a: N): N;
  /**
   * 2 to the integer k, for -1022 <= k <= 1023, by placing k in the
   * exponent field
   */
  pow2(k: N): N;
  /**
   * the exponent field of a positive normal number, less 1023, as a
   * number
   */
  exponent(a: N): N;
  /**
   * the same number with exponent field 1023: its significand, in
   * [1, 2)
   */
  significand(a: N): N;
  /** a < b ? x : y */
  ifLess(a: N, b: N, x: N, y: N): N;
}

const LN2_HI = 0.69314718036912381649;

// fdlibm's split: k * HI is exact for |k| < 2^20
const LN2_LO = 1.90821492927058770002e-10;

const EXP = [
  1,
  1,
  1 / 2,
  1 / 6,
  1 / 24,
  1 / 120,
  1 / 720,
  1 / 5040,
  1 / 40320,
  1 / 362880,
  1 / 3628800,
  1 / 39916800,
  1 / 479001600,
];

/** e to the x, for x clamped to ±708: relative error below 4e-16 */
export function exp<N>(A: Algebra<N>, x0: N): N {
  const x = A.max(A.k(-708), A.min(A.k(708), x0));
  const k = A.nearest(A.mul(x, A.k(1 / Math.LN2)));
  // |r| <= ln 2 / 2
  const r = A.sub(
    A.sub(x, A.mul(k, A.k(LN2_HI))),
    A.mul(k, A.k(LN2_LO))
  );
  let p = A.k(EXP[EXP.length - 1]);
  for (let i = EXP.length - 2; i >= 0; i--)
    p = A.add(A.mul(p, r), A.k(EXP[i]));
  return A.mul(p, A.pow2(k));
}

/**
 * the natural logarithm of a positive normal number (anything below
 * 1e-300 counts as 1e-300)
 */
export function log<N>(A: Algebra<N>, x0: N): N {
  const x = A.max(A.k(1e-300), x0);
  const e0 = A.exponent(x);
  const m0 = A.significand(x);
  const top = A.k(Math.SQRT2);
  const m = A.ifLess(top, m0, A.mul(m0, A.k(0.5)), m0);
  // m in (0.707, 1.415]
  const e = A.ifLess(top, m0, A.add(e0, A.k(1)), e0);
  const s = A.div(A.sub(m, A.k(1)), A.add(m, A.k(1)));
  const z = A.mul(s, s); // ln m = 2 atanh s
  let p = A.k(1 / 21);
  for (let i = 19; i >= 1; i -= 2)
    p = A.add(A.mul(p, z), A.k(1 / i));
  return A.add(
    A.mul(e, A.k(LN2_HI)),
    A.add(A.mul(A.mul(A.k(2), s), p), A.mul(e, A.k(LN2_LO)))
  );
}

const PI_HI = 3.1415926516056060791;
const PI_LO = 1.98418714791870343106e-9;

const SIN = [
  1,
  -1 / 6,
  1 / 120,
  -1 / 5040,
  1 / 362880,
  -1 / 39916800,
  1 / 6227020800,
  -1 / 1307674368000,
  1 / 355687428096000,
  -1 / 121645100408832000,
];

/**
 * the sine of x, for |x| up to about a million: an error below
 * 1e-15, plus what the angle has already lost
 */
export function sin<N>(A: Algebra<N>, x: N): N {
  const k = A.nearest(A.mul(x, A.k(1 / Math.PI)));
  const r = A.sub(
    A.sub(x, A.mul(k, A.k(PI_HI))),
    A.mul(k, A.k(PI_LO))
  );
  const z = A.mul(r, r); // |r| <= pi / 2
  let p = A.k(SIN[SIN.length - 1]);
  for (let i = SIN.length - 2; i >= 0; i--)
    p = A.add(A.mul(p, z), A.k(SIN[i]));
  // 0 or 1
  const odd = A.sub(k, A.mul(A.k(2), A.floor(A.mul(k, A.k(0.5)))));
  return A.mul(A.mul(r, p), A.sub(A.k(1), A.mul(A.k(2), odd)));
}

const F = new Float64Array(1);

// a double and its two halves, low half first
const H = new Int32Array(F.buffer);

export const nearest = (x: number): number => {
  const f = Math.floor(x);
  const d = x - f;
  if (!Number.isFinite(x)) return x;
  const r = d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 === 0 ? f : f + 1;
  return r === 0 && (x < 0 || Object.is(x, -0)) ? -0 : r;
};

export const pow2 = (k: number): number => {
  H[0] = 0;
  H[1] = (k + 1023) << 20;
  return F[0];
};

export const exponent = (x: number): number => {
  F[0] = x;
  return (H[1] >>> 20) - 1023;
};

export const significand = (x: number): number => {
  F[0] = x;
  H[1] = (H[1] & 0xfffff) | 0x3ff00000;
  return F[0];
};

/** the arithmetic of JavaScript numbers */
export const NUM: Algebra<number> = {
  k: (x) => x,
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => a / b,
  min: Math.min, max: Math.max, floor: Math.floor, nearest, pow2,
  exponent, significand,
  ifLess: (a, b, x, y) => (a < b ? x : y),
};

/**
 * the three functions as JavaScript source: the same algebra on
 * text, one constant per operation
 */
export function source(): string {
  const make = (
    name: string,
    f: (A: Algebra<string>, x: string) => string
  ): string => {
    const lines: string[] = [];
    const put = (e: string) => {
      lines.push(`const t${lines.length} = ${e};`);
      return `t${lines.length - 1}`;
    };
    const two = (op: string) => (a: string, b: string) =>
      put(`${a} ${op} ${b}`);
    const call =
      (g: string) =>
      (...a: string[]) =>
        put(`${g}(${a.join(', ')})`);
    const A: Algebra<string> = {
      k: (x) => (x < 0 ? `(${x})` : String(x)),
      add: two('+'),
      sub: two('-'),
      mul: two('*'),
      div: two('/'),
      min: call('Math.min'),
      max: call('Math.max'),
      floor: call('Math.floor'),
      nearest: (a) =>
        put(`(${a} + 6755399441055744) - 6755399441055744`),
      pow2: (k) =>
        put(`(H[0] = 0, H[1] = (${k} + 1023) << 20, F[0])`),
      exponent: (a) => put(`(F[0] = ${a}, (H[1] >>> 20) - 1023)`),
      significand: (a) =>
        put(
          `(F[0] = ${a}, H[1] = (H[1] & 0xfffff) | 0x3ff00000, `
            + 'F[0])'
        ),
      ifLess: (a, b, x, y) => put(`${a} < ${b} ? ${x} : ${y}`),
    };
    const r = f(A, 'x');
    return `function ${name}(x) { ${lines.join(' ')} return ${r}; }`;
  };
  return (
    'const F = new Float64Array(1), H = new Int32Array(F.buffer);\n'
    + `${make('exp', exp)}\n`
    + `${make('log', log)}\n`
    + `${make('sin', sin)}`
  );
}
