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

import { Plan, tk } from '@go-go-golems/compiler-toolkit';
import type { Applicable, BoundStep, Help, ModuleOf, Pass, Selection, Step } from '@go-go-golems/compiler-toolkit';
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

/** the passes mid.standard runs, by name (what tk.instruments.skip takes, and what provenance and traces show) */
export const OPT_PASSES = ['inline', 'tre', 'simplify', 'gvn', 'licm', 'idiom', 'promote', 'unswitch', 'sr'] as const;

type IR = ModuleOf<MidIR>;
/** Frontend and linker facts. Escape information is derived from the working copy after inline. */
export type MidFacts = Omit<OptOptions, 'globals'>;
export type MidPlanChoice = 'standard' | 'baseline' | MidPlan;
export type MidSettings = { maxCallee: number };

const transforms = {
  simplify: simplifyFunction, tre: treFunction, gvn: gvnFunction, licm: licmFunction, idiom: idiomFunction,
  promote: promoteFunction, unswitch: unswitchFunction, sr: srFunction,
};
export type MidFunctionPass = keyof typeof transforms | Pass<any, any, any>;
export type MidRegion = 'inline' | 'cleanup' | 'function';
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

type Operation = 'inline' | MidFunctionPass;
type Handle = Step<Operation, MidFacts, MidRegion>;
type Visit = BoundStep<Operation, MidRegion>;

const maxCallee = tk.param('maxCallee').integer().min(0).default(OPT_MAX_CALLEE)
  .doc({ summary: 'Maximum hot values in an ordinary callee after cleanup.' });

class MidPlan extends Plan<Operation, MidFacts, MidRegion, MidSettings> {
  private limit = OPT_MAX_CALLEE;
  private observers: readonly Observe[] = [];
  private constructor(name: string) { super(name); }
  static readonly baseline = new MidPlan('baseline').seal();
  static readonly standard = new MidPlan('standard').schedule().seal();

  // Every dependent pass tests the head's result, even if its previous sibling did nothing.
  private schedule() {
    this.add('module/inline', 'inline', 'inline');
    const add = (region: 'cleanup' | 'function', pass: keyof typeof transforms, name: string,
                 ...after: (keyof typeof transforms)[]) => {
      const id = `${region}/${name}`;
      this.add(id, pass, region);
      for (const op of after) this.add(`${region}/after-${name}/${op}`, op, region, id);
    };
    add('cleanup', 'simplify', 'simplify');
    add('cleanup', 'tre', 'tre', 'simplify');
    add('function', 'gvn', 'initial-gvn');
    add('function', 'licm', 'licm', 'gvn');
    add('function', 'idiom', 'idiom', 'simplify');
    add('function', 'promote', 'promote', 'simplify', 'gvn');
    add('function', 'unswitch', 'unswitch', 'simplify', 'gvn');
    add('function', 'sr', 'sr', 'gvn');
    add('function', 'simplify', 'final-simplify');
    return this;
  }

  protected check(step: Handle, pass: Operation) {
    if (step.region === 'inline') throw new Error('module/inline cannot accept function passes');
    if (typeof pass === 'string' ? !Object.hasOwn(transforms, pass) : !['run', 'each', 'rules'].includes(pass.kind ?? ''))
      throw new Error(`${step.id} expects a function pass`);
  }
  protected passHelp(pass: Operation, selection?: Selection): Help {
    return typeof pass === 'string' ? { summary: summaries[pass] } : pass.help(selection);
  }
  protected insertionIndex(order: readonly Handle[], anchor: Handle, after: boolean) {
    let i = super.insertionIndex(order, anchor, after);
    // Insert after a head's entire continuation. Siblings of a child inherit its condition.
    if (after) while (order[i]?.whenChanged === anchor.id) i++;
    return i;
  }
  derive(name: string): MidPlan {
    const result = new MidPlan(name);
    this.copyTo(result);
    result.limit = this.limit;
    result.observers = this.observers;
    return result;
  }
  protected settings(): MidSettings { return { maxCallee: this.limit }; }
  controls(selection?: Selection) { return [maxCallee.control(this.limit, selection)]; }
  configure(settings: Partial<MidSettings>): this {
    if (settings.maxCallee !== undefined) this.limit = maxCallee.read(settings.maxCallee);
    return this;
  }
  observe(f: Observe): this { this.observers = [...this.observers, f]; return this; }
  resolve(facts: MidFacts) {
    const { limit, observers } = this;
    return { order: this.bind(facts), maxCallee: limit, observers };
  }
  /** The caller owns the mutable module and performs all mandatory preparation. */
  run(ir: IR, facts: MidFacts = {}): void {
    const plan = this.resolve(facts);
    if (!plan.order.length) return;
    const emit: Observe | undefined = plan.observers.length
      ? e => { for (const f of plan.observers) f(e); }
      : undefined;
    inlineRegion(plan, facts, emit).applyTo(ir);
    functionRegion(plan, facts, emit).applyTo(ir);
  }
}

export type { MidPlan };
type Schedule = ReturnType<MidPlan['resolve']>;
function select(choice: MidPlanChoice = 'standard'): MidPlan {
  return typeof choice === 'string' ? MidPlan[choice] : choice;
}

// A skipped pass has no after event. In a nested pass the outer event arrives
// last, and its self time excludes instrumented children such as inline cleanup.
function observeStep(step: Visit, pass: Applicable, target: AnyFn | IR, emit: Observe,
                     blocked?: 'unchanged' | 'parent-disabled', fn?: string): boolean | undefined {
  const key = { slot: step.id, name: step.name, ...(fn === undefined ? {} : { fn }) };
  if (!step.enabled || blocked) {
    emit(Object.freeze({ ...key, status: !step.enabled ? 'disabled' : blocked! }));
    return undefined;
  }
  let selfMs: number | undefined;
  const changed = tk.instrument({ after(e) { selfMs = e.self; } }, () => tk.changes(pass, target, step.id));
  if (selfMs === undefined) {
    emit(Object.freeze({ ...key, status: 'instrument-skipped' }));
    return undefined;
  }
  emit(Object.freeze({ ...key, status: 'executed', changed, selfMs }));
  return changed;
}

/** Bind native toolkit passes once per region, then visit each function in its entirety. tk.changes is the
 * predicate of tk.ifChanged. Reading it here also distinguishes a false predicate from a disabled parent. */
function sequence(steps: readonly Visit[], opts: OptOptions, observe?: Observe) {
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
        : step.enabled && !skip ? tk.changes(pass, fn, step.id) : undefined;
      if (!step.whenChanged) blocked = changed ? undefined : changed === false ? 'unchanged' : 'parent-disabled';
    }
  };
}

function inlineRegion(plan: Schedule, facts: MidFacts, observe?: Observe): Applicable {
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
      else if (head.enabled) tk.changes(inline, ir, head.id);
      if (!inlined) for (const fn of ir.fns) clean(fn);
      return ir;
    },
  };
}

function functionRegion(plan: Schedule, facts: MidFacts, observe?: Observe): Applicable {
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

// The prefix is unchanged when only a late pass changes. Compare actual pass identity for custom passes,
// including bound parameters, and stable names for built-ins. A builder can be edited between runs.
function samePrefix(a: Schedule, b: Schedule): boolean {
  const before = a.order.filter(s => s.region !== 'function');
  const after = b.order.filter(s => s.region !== 'function');
  return a.maxCallee === b.maxCallee && before.length === after.length && before.every((s, i) =>
    s.id === after[i].id && s.pass === after[i].pass && s.enabled === after[i].enabled && s.whenChanged === after[i].whenChanged);
}

/** One owner per stable input and frontend context. Replace the owner on a source, metadata, heap or facts change.
 * A new run returns a private module. Keep declaration edits such as dead-function removal outside this IR owner.
 * Hooks for a replayed prefix are not rerun. Its immutable observations are available on result.steps. */
function replay(input: IR, facts: MidFacts = {}, copy?: (ir: IR) => IR) {
  const wp = facts.wholeProgram;
  const context: MidFacts = { ...facts, wholeProgram: wp && {
    addressedInData: new Set(wp.addressedInData), tableFunctions: wp.tableFunctions?.slice(),
  } };
  let evidence: MidObservation[] = [];
  let previous: Schedule | undefined;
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
    run(strategy: MidPlanChoice = 'standard') {
      const plan = select(strategy).resolve(context);
      const pipeline = tk.pipeline('mid', input.ir);
      if (revision !== input.revision) {
        revision = input.revision;
        owner.clear();
      }
      if (!plan.order.length) return owner.run(pipeline);
      if (!previous || !prefix || !samePrefix(previous, plan)) prefix = inlineRegion(plan, context, record);
      previous = plan;
      const run = pipeline.step('inline+cleanup', prefix).step('function', functionRegion(plan, context, record));
      return owner.run(run, { keep: 1 });
    },
  };
}

export const optimization = { standard: MidPlan.standard, baseline: MidPlan.baseline, plan: select, replay };
