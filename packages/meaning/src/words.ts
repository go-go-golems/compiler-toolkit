// words.ts — the vocabulary meanings are written in, and what it takes to read them in some way.
//
// A meaning is a function of `m` and uses nothing but what `m` offers: Wasm's number instructions under their Wasm
// names (`m.i32.add(x, y)` is `i32.add`), a choice, and a trap. It never sees what a value is. An `Interpretation`
// says that, and what the instructions do to such values, in five functions; `words` turns it into an `m`. The
// package has four: numbers (here), Mid's builder (lower.ts), ranges (ranges.ts) and terms (symbolic.ts).

import { BINARY, F32_NAN, F64_NAN, SIGS, UNARY, f32bits, f64bits, trap } from '@go-go-golems/ctk-mid';

/** the types a meaning computes with, as Mid carries them: see `Carried` */
export type ValType = 'i32' | 'i64' | 'f32' | 'f64';
/**
 * a value at run time, as Mid carries it: an i32 is a signed number, an i64 a signed BigInt, an f32 and an f64 their
 * IEEE bits (an unsigned number, an unsigned BigInt)
 */
export type Carried = number | bigint;

type Unary = keyof typeof UNARY;
type Binary = keyof typeof BINARY;
/** the name of a number instruction, such as 'i32.add' */
export type Scalar = Unary | Binary;
/** what an instruction takes: a value, or a plain number for an integer constant */
export type Arg<V> = V | number | bigint;

type After<N, T extends string> = N extends `${T}.${infer O}` ? O : never;
/** the instructions whose Wasm names start with T, and T's constants */
export type Family<T extends ValType, V> = {
  readonly [N in Unary as After<N, T>]: (x: Arg<V>) => V;
} & {
  readonly [N in Binary as After<N, T>]: (x: Arg<V>, y: Arg<V>) => V;
} & {
  /** a constant; an integer constant can also be written as a plain number where a value is expected */
  readonly const: (n: number | bigint) => V;
};
/** the smaller or larger of two integers, read as signed or unsigned: a comparison and a choice */
export interface MinMax<V> {
  readonly min_s: (x: Arg<V>, y: Arg<V>) => V;
  readonly max_s: (x: Arg<V>, y: Arg<V>) => V;
  readonly min_u: (x: Arg<V>, y: Arg<V>) => V;
  readonly max_u: (x: Arg<V>, y: Arg<V>) => V;
}

/** `m`: everything a meaning may use */
export interface Words<V> {
  readonly i32: Family<'i32', V> & MinMax<V>;
  readonly i64: Family<'i64', V> & MinMax<V>;
  readonly f32: Family<'f32', V>;
  readonly f64: Family<'f64', V>;
  /** a when c is not zero, else b; both are worked out */
  select(c: Arg<V>, a: Arg<V>, b: Arg<V>): V;
  /** stop the program when c is not zero */
  trapIf(c: Arg<V>, message?: string): void;
}

/** what a value is, and what a meaning's words do to one: all that a new way of reading meanings has to supply */
export interface Interpretation<V> {
  const(type: ValType, n: number | bigint): V;
  op(name: Scalar, args: V[]): V;
  select(c: V, a: V, b: V): V;
  trapIf(c: V, message: string): void;
  typeOf(v: V): ValType;
  /** set when the values are plain numbers themselves: then a choice has nothing to turn into a constant */
  plain?: boolean;
}

/** the number instructions, each with the types it takes and gives */
export const SCALARS: ReadonlyMap<Scalar, { params: ValType[]; result: ValType }> = new Map(
  [...Object.keys(UNARY), ...Object.keys(BINARY)].map(name => {
    const { params, results } = SIGS.get(name)!;
    return [name as Scalar, { params: params as ValType[], result: results[0] as ValType }];
  }),
);

const plain = (x: unknown): x is number | bigint => typeof x === 'number' || typeof x === 'bigint';

/** the `m` of an interpretation */
export function words<V>(on: Interpretation<V>): Words<V> {
  const lift = (type: ValType, x: Arg<V>): V => {
    if (!plain(x)) return x;
    if (type[0] === 'i') return on.const(type, x);
    if (on.plain) return x as V; // a float's bits
    throw new TypeError(`the number ${x} stands for an integer: write ${type}.const(${x}) for a float`);
  };
  const m: Record<string, any> = { i32: {}, i64: {}, f32: {}, f64: {} };
  for (const type of ['i32', 'i64', 'f32', 'f64'] as const) m[type].const = (n: number | bigint) => on.const(type, n);
  for (const [name, { params }] of SCALARS) {
    const [p, q] = params;
    m[name.slice(0, 3)][name.slice(4)] = q
      ? (x: Arg<V>, y: Arg<V>) => on.op(name, [lift(p, x), lift(q, y)])
      : (x: Arg<V>) => on.op(name, [lift(p, x)]);
  }
  // a plain number beside a value has that value's type; two plain numbers are i32s, two BigInts are i64s
  const select = (c: Arg<V>, a: Arg<V>, b: Arg<V>): V => {
    if (on.plain) return on.select(c as V, a as V, b as V);
    const type = plain(a) ? (plain(b) ? (typeof a === 'bigint' ? 'i64' : 'i32') : on.typeOf(b)) : on.typeOf(a);
    return on.select(lift('i32', c), lift(type, a), lift(type, b));
  };
  for (const t of ['i32', 'i64'] as const)
    for (const sign of ['s', 'u'] as const)
      for (const [name, less] of [['min', 'lt'], ['max', 'gt']] as const)
        m[t][`${name}_${sign}`] = (x: Arg<V>, y: Arg<V>) => {
          const a = lift(t, x), b = lift(t, y);
          return on.select(on.op(`${t}.${less}_${sign}`, [a, b]), a, b);
        };
  m.select = select;
  m.trapIf = (c: Arg<V>, message = 'trap') => on.trapIf(lift('i32', c), message);
  return m as unknown as Words<V>;
}

/** a number as Mid carries a constant of this type */
export function carried(type: ValType, n: number | bigint): Carried {
  switch (type) {
    case 'i32':
      return typeof n === 'bigint' ? Number(BigInt.asIntN(32, n)) : n | 0;
    case 'i64':
      return BigInt.asIntN(64, BigInt(n));
    case 'f32':
      return n !== n ? F32_NAN : f32bits(Math.fround(Number(n)));
    case 'f64':
      return n !== n ? F64_NAN : f64bits(Number(n));
  }
}

/** a value a meaning gave on numbers, which may be a plain number, as Mid carries a value of this type */
export const settle = (type: ValType, x: Carried): Carried =>
  type === 'f32' ? Number(x) >>> 0 : type === 'f64' ? BigInt.asUintN(64, BigInt(x)) : carried(type, x);

const TABLE: Record<string, (...xs: any[]) => Carried> = { ...UNARY, ...BINARY };
/** one instruction on numbers, as Mid's interpreter runs it; it throws where the instruction traps */
export const onNumber = (name: Scalar, args: Carried[]): Carried => TABLE[name](...args);

/** meanings on numbers: the functions Mid's own interpreter runs, so a derived `eval` is exact */
export const numbers: Words<Carried> = words<Carried>({
  const: carried,
  op: onNumber,
  select: (c, a, b) => (c ? a : b),
  trapIf: (c, message) => void (c && trap(message)),
  typeOf: v => (typeof v === 'bigint' ? 'i64' : 'i32'),
  plain: true,
});
