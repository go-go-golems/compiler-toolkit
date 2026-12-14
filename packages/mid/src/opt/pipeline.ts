// opt/pipeline.ts — the optimizer every front end's mid can go through before the targets' own pipelines (design
// `7): the target-independent passes of opt/, in order. ctk-c runs it on every program it lowers (apps/c's
// compileProgram), so x86-64, AArch64, RV32 and the Wasm output all start from optimized mid.
//
//   simplify   folding, identities, rotates, address offsets, small copies, branches on constants and diamonds as
//              selects, CFG cleanup, dce (simplify.ts)
//   inline     small non-recursive callees and always_inline ones, callees first, each caller simplified after
//              (inline.ts), and its tail recursion made a loop (tre.ts)
//   gvn        common subexpressions, loads past writes that cannot touch them, stores forwarded, global reads (gvn.ts)
//   licm       loop-invariant values and loads to preheaders (licm.ts)
//   idiom      a loop that stores one value at consecutive addresses becomes memory.fill (idiom.ts; memoryUB only)
//   promote    a word of a static object a loop loads and stores, which nothing else in the loop reaches, kept in a
//              value through the loop (promote.ts; whole programs only), then simplify and gvn again
//   unswitch   a loop that branches on an invariant condition as two loops, one per outcome (unswitch.ts), then
//              simplify and gvn again
//   sr         addresses of induction variables walked as pointers (sr.ts), then simplify again
//
// After it, a front end that knows its module's roots (exports, table) removes the functions nothing reaches any more
// (dead.ts, removeDeadFunctions: ctk-c's static functions every call of which was inlined).
//
// Each pass is a toolkit pass (tk.pass) under its name, so provenance credits each change to the pass that made it, and
// the toolkit's instruments see every pass on every function: tk.instruments.skip(OPT_PASSES' names) and only([lo, hi])
// bisect a miscompile (ctk-c's CTK_OPT_SKIP and CTK_OPT_FUNCS), trace and time watch the optimizer (the workbench).

import { Documented, tk } from '@go-go-golems/compiler-toolkit';
import type { Applicable, Help, ModuleOf, Pass, Selection } from '@go-go-golems/compiler-toolkit';
import type { MidIR } from '../ir.ts';
import { simplifyFunction } from './simplify.ts';
import { inlineCalls } from './inline.ts';
import { gvnFunction } from './gvn.ts';
import { treFunction } from './tre.ts';
import { licmFunction } from './licm.ts';
import { srFunction } from './sr.ts';
import { unswitchFunction } from './unswitch.ts';
import { promoteFunction } from './promote.ts';
import { idiomFunction } from './idiom.ts';
import { GlobalEscapes } from './alias.ts';
import type { ModuleTypes } from './alias.ts';
import type { AnyFn, OptOptions } from './util.ts';

export type { OptOptions } from './util.ts';

/** the largest callee the optimizer inlines (values, after simplification) */
export const OPT_MAX_CALLEE = 40;

/** the passes optimizeMid runs, by name (what tk.instruments.skip takes, and what provenance and traces show) */
export const OPT_PASSES = ['inline', 'tre', 'simplify', 'gvn', 'licm', 'idiom', 'promote', 'unswitch', 'sr'] as const;

type IR = ModuleOf<MidIR>;
/** Frontend and linker facts. Escape information is derived from the working copy after inline. */
export type MidFacts = Omit<OptOptions, 'globals'>;
export type MidStrategy = 'standard' | 'baseline' | MidStrategyBuilder;
export type MidSettings = { maxCallee: number };

const transforms = {
  simplify: simplifyFunction, tre: treFunction, gvn: gvnFunction, licm: licmFunction, idiom: idiomFunction,
  promote: promoteFunction, unswitch: unswitchFunction, sr: srFunction,
};
export type MidFunctionPass = keyof typeof transforms | Pass<any, any, any>;
export type MidRegion = 'inline' | 'cleanup' | 'function';
export interface MidOccurrence {
  readonly slot: string;
  readonly name: string;
  readonly region: MidRegion;
  readonly whenChanged?: string;
  readonly enabled: boolean;
}
export interface MidObservation {
  readonly slot: string;
  readonly name: string;
  readonly fn?: string;
  readonly status: 'executed' | 'disabled' | 'instrument-skipped' | 'parent-disabled' | 'unchanged';
  /** Present only for an executed pass. */
  readonly changed?: boolean;
  /** Toolkit self time, excluding nested instrumented steps. Absent for skipped occurrences. */
  readonly selfMs?: number;
}
type Observe = (event: MidObservation) => void;

const summaries: Record<typeof OPT_PASSES[number], string> = {
  inline: 'Inline calls in callee-first order, cleaning each function after visiting it.',
  simplify: 'Fold instructions, simplify control flow and remove dead values.',
  tre: 'Convert eligible self-recursive tail calls to loops.',
  gvn: 'Share equivalent expressions and forward safe memory reads.',
  licm: 'Hoist loop-invariant computations that are safe before the loop.',
  idiom: 'Recognize fill loops where the frontend permits memory UB.',
  promote: 'Keep an isolated static word in a value across a loop.',
  unswitch: 'Specialize a loop for each outcome of an invariant branch.',
  sr: 'Replace repeated address arithmetic with increments.',
};

/** A slot has a stable identity even when disabled or occupied by a different pass. */
export class MidStep implements MidOccurrence {
  declare readonly slot: string;
  declare readonly region: MidRegion;
  declare readonly pass: 'inline' | MidFunctionPass;
  declare readonly whenChanged?: string;
  declare readonly enabled: boolean;
  constructor(region: MidRegion, slot: string, pass: MidStep['pass'], whenChanged?: string, enabled = true) {
    this.region = region;
    this.slot = slot;
    this.pass = pass;
    this.whenChanged = whenChanged;
    this.enabled = enabled;
    Object.freeze(this);
  }
  get name(): string { return typeof this.pass === 'string' ? this.pass : this.pass.name; }
  help(selection?: Selection): Help {
    return typeof this.pass === 'string' ? { summary: summaries[this.pass] } : this.pass.help(selection);
  }
  describe(): MidOccurrence {
    const { slot, name, region, whenChanged, enabled } = this;
    return { slot, name, region, whenChanged, enabled };
  }
}

/** A stable view. Inspecting it never applies a pass or evaluates a documentation callback. */
export class MidSteps {
  declare private readonly steps: readonly MidStep[];
  constructor(steps: readonly MidStep[]) { this.steps = steps; }
  [Symbol.iterator]() { return this.steps[Symbol.iterator](); }
  get(slot: string): MidStep {
    const step = this.steps.find(s => s.slot === slot);
    if (!step) throw new Error(`unknown Mid slot: ${slot}`);
    return step;
  }
  describe(): MidOccurrence[] { return this.steps.map(s => s.describe()); }
}

// A head may have a sequence of dependent passes. They all test the HEAD's result, even if the first one did
// nothing. Keep each continuation contiguous. This is the only definition used by execution and inspection.
function schedule() {
  const steps = [new MidStep('inline', 'module/inline', 'inline')];
  function add(region: 'cleanup' | 'function', pass: keyof typeof transforms, name: string, ...after: (keyof typeof transforms)[]) {
    const slot = `${region}/${name}`;
    steps.push(new MidStep(region, slot, pass));
    for (const op of after) steps.push(new MidStep(region, `${region}/after-${name}/${op}`, op, slot));
  }
  add('cleanup', 'simplify', 'simplify');
  add('cleanup', 'tre', 'tre', 'simplify');
  add('function', 'gvn', 'initial-gvn');
  add('function', 'licm', 'licm', 'gvn');
  add('function', 'idiom', 'idiom', 'simplify');
  add('function', 'promote', 'promote', 'simplify', 'gvn');
  add('function', 'unswitch', 'unswitch', 'simplify', 'gvn');
  add('function', 'sr', 'sr', 'gvn');
  add('function', 'simplify', 'final-simplify');
  return steps;
}
const standard = schedule();
const maxCallee = tk.param('maxCallee').integer().min(0).default(OPT_MAX_CALLEE)
  .doc({ summary: 'Maximum hot values in an ordinary callee after cleanup.' });

function checkFunction(step: MidStep, pass: MidFunctionPass) {
  if (step.region === 'inline') throw new Error('module/inline accepts disable only');
  if (typeof pass === 'string' ? !Object.hasOwn(transforms, pass) : !['run', 'each', 'rules'].includes(pass.kind ?? ''))
    throw new Error(`${step.slot} expects a function pass`);
}

export class MidStrategyBuilder extends Documented<MidSettings> {
  declare readonly name: string;
  private order = standard;
  private limit = OPT_MAX_CALLEE;
  private observers: Observe[] = [];
  constructor(name: string) { super(); this.name = name; }
  protected settings(): MidSettings { return { maxCallee: this.limit }; }
  controls(selection?: Selection) { return [maxCallee.control(this.limit, selection)]; }
  configure(settings: Partial<MidSettings>): this {
    if (settings.maxCallee !== undefined) this.limit = maxCallee.read(settings.maxCallee);
    return this;
  }
  use(fragment: (plan: this) => void): this { fragment(this); return this; }
  steps(): MidSteps { return new MidSteps(this.order); }
  disable(slot: string): this {
    const s = this.steps().get(slot);
    this.order = this.order.map(t => t === s ? new MidStep(s.region, slot, s.pass, s.whenChanged, false) : t);
    return this;
  }
  replace(slot: string, pass: MidFunctionPass): this {
    const s = this.steps().get(slot);
    checkFunction(s, pass);
    this.order = this.order.map(t => t === s ? new MidStep(s.region, slot, pass, s.whenChanged, s.enabled) : t);
    return this;
  }
  /** A pass object supplies its own slot name. Use an explicit id for a repeated occurrence. */
  before(slot: string, id: string | Pass<any, any, any>, pass?: MidFunctionPass): this {
    return this.insert(slot, false, id, pass);
  }
  /** After a head means after its whole conditional. After a child stays inside the conditional. */
  after(slot: string, id: string | Pass<any, any, any>, pass?: MidFunctionPass): this {
    return this.insert(slot, true, id, pass);
  }
  private insert(slot: string, after: boolean, id: string | Pass<any, any, any>, pass?: MidFunctionPass): this {
    const anchor = this.steps().get(slot);
    const key = typeof id === 'string' ? id : id.name;
    const op = typeof id === 'string' ? pass : id;
    if (!op) throw new Error(`${key} needs a function pass`);
    checkFunction(anchor, op);
    if (this.order.some(s => s.slot === key)) throw new Error(`duplicate Mid slot: ${key}`);
    let i = this.order.indexOf(anchor);
    if (after) {
      i++;
      while (this.order[i]?.whenChanged === slot) i++;
    }
    const step = new MidStep(anchor.region, key, op, anchor.whenChanged);
    this.order = [...this.order.slice(0, i), step, ...this.order.slice(i)];
    return this;
  }
  observe(f: Observe): this { this.observers.push(f); return this; }
  run(ir: IR, facts: MidFacts = {}): void { optimizeMid(ir, facts, this); }
  /** Freeze configuration for one execution. A later builder edit affects the next execution only. */
  resolve() {
    return { order: this.order as readonly MidStep[], maxCallee: this.limit, observers: this.observers.slice() };
  }
}
export function midStrategy(name: string): MidStrategyBuilder { return new MidStrategyBuilder(name); }

function resolve(strategy: MidStrategy) {
  return typeof strategy === 'string'
    ? { order: strategy === 'standard' ? standard : [], maxCallee: OPT_MAX_CALLEE, observers: [] as Observe[] }
    : strategy.resolve();
}
export function describeMidStrategy(strategy: MidStrategy = 'standard'): MidOccurrence[] {
  return new MidSteps(resolve(strategy).order).describe();
}

type Plan = ReturnType<typeof resolve>;

// A skipped pass has no after event. In a nested pass the outer event arrives
// last, and its self time excludes instrumented children such as inline cleanup.
function observeStep(step: MidStep, pass: Applicable, target: AnyFn | IR, emit: Observe,
                     blocked?: 'unchanged' | 'parent-disabled', fn?: string): boolean | undefined {
  const key = { slot: step.slot, name: step.name, ...(fn === undefined ? {} : { fn }) };
  if (!step.enabled || blocked) {
    emit(Object.freeze({ ...key, status: !step.enabled ? 'disabled' : blocked! }));
    return undefined;
  }
  let selfMs: number | undefined;
  const changed = tk.instrument({ after(e) { selfMs = e.self; } }, () => tk.changes(pass, target, step.slot));
  if (selfMs === undefined) {
    emit(Object.freeze({ ...key, status: 'instrument-skipped' }));
    return undefined;
  }
  emit(Object.freeze({ ...key, status: 'executed', changed, selfMs }));
  return changed;
}

/** Bind native toolkit passes once per region, then visit each function in its entirety. tk.changes is the
 * predicate of tk.ifChanged. Reading it here also distinguishes a false predicate from a disabled parent. */
function sequence(steps: readonly MidStep[], opts: OptOptions, observe?: Observe) {
  const actions = steps.map(step => {
    const op = step.pass;
    if (op === 'inline') throw new Error('inline needs a module');
    const pass = typeof op === 'string' ? tk.pass(op).run(f => transforms[op](f, opts)) : op;
    return { step, pass };
  });
  return (fn: AnyFn) => {
    let blocked: 'unchanged' | 'parent-disabled' | undefined;
    for (const { step, pass } of actions) {
      const skip = step.whenChanged ? blocked : undefined;
      const changed = observe ? observeStep(step, pass, fn, observe, skip, fn.name)
        : step.enabled && !skip ? tk.changes(pass, fn, step.slot) : undefined;
      if (!step.whenChanged) blocked = changed ? undefined : changed === false ? 'unchanged' : 'parent-disabled';
    }
  };
}

function inlineRegion(plan: Plan, facts: MidFacts, observe?: Observe): Applicable {
  const [head, ...cleanup] = plan.order.filter(s => s.region !== 'function');
  const limit = plan.maxCallee;
  return {
    name: 'inline+cleanup',
    applyTo(ir: IR) {
      const clean = sequence(cleanup, facts, observe);
      let inlined = false;
      const inline = tk.pass('inline').module(m => {
        inlined = true;
        inlineCalls(m, { selfLevels: 0, maxCallee: limit, after: clean, log: facts.log });
      });
      if (observe) observeStep(head, inline, ir, observe);
      else if (head.enabled) tk.changes(inline, ir, head.slot);
      if (!inlined) for (const fn of ir.fns) clean(fn);
      return ir;
    },
  };
}

function functionRegion(plan: Plan, facts: MidFacts, observe?: Observe): Applicable {
  const steps = plan.order.filter(s => s.region === 'function');
  return {
    name: 'function',
    applyTo(ir: IR) {
      // Never reuse escape information from another copy of the module.
      const wp = facts.wholeProgram;
      const globals = wp && new GlobalEscapes(ir.fns as AnyFn[], wp.addressedInData, ir.meta as unknown as ModuleTypes, wp.tableFunctions);
      const visit = sequence(steps, { ...facts, globals }, observe);
      for (const fn of ir.fns) visit(fn);
      return ir;
    },
  };
}

/** Batch compilation owns the mutable module. Baseline leaves it for the caller's mandatory preparation. */
export function optimizeMid(ir: IR, facts: MidFacts = {}, strategy: MidStrategy = 'standard', observe?: Observe): void {
  const plan = resolve(strategy);
  if (!plan.order.length) return;
  const emit: Observe | undefined = plan.observers.length ? e => {
    for (const f of plan.observers) f(e);
    observe?.(e);
  } : observe;
  inlineRegion(plan, facts, emit).applyTo(ir);
  functionRegion(plan, facts, emit).applyTo(ir);
}

// The prefix is unchanged when only a late pass changes. Compare actual pass identity for custom passes,
// including bound parameters, and stable names for built-ins. A builder can be edited between runs.
function samePrefix(a: Plan, b: Plan): boolean {
  const before = a.order.filter(s => s.region !== 'function');
  const after = b.order.filter(s => s.region !== 'function');
  return a.maxCallee === b.maxCallee && before.length === after.length && before.every((s, i) =>
    s.slot === after[i].slot && s.pass === after[i].pass && s.enabled === after[i].enabled && s.whenChanged === after[i].whenChanged);
}

/** One owner per stable input and frontend context. Replace the owner on a source, metadata, heap or facts change.
 * A new run returns a private module. Keep declaration edits such as dead-function removal outside this IR owner.
 * Hooks for a replayed prefix are not rerun. Its immutable observations are available on result.steps. */
export function midOptimizer(input: IR, facts: MidFacts = {}, copy?: (ir: IR) => IR) {
  const wp = facts.wholeProgram;
  const context: MidFacts = { ...facts, wholeProgram: wp && {
    addressedInData: new Set(wp.addressedInData), tableFunctions: wp.tableFunctions?.slice(),
  } };
  let evidence: MidObservation[] = [];
  let previous: Plan | undefined;
  let prefix: Applicable | undefined;
  let revision = input.revision;
  const owner = tk.replay<IR, readonly MidObservation[]>(input, {
    copy,
    capture(_ir, _pass, _i, run) {
      evidence = [];
      run();
      return Object.freeze(evidence);
    },
  });
  const record = (e: MidObservation) => {
    evidence.push(e);
    for (const f of previous!.observers) f(e);
  };
  return {
    clear() { owner.clear(); previous = prefix = undefined; evidence = []; },
    run(strategy: MidStrategy = 'standard') {
      const plan = resolve(strategy);
      const pipeline = tk.pipeline('mid', input.ir);
      if (revision !== input.revision) {
        revision = input.revision;
        owner.clear();
      }
      if (!plan.order.length) return owner.run(pipeline);
      if (!previous || !prefix || !samePrefix(previous, plan)) prefix = inlineRegion(plan, context, record);
      previous = plan;
      const run = pipeline.use(prefix, functionRegion(plan, context, record));
      return owner.run(run, { slots: ['inline+cleanup', 'function'], keep: 1 });
    },
  };
}
