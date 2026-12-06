// affine.ts — affine forms over named index variables and shape symbols, the dependence distances between a read and
// its reader, and the direction vectors that decide whether a loop nest keeps an accumulation's order. Ported from the
// workbench's src/stdlib/affine/{forms,distances,directions}.ts; this is plain data and arithmetic, nothing of the
// toolkit fits here.

/** A constant plus one coefficient per variable, in name order: equal forms have equal JSON. */
export interface Affine {
  constant: number;
  terms: [string, number][];
}
export const constant = (value: number): Affine => ({ constant: value, terms: [] });
export const variable = (name: string): Affine => ({ constant: 0, terms: [[name, 1]] });

/**
 * `a + scale * b`, exactly: every coefficient is computed as a BigInt, and a result whose coefficients are not all safe
 * integers is refused ("Affine integer overflow").
 */
export function add(a: Affine, b: Affine, scale = 1): Affine {
  const big = (n: number) => BigInt(n);
  const terms = new Map(a.terms.map(([name, k]): [string, bigint] => [name, big(k)]));
  for (const [name, k] of b.terms) terms.set(name, (terms.get(name) ?? 0n) + big(k) * big(scale));
  const result = {
    constant: Number(big(a.constant) + big(b.constant) * big(scale)),
    terms: [...terms]
      .filter(([, k]) => k !== 0n)
      .map(([name, k]): [string, number] => [name, Number(k)])
      .sort(([x], [y]) => (x < y ? -1 : 1)),
  };
  if (![result.constant, ...result.terms.map(([, k]) => k)].every(Number.isSafeInteger))
    throw Error('Affine integer overflow');
  return result;
}
/** The form with each variable that `bindings` names replaced by its form. */
export function substitute(a: Affine, bindings: ReadonlyMap<string, Affine>): Affine {
  return a.terms.reduce((v, [name, k]) => add(v, bindings.get(name) ?? variable(name), k), constant(a.constant));
}
/** The form's value where every variable has a number. */
export function value(a: Affine, env: ReadonlyMap<string, number>): number {
  return a.terms.reduce((v, [name, k]) => v + env.get(name)! * k, a.constant);
}
/** The variable a form is, when it is one variable with coefficient 1 and no constant. */
export function plain(a: Affine): string | undefined {
  return a.constant === 0 && a.terms.length === 1 && a.terms[0][1] === 1 ? a.terms[0][0] : undefined;
}
export const same = (a: Affine, b: Affine) => JSON.stringify(a) === JSON.stringify(b);
/** How fusion's reasons print a form: `2*i + j + 1`. */
export const text = (a: Affine) =>
  [
    ...a.terms.map(([n, k]) => (k === 1 ? n : `${k}*${n}`)),
    ...(a.constant || !a.terms.length ? [a.constant] : []),
  ].join(' + ');

// ---- dependence distances ----

/** The distance vector of a read: `axes[p] - indices[p]` at each position. */
export function distanceVector(axes: readonly string[], indices: readonly Affine[]): Affine[] {
  return axes.map((axis, p) => add(variable(axis), indices[p], -1));
}
/** Whether a form is zero: the read is aligned at that position. */
export const isZero = (a: Affine): boolean => a.constant === 0 && a.terms.length === 0;

// ---- direction vectors (Allen and Kennedy, sections 2.2, 5.2 and 9.3) ----

export type Direction = '<' | '=' | '>' | '*';
/** The direction of a distance (sink minus source): its sign when it is a constant, `*` when symbolic. */
export function direction(distance: Affine): Direction {
  if (distance.terms.length) return '*';
  return distance.constant > 0 ? '<' : distance.constant < 0 ? '>' : '=';
}
const mined: Record<Direction, [Direction, Direction][]> = {
  '=': [['=', '=']],
  '<': [
    ['=', '<'],
    ['<', '*'],
  ],
  '>': [
    ['=', '>'],
    ['>', '*'],
  ],
  '*': [['*', '*']],
};
/** The vectors after strip-mining the loop at `position` into an outer loop there and an inner loop after it. */
export function stripMine(vectors: readonly (readonly Direction[])[], position: number): Direction[][] {
  return vectors.flatMap(v =>
    mined[v[position]].map(pair => [...v.slice(0, position), ...pair, ...v.slice(position + 1)]),
  );
}
export interface ScheduledLoop {
  readonly position: number;
  readonly parallel: boolean;
}
export interface OrderViolation {
  readonly vector: readonly Direction[];
  readonly position: number;
  readonly kind: 'parallel' | 'reversed';
}
/**
 * The first dependence a loop nest does not respect, or undefined. A dependence between two iterations of a parallel
 * loop is a violation; otherwise the serial loops, in nest order, must run the source first.
 */
export function orderViolation(
  vectors: readonly (readonly Direction[])[],
  nest: readonly ScheduledLoop[],
): OrderViolation | undefined {
  for (const vector of vectors) {
    const concurrent = nest.find(l => l.parallel && vector[l.position] !== '=');
    if (concurrent) return { vector, position: concurrent.position, kind: 'parallel' };
    const first = nest.find(l => vector[l.position] !== '=');
    if (first && vector[first.position] !== '<') return { vector, position: first.position, kind: 'reversed' };
  }
  return undefined;
}
