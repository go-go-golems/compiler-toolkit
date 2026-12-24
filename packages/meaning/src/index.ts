// index.ts — @go-go-golems/ctk-meaning: write what an op means once, in terms of Mid's number operations, and get
// from it an interpreter, a lowering to Mid, the ranges of its results, and proofs about rewrites and lowerings.
//
//   words.ts     `m`, the vocabulary of meanings, and what an interpretation of it supplies; meanings on numbers
//   means.ts     `means(spec, f)`: the spec of an op, from its meaning
//   mid.ts       the meanings of Mid's own ops
//   flow.ts      where control goes and what it carries, for phis and for block parameters
//   lower.ts     meanings on a Mid builder; `toMid`, a module as a Mid program
//   range.ts     ranges of integers, and what each instruction does to them
//   ranges.ts    meanings on ranges; `ranges`, the analysis
//   term.ts      terms: formulas over the inputs, with the algebra that always holds
//   solve.ts     whether an input makes a condition hold
//   symbolic.ts  meanings on terms; running a function on them
//   compare.ts   `compare`: whether two functions do the same for every input
//   fill.ts      the programs that a rule or a lowering is tried on
//   check.ts     the checks of rules, lowerings, passes and ops
//   report.ts    what a check found
//
// The guide is docs/guide.md; docs/implementation.md explains how it works.

export { means, meaningOf } from './means.ts';
export type { Bounds, Meaning, MeansFields, Meant } from './means.ts';
export { SCALARS, numbers, words } from './words.ts';
export type { Arg, Carried, Family, Interpretation, MinMax, Scalar, ValType, Words } from './words.ts';
export { onMid, toMid } from './lower.ts';
export type { ToMidOptions } from './lower.ts';
export { below, between, constantOf, exactly, has, textRange, within } from './range.ts';
export type { Range } from './range.ts';
export { ranges, rangesOf } from './ranges.ts';
export type { Ranges } from './ranges.ts';
export { compare } from './compare.ts';
export type { CompareOptions, Comparison } from './compare.ts';
export { checkLowering, checkOps, checkPass, checkRules } from './check.ts';
export type { CheckOptions } from './check.ts';
export { Report } from './report.ts';
export type { Example, Result } from './report.ts';
