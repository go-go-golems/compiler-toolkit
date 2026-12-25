// index.ts — the toolkit: tk.ir, tk.fragment and tk.frag, tk.rules, tk.pass, tk.analysis, tk.seq / fixpoint / when /
// choose / ifChanged, tk.lower, tk.instrument / stage / instruments, tk.attr, tk.graph and tk.view, tk.std (algorithms
// and passes), tk.lattice. The types an IR carries (ValueOf, BuilderOfIR, …) are exported alongside, for annotations.

import { strict, checks, TkError } from './diag.ts';
import { IR, Fragment } from './ir.ts';
import type { Fn, GraphView } from './function.ts';
import { cfg, ssa, edges, machine, regions, REGS } from './frag.ts';
import { RuleSet } from './rules.ts';
import { Pass, Analysis, pipeline, changes, seq, fixpoint, when, choose, ifChanged } from './pass.ts';
import { instrument, stage, trace, time, verify, skip, only, fuel } from './instrument.ts';
import { Lowering } from './lower.ts';
import { Emit } from './emit.ts';
import { attr } from './data.ts';
import { param } from './docs.ts';
import { replay } from './replay.ts';
import { StageGraph } from './stages.ts';
import { asGraph, depthFirst, dominators, loops, scc } from './std/graph.ts';
import { dataflow } from './std/dataflow.ts';
import { sets, constants, TOP } from './std/lattice.ts';
import { fold, dce, cse, sweep, hoist, verifySSA } from './std/passes.ts';
import { liveness } from './std/liveness.ts';
import { ssaBuilder } from './std/ssa.ts';
import { asm } from './std/asm.ts';
import type { AnyValue, FragShape, Shape } from './types.ts';

const named = <T extends object>(name: string, o: T): T => strict(o, () => name);

const tkObject = {
  /** a new IR, with only the built-in op `param`; grow it with .op(…) and .use(…) */
  ir: (name: string): IR => new IR(name),
  /** a new fragment: members for values (.op), for builders (.builder), setup for IRs (.define) */
  fragment: (name: string): Fragment<{ ops: {}; value: {}; builder: {} }> => new Fragment(name),
  frag: named('tk.frag', { cfg, ssa, edges, machine, regions }),
  /** a rule set over an IR's ops */
  rules: <S extends Shape>(name: string, ir: IR<S>): RuleSet<S> => new RuleSet(name, ir),
  /** a pass; V types the values .each(…) sees */
  pass: <V = AnyValue>(name: string): Pass<V> => new Pass<V>(name),
  /** an analysis: a function of a function, cached per revision ({ on: 'cfg' }: per control-flow revision) */
  analysis: <R, F = Fn<any>>(name: string, compute: (fn: F) => R, opts?: { on?: 'all' | 'cfg' }): Analysis<R, F> =>
    new Analysis(name, compute, opts),
  changes,
  replay,
  param,
  pipeline,
  seq,
  fixpoint,
  when,
  choose,
  ifChanged,
  /** run f with instruments installed: hooks before and after every pass, rule set, lowering and stage (scoped) */
  instrument,
  /** run f as a named stage of a compiler that is no pass (parsing, a lowering by hand): its actor, and a step instruments see */
  stage,
  /** the built-in instruments */
  instruments: named('tk.instruments', { trace, time, verify, skip, only, fuel }),
  /** a lowering from one IR to another; with { many: true }, a source value stands for a list of target values */
  lower: <F extends Shape, T extends Shape, const O extends { many?: boolean } = {}>(
    from: IR<F>,
    to: IR<T>,
    name?: string,
    opts?: O,
  ): Lowering<F, T, O extends { many: true } ? true : false> => new Lowering(from, to, name, !!opts?.many) as any,
  /** from an IR to text, from the outside in */
  emit: <S extends Shape>(from: IR<S>, name?: string): Emit<S> => new Emit(from, name),
  attr,
  /** a compilation as a graph of stages */
  graph: (name: string): StageGraph => new StageGraph(name),
  view: named('tk.view', { graph: <N>(spec: GraphView<N>) => asGraph(spec) }),
  std: named('tk.std', { fold, dce, cse, sweep, hoist, verifySSA, ssaBuilder, liveness, dataflow, dominators, loops, scc, depthFirst, asm }),
  lattice: named('tk.lattice', { sets, constants, TOP }),
  regs: REGS,
  checks,
  TkError,
};
/** the toolkit */
export const tk: typeof tkObject = named('tk', tkObject);

export { TkError };
export { IR, Fragment } from './ir.ts';
export { Value } from './value.ts';
export { Block, Fn, Module } from './function.ts';
export { Builder } from './builder.ts';
export type { GraphView, LogEvent, Diff } from './function.ts';
export type { Loc } from './cursor.ts';
export type { SideTable } from './attributes.ts';
export { Documented } from './docs.ts';
export type { Documentation, Help, Selection, Parameter, ParamControl, ParamMap, Settings } from './docs.ts';
export type { Pass, Analysis, Pipeline, Combinator, ObserveStep } from './pass.ts';
export type { RuleSet, Rule, Bindings, Pattern } from './rules.ts';
export type { Lowering, LowerCase, Inner } from './lower.ts';
export type { Emit, EmitCase, Out } from './emit.ts';
export type { Instrument, PassEvent, PassDone, StepKind, TraceStep, TraceOptions, TraceInstrument, PassTime, TimeInstrument, FuelInstrument } from './instrument.ts';
export type { Replay, ReplayOptions, ReplayPlan, ReplayStep, ReplayResult } from './replay.ts';
export { Collection } from './collection.ts';
export type { Op } from './ir.ts';
export type { StageGraph, Stages, Stage } from './stages.ts';
export type { Dominators, Loop, Loops, DepthFirst } from './std/graph.ts';
export type { Liveness, LivenessOptions } from './std/liveness.ts';
export type { Problem, Solution } from './std/dataflow.ts';
export { VariableSsa } from './std/ssa.ts';
export type { VariablePolicy } from './std/ssa.ts';
export type { Asm, AsmLine } from './std/asm.ts';
export type { CfgShape, SsaShape, EdgesShape, MachineShape, RegionsShape, ValueOfBuilder } from './frag.ts';
export type * from './types.ts';
export type { FragShape, Shape };
export { Plan } from './plan.ts';
export type { Step, BoundStep } from './plan.ts';
