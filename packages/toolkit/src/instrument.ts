// instrument.ts — watching passes run. Every pass application, lowering and stage goes through step(): it pushes the
// actor (provenance), and when an instrument is installed (tk.instrument(inst, f), scoped like the actor), calls its
// before and after hooks around the step. An instrument observes (reads the IR, times, counts, verifies) and may skip
// a pass; it never changes the IR, so the pipeline that runs is the one you read, minus what was skipped. With none
// installed the cost is one length check per step. The built-ins (tk.instruments): trace, time, verify, skip, only,
// fuel — LLVM's -print-after-all, -time-passes, -verify-each and -opt-bisect-limit, for any compiler on the toolkit.

import { TkError, describe, print } from './diag.ts';
import { Documented } from './docs.ts';
import { withBy } from './context.ts';
import { Fn, Module } from './function.ts';
import type { Applicable } from './types.ts';

/**
 * what runs: a function pass on one function ('pass'), a rule set on one function ('rules'), a module pass
 * ('module'), a lowering (from its source module to a new one) or a stage of the compiler that is no pass
 * (tk.stage: parsing, linking, a hand-written lowering, a stage graph's node)
 */
export type StepKind = 'pass' | 'rules' | 'module' | 'lowering' | 'stage';

/** a step about to run, as an instrument's before() sees it */
export interface PassEvent {
  /** Occurrence in the owning schedule, when the caller supplied one. */
  readonly slot?: string;
  readonly name: string;
  readonly kind: StepKind;
  /** the function or module it runs on (a stage may have none) */
  readonly target: Fn<any> | Module<any> | null;
  /** how many steps enclose it (an inliner's cleanup of each caller runs inside the inliner) */
  readonly depth: number;
  /** the step it runs inside, or null */
  readonly parent: PassEvent | null;
}

/** a step that ran, as an instrument's after() sees it (the same object before() saw, completed) */
export interface PassDone extends PassEvent {
  /**
   * whether it changed anything: a pass's own answer when its body returns a boolean or a number (a count of changes),
   * otherwise whether the target's revision moved; a lowering always (it makes a module)
   */
  readonly changed: boolean;
  /** milliseconds, the steps inside it included */
  readonly ms: number;
  /** milliseconds, the steps inside it (that ran under an instrument) excluded */
  readonly self: number;
  /** what it returned: a lowering's new module, a stage's value */
  readonly result: unknown;
}

/** hooks around every step; both optional. An instrument must not change the IR. */
export interface Instrument {
  /** before a step runs; false skips it (passes, rule sets and module passes only: a lowering or a stage can't be) */
  before?(e: PassEvent): boolean | void;
  /** after it ran (not after a skipped one) */
  after?(e: PassDone): void;
}

interface Ev {
  slot?: string;
  name: string;
  kind: StepKind;
  target: Fn<any> | Module<any> | null;
  depth: number;
  parent: Ev | null;
  changed: boolean;
  ms: number;
  self: number;
  result: unknown;
  inner: number;
}

const NONE: readonly Instrument[] = [];
/** the instruments installed, outermost first (a new array per tk.instrument: steps keep the one they started with) */
let active: readonly Instrument[] = NONE;
/** the step running under instruments, for depth, parent and self time */
let current: Ev | null = null;
let occurrence: string | undefined;

/** A synchronous scope for an application, including all functions of a module.
 * A nested explicit slot takes precedence. A nested pipeline retains its owner's slot. */
export function withSlot<T>(slot: string, run: () => T, implicit = false): T {
  if (!active.length || (implicit && occurrence !== undefined)) return run();
  const saved = occurrence;
  occurrence = slot;
  try { return run(); }
  finally { occurrence = saved; }
}

const clock = (globalThis as unknown as { performance?: { now(): number } }).performance;
const now: () => number = clock && typeof clock.now === 'function' ? () => clock.now() : () => Date.now();

/** passes, rule sets and module passes may be skipped; what a lowering or a stage makes, later steps need */
export const skippable = (kind: StepKind): boolean => kind === 'pass' || kind === 'rules' || kind === 'module';

/** what step() returns for a step an instrument skipped */
export const SKIPPED: unique symbol = Symbol('skipped');

/**
 * Run `run` as the step `name` (its actor); `changed` reads its result. Without instruments, just withBy. The hooks run
 * with no instrument installed, so a verifier pass inside after() is not itself an event.
 */
export function step<R>(
  name: string,
  kind: StepKind,
  target: Fn<any> | Module<any> | null,
  run: () => R,
  changed: (r: R) => boolean,
  actor = true,
): R | typeof SKIPPED {
  if (!active.length) return actor ? withBy(name, run) : run();
  const insts = active;
  const parent = current;
  const e: Ev = { name, kind, target, slot: occurrence, depth: parent ? parent.depth + 1 : 0, parent, changed: false, ms: 0, self: 0, result: undefined, inner: 0 };
  let go = true;
  active = NONE;
  try {
    for (const i of insts)
      if (i.before && i.before(e) === false) {
        go = false;
        break;
      }
  } finally {
    active = insts;
  }
  if (!go) {
    if (!skippable(kind)) throw new TkError(`an instrument skipped ${kind} ${name}: only passes, rule sets and module passes can be skipped`);
    return SKIPPED;
  }
  const t0 = now();
  current = e;
  let r: R;
  try {
    r = actor ? withBy(name, run) : run();
  } finally {
    current = parent;
  }
  e.ms = now() - t0;
  e.self = e.ms - e.inner;
  if (parent) parent.inner += e.ms;
  e.changed = changed(r);
  e.result = r;
  active = NONE;
  try {
    for (const i of insts) if (i.after) i.after(e);
  } finally {
    active = insts;
  }
  return r;
}

/** whether a pass body's result, or else the target's revision, says it changed something */
export const changedBy = (r: unknown, target: { revision: number }, rev0: number): boolean =>
  typeof r === 'boolean' ? r : typeof r === 'number' ? r !== 0 : target.revision !== rev0;

const isInstrument = (i: unknown): i is Instrument =>
  !!i &&
  typeof i === 'object' &&
  ((i as Instrument).before === undefined || typeof (i as Instrument).before === 'function') &&
  ((i as Instrument).after === undefined || typeof (i as Instrument).after === 'function');

/** run f with these instruments installed (inside the ones already installed); nests, like the actor */
export function instrument<T>(insts: Instrument | readonly Instrument[], f: () => T): T {
  const list = Array.isArray(insts) ? (insts as readonly Instrument[]) : [insts as Instrument];
  for (const i of list)
    if (!isInstrument(i))
      throw new TypeError(`tk.instrument(…) takes instruments ({ before?(e), after?(e) }) or an array of them, got ${describe(i)}`);
  if (typeof f !== 'function') throw new TypeError(`tk.instrument(inst, f): f is the code to run, got ${describe(f)}`);
  if (!list.length) return f();
  const saved = active;
  active = [...saved, ...list];
  try {
    return f();
  } finally {
    active = saved;
  }
}

/**
 * a stage of a compiler that is no toolkit pass (parsing, linking, a lowering written by hand, a backend's emitter):
 * run f with `name` as its actor and as a step instruments see. `target`: the function or module it works on, if any.
 */
export function stage<T>(name: string, f: () => T, target: Fn<any> | Module<any> | null = null): T {
  if (typeof f !== 'function') throw new TypeError(`tk.stage('${name}', f): f is the stage's work, got ${describe(f)}`);
  return stageStep(name, f, target, true);
}

/** a stage; `actor`: whether it is the actor of what it changes (a stage graph's node is not: its passes are) */
export function stageStep<T>(name: string, f: () => T, target: Fn<any> | Module<any> | null, actor: boolean): T {
  if (!active.length) return actor ? withBy(name, f) : f();
  const rev0 = target ? target.revision : 0;
  return step(name, 'stage', target, f, r => (target ? changedBy(r, target, rev0) : true), actor) as T;
}

// ------------------------------------------------------------------ the built-in instruments

/** what a step leaves to look at: a lowering's new module, a stage's module when it had no target, else its target */
const made = (e: PassDone): Fn<any> | Module<any> | null =>
  e.result instanceof Module && (e.kind === 'lowering' || !e.target) ? e.result : e.target;

/** one step of a traced function: the pass that ran on it, and its IR when that changed it */
export interface TraceStep<P = string> {
  slot?: string;
  /** the order of the steps, across functions */
  seq: number;
  /** the pass (or stage, lowering) */
  pass: string;
  kind: StepKind;
  fn: string;
  /** whether the function's IR differs from its last step's (a function's first step: true) */
  changed: boolean;
  /** the function is no longer in its module (a module pass removed it) */
  removed?: boolean;
  /** print(fn), when changed */
  ir?: P;
}

export interface TraceOptions<P> {
  /** the functions to trace: names, or a predicate (default: all) */
  fns?: readonly string[] | ((fn: Fn<any>) => boolean);
  /** how a function is kept (default: its text) */
  print?: (fn: Fn<any>) => P;
  /** whether two prints are the same IR (default: ===) */
  same?: (a: P, b: P) => boolean;
}

export interface TraceInstrument<P = string> extends Instrument {
  /** every step of every traced function, in order */
  steps: TraceStep<P>[];
  /** the steps of one function */
  of(fn: string): TraceStep<P>[];
}

/**
 * The IR of the traced functions after every step that ran on them (-print-after-all): a function pass on the function,
 * a module pass, lowering or stage on its module (a lowering: the new module's functions). A change an enclosing step
 * made before a step inside it (an inliner, before it cleans each caller up) is the enclosing step's; a function's IR
 * before the first step on it is the step 'input', and a change made outside any step between two steps is 'user''s.
 */
export function trace<P = string>(opts: TraceOptions<P> = {}): TraceInstrument<P> {
  const pick = opts.fns;
  const traced: (fn: Fn<any>) => boolean =
    pick === undefined ? () => true : typeof pick === 'function' ? pick : (s => (fn: Fn<any>) => s.has(fn.name))(new Set(pick));
  const show = opts.print ?? ((fn: Fn<any>) => String(fn) as unknown as P);
  const same = opts.same ?? ((a: P, b: P) => a === b);
  const last = new Map<Fn<any>, P>();
  /** the traced functions seen in each module, to tell when a module pass removed one */
  const members = new Map<Module<any>, Set<Fn<any>>>();
  const steps: TraceStep<P>[] = [];
  let seq = 0;
  const snap = (fn: Fn<any>, pass: string, kind: StepKind, quiet: boolean, slot?: string) => {
    if (!traced(fn)) return;
    if (fn.module) {
      let s = members.get(fn.module);
      if (!s) members.set(fn.module, (s = new Set()));
      s.add(fn);
    }
    // printed and compared at every step: not every printable change advances the revision (a value renamed with
    // `named`), and a custom `print` may show what the revision does not track (PR #25 review)
    const prev = last.get(fn);
    const ir = show(fn);
    const changed = prev === undefined || !same(prev, ir);
    last.set(fn, ir);
    if (changed || !quiet) steps.push({ seq: seq++, pass, kind, fn: fn.name, ...(slot === undefined ? {} : { slot }), changed, ...(changed ? { ir } : {}) });
  };
  const module = (m: Module<any>, pass: string, kind: StepKind, quiet: boolean, slot?: string) => {
    const fns = m.fns;
    for (const f of fns) snap(f, pass, kind, quiet, slot);
    const seen = members.get(m);
    if (!seen || quiet) return;
    const present = new Set(fns);
    for (const f of seen)
      if (!present.has(f)) {
        steps.push({ seq: seq++, pass, kind, fn: f.name, ...(slot === undefined ? {} : { slot }), changed: true, removed: true });
        seen.delete(f);
        last.delete(f);
      }
  };
  const at = (t: Fn<any> | Module<any> | null, event: PassEvent, quiet: boolean) => {
    if (t instanceof Fn) snap(t, event.name, event.kind, quiet, event.slot);
    else if (t instanceof Module) module(t, event.name, event.kind, quiet, event.slot);
  };
  return {
    steps,
    of: name => steps.filter(s => s.fn === name),
    before(e) {
      // what the enclosing step did to the target so far is the enclosing step's; outside any step, a function seen
      // for the first time is the input, and a change since its last step is the user's (quiet: only a change is a step)
      if (e.parent) at(e.target, e.parent, true);
      else if (e.target instanceof Fn) snap(e.target, last.has(e.target) ? 'user' : 'input', 'stage', true);
      else if (e.target instanceof Module) for (const f of e.target.fns) snap(f, last.has(f) ? 'user' : 'input', 'stage', true);
    },
    after(e) {
      at(made(e), e, false);
    },
  };
}

/** a pass's totals in time() */
export interface PassTime {
  name: string;
  runs: number;
  /** the applications that changed something */
  changed: number;
  /** milliseconds, nested steps included */
  ms: number;
  /** milliseconds, nested steps excluded: these add up to the whole */
  self: number;
}

/** Group completed steps by pass name or by a key chosen by the experiment. */
export class TimeInstrument extends Documented implements Instrument {
  readonly passes = new Map<string, PassTime>();
  private key: (event: PassDone) => string = e => e.name;
  groupBy(key: (event: PassDone) => string): this {
    this.key = key;
    return this;
  }
  after(e: PassDone) {
    const name = this.key(e);
    let p = this.passes.get(name);
    if (!p) this.passes.set(name, (p = { name, runs: 0, changed: 0, ms: 0, self: 0 }));
    p.runs++;
    if (e.changed) p.changed++;
    p.ms += e.ms;
    p.self += e.self;
  }
  report() {
    const rows = [...this.passes.values()].sort((a, b) => b.self - a.self);
    const total = rows.reduce((s, r) => s + r.self, 0);
    const w = Math.max(4, ...rows.map(r => r.name.length));
    const num = (x: number, d: number) => x.toFixed(d).padStart(10);
    const lines = [`${'pass'.padEnd(w)}    self ms   total ms        %       runs    changed`];
    for (const r of rows)
      lines.push(
        `${r.name.padEnd(w)} ${num(r.self, 2)} ${num(r.ms, 2)} ${num(total ? (100 * r.self) / total : 0, 1)} ${String(r.runs).padStart(10)} ${String(r.changed).padStart(10)}`,
      );
    lines.push(`${'total'.padEnd(w)} ${num(total, 2)}`);
    return lines.join('\n');
  }
  print(): this {
    print(this.report());
    return this;
  }
}

export function time(): TimeInstrument {
  return new TimeInstrument();
}

/**
 * run a verifier after every step that changed something (-verify-each): a pass (tk.std.verifySSA) or a function of
 * the target; on its error, a TkError that names the step that broke the IR
 */
export function verify(check: Applicable | ((target: Fn<any> | Module<any>) => unknown)): Instrument {
  const run =
    typeof check === 'function'
      ? check
      : check && typeof check.applyTo === 'function'
        ? (t: Fn<any> | Module<any>) => check.applyTo(t)
        : null;
  if (!run) throw new TypeError(`tk.instruments.verify(check): check is a pass or a function of the target, got ${describe(check)}`);
  return {
    after(e) {
      if (!e.changed) return;
      const t = made(e);
      if (!t) return;
      try {
        run(t);
      } catch (err) {
        const where = t instanceof Fn ? `function ${t.name}` : 'the module';
        throw new TkError(`after ${e.kind === 'stage' ? 'stage' : e.kind === 'lowering' ? 'lowering' : 'pass'} ${e.name} on ${where}: ${(err as Error)?.message ?? String(err)}`);
      }
    },
  };
}

/** leave out the passes (and rule sets, module passes) of these names */
export function skip(names: readonly string[]): Instrument {
  if (!Array.isArray(names)) throw new TypeError(`tk.instruments.skip(names): names is an array of pass names, got ${describe(names)}`);
  const set = new Set(names);
  return { before: e => !(skippable(e.kind) && set.has(e.name)) };
}

/**
 * function passes (and rule sets) only on some functions: those at index lo..hi-1 of their module ([lo, hi]), or those
 * a predicate accepts. Module passes, lowerings and stages run as usual. Bisects a miscompile to one function.
 */
export function only(fns: readonly [number, number] | ((fn: Fn<any>) => boolean)): Instrument {
  let ok: (fn: Fn<any>) => boolean;
  if (typeof fns === 'function') ok = fns;
  else if (Array.isArray(fns) && fns.length === 2 && fns.every(n => typeof n === 'number')) {
    const [lo, hi] = fns;
    // each function's index in its module, computed once per module (again when a function is new to it)
    const index = new Map<Module<any>, Map<Fn<any>, number>>();
    ok = fn => {
      if (!fn.module) return true;
      let m = index.get(fn.module);
      if (!m || !m.has(fn)) index.set(fn.module, (m = new Map(fn.module.fns.map((f, i) => [f, i]))));
      const i = m.get(fn)!;
      return i >= lo && i < hi;
    };
  } else throw new TypeError(`tk.instruments.only(fns): fns is [lo, hi] or a predicate of a function, got ${describe(fns)}`);
  return { before: e => !((e.kind === 'pass' || e.kind === 'rules') && e.target instanceof Fn && !ok(e.target)) };
}

export interface FuelInstrument extends Instrument {
  /** the changing steps that ran */
  used: number;
  /** the last step that used fuel: the one to look at when n is the smallest that miscompiles */
  last: { name: string; fn: string | null } | null;
}

/**
 * allow the first n pass applications, then skip every pass (LLVM's -opt-bisect-limit): bisecting n finds the one
 * application that breaks a program. Each application is counted when it starts, whether it changes anything or not,
 * so an enclosing pass (an inliner that cleans up as it goes) is counted before the passes it runs: some n allows it
 * and none of them, and `last` names the step itself, never the pass around it (PR #25 review)
 */
export function fuel(n: number): FuelInstrument {
  if (typeof n !== 'number' || !(n >= 0)) throw new TypeError(`tk.instruments.fuel(n): n is a count, got ${describe(n)}`);
  const f: FuelInstrument = {
    used: 0,
    last: null,
    before(e) {
      if (!skippable(e.kind)) return true;
      if (f.used >= n) return false;
      f.used++;
      f.last = { name: e.name, fn: e.target instanceof Fn ? e.target.name : null };
      return true;
    },
  };
  return f;
}
