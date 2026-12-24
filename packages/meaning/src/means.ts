// means.ts — an op's meaning: `means(spec, f)` makes the spec of an op from it, and `meaningOf(op)` finds it again.
//
// The meaning lives on the op, as the spec field `means` (the toolkit keeps every field of a spec), next to the types
// of its arguments and its result. So an op that exists gets one with `IR.extend(name, { means: … })`, and everything
// in this package takes an IR, a rule set or a function and reads the meanings off the ops it meets.

import type { AttrDecl, AttrValues, Op, OpSpec } from '@go-go-golems/compiler-toolkit';
import { numbers, settle } from './words.ts';
import type { Arg, Carried, ValType, Words } from './words.ts';
import { midMeaning } from './mid.ts';

/** what an op computes, from its arguments and its attributes, for any `m` */
export type Meaning<A = any> = <V>(m: Words<V>, args: V[], attrs: A) => Arg<V>;

/** the spec fields this package adds */
export interface MeansFields<A = any> {
  /** the types of the arguments; default: every one an i32 (for an op with '*' arguments, the last type repeats) */
  takes?: readonly ValType[];
  /** the type of the result; default: i32 */
  gives?: ValType;
  /** In generated handlers, numeric attributes may be used as word operands or returned directly. */
  wordAttrs?: boolean;
  /** which attribute values can occur; the checks try no others */
  valid?: (attrs: A) => boolean;
  /** for an op without a meaning: the least and the greatest value it gives, such as [0, 255] for a byte it reads */
  bounds?: Bounds | ((attrs: A) => Bounds);
}
export type Bounds = readonly [number | bigint, number | bigint];

/** an op's meaning with its types, as the rest of the package reads it */
export interface Meant extends Required<Pick<MeansFields, 'takes' | 'gives'>> {
  means: Meaning;
  valid: (attrs: any) => boolean;
}

/** what `means` takes: an op's spec, whose attributes and argument count are read off its type */
type SpecFor = Omit<OpSpec<any, any>, 'eval'> & MeansFields & { eval?: (args: any[], attrs: any, ctx: any) => any };
type AttrsIn<S> = S extends { attrs: infer A extends AttrDecl } ? A : {};
type ArgsIn<S> = S extends { args: infer C extends number | '*' } ? C : 0;

/**
 * The spec of an op, from its meaning: `.op('clamp', means({ args: 1, attrs: { lo: 'i32', hi: 'i32' } },
 * ({ i32 }, [x], { lo, hi }) => i32.max_s(lo, i32.min_s(x, hi))))`. Its `eval` is the meaning on numbers, unless the
 * spec has one.
 */
export function means<const S extends SpecFor>(
  spec: S,
  f: Meaning<AttrValues<AttrsIn<S>>>,
): OpSpec<AttrsIn<S>, ArgsIn<S>> & MeansFields & { means: Meaning } {
  if (typeof f !== 'function') throw new TypeError(`means(spec, f): f is a function (m, args, attrs) => value`);
  const gives = spec.gives ?? 'i32';
  const run = (args: Carried[], attrs: any) => settle(gives, f(numbers, args, attrs));
  DERIVED.add(run);
  return { eval: run, ...spec, means: f } as any;
}
const DERIVED = new WeakSet<object>();
/** whether an op's `eval` was made from its meaning, so that comparing the two would say nothing */
export const isDerived = (op: Op): boolean => !!op.spec.eval && DERIVED.has(op.spec.eval);

/** an op's meaning, or undefined for one that has none: such an op is a black box */
export function meaningOf(op: Op): Meant | undefined {
  const s = op.spec as OpSpec & MeansFields & { means?: Meaning };
  if (!s.means) return midMeaning(op);
  return { means: s.means, takes: s.takes ?? ['i32'], gives: s.gives ?? 'i32', valid: s.valid ?? (() => true) };
}
/** the type of an op's argument k; undefined for one that takes any type */
export const takesAt = (o: Pick<Meant, 'takes'>, k: number): ValType | undefined => o.takes[k] ?? o.takes[o.takes.length - 1];

/** what an op without a meaning says it can give */
export function boundsOf(op: Op, attrs: object): Bounds | undefined {
  const { bounds } = op.spec as MeansFields;
  return typeof bounds === 'function' ? bounds(attrs) : bounds;
}

/** run an op's meaning on numbers (it throws where the op traps) */
export const onNumbers = (o: Meant, args: Carried[], attrs: object): Carried => settle(o.gives, o.means(numbers, args, attrs));
