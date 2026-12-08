// pass.ts — passes and how they compose. A pass is a name and a lambda: run on every value (each), on every function
// (run), or a set of rewrite rules (rules). Anything with applyTo(target) composes: seq, fixpoint, when, choose, and
// lowerings. A target is a module, a function or an expression graph.

import { TkError, strict, checks, didYouMean, describe } from './diag.ts';
import { Module, Fn } from './ir.ts';
import { withBy } from './context.ts';
import { step, changedBy } from './instrument.ts';
import { RuleSet, rewriteGreedy } from './rules.ts';
import type { AnalysisLike, AnyValue, Applicable, Results } from './types.ts';

const fnsOf = (target: Module<any> | Fn<any>): Fn<any>[] => (target instanceof Module ? target.fns : [target]);
const revisionOf = (target: Module<any> | Fn<any>): number => target.revision;

/** an analysis: a named function of a function, cached per revision (on: 'cfg' caches per control-flow revision) */
export class Analysis<R = unknown, F = Fn<any>> {
  declare analysisName: string;
  declare compute: (fn: F) => R;
  declare on: 'all' | 'cfg';
  constructor(name: string, compute: (fn: F) => R, opts: { on?: 'all' | 'cfg' } = {}) {
    if (typeof compute !== 'function')
      throw new TypeError(`tk.analysis('${name}', f): f computes the result from a function, got ${describe(compute)}`);
    this.analysisName = name;
    this.compute = compute;
    this.on = opts.on ?? 'all';
    return strict(this, t => `analysis ${t.analysisName}`);
  }
}

/** the analyses a pass asked for, computed on first read; with checks on, reading one it did not ask for is an error */
function analysesFor(pass: Pass<any, any>, fn: Fn<any>): any {
  const needs = pass._needs;
  if (!checks()) {
    const o = {};
    for (const k of Object.keys(needs)) Object.defineProperty(o, k, { get: () => fn.get(needs[k]), enumerable: true });
    return o;
  }
  return new Proxy(
    {},
    {
      get(_, k) {
        if (typeof k === 'symbol') return undefined;
        if (!(k in needs))
          throw new TkError(
            `pass ${pass.name} did not ask for '${k}'${didYouMean(k, Object.keys(needs))}: add it to .needs({ … })` +
              ` (it needs: ${Object.keys(needs).join(', ') || 'nothing'})`,
          );
        return fn.get(needs[k]);
      },
    },
  );
}

/**
 * A pass. V is the type of the values .each(…) sees (any value of any IR by default; tk.pass<ValueOf<typeof Mini>>(…)
 * narrows it), and N the analyses it asked for with .needs(…), which its lambdas receive typed.
 */
export class Pass<V = AnyValue, N extends Record<string, AnalysisLike> = {}> implements Applicable {
  declare name: string;
  declare text: string;
  declare kind: 'each' | 'run' | 'module' | 'rules' | null;
  declare body: ((...a: any[]) => unknown) | null;
  declare sets: RuleSet<any>[];
  declare _needs: Record<string, AnalysisLike>;
  constructor(name: string) {
    this.name = name;
    this.text = '';
    this.kind = null;
    this.body = null;
    this.sets = [];
    this._needs = {};
    return strict(this, t => `pass ${t.name}`);
  }
  about(text: string): this {
    this.text = text;
    return this;
  }
  /** analyses the lambda receives as its last argument: { name: analysis } */
  needs<M extends Record<string, AnalysisLike>>(map: M): Pass<V, N & M> {
    Object.assign(this._needs, map);
    return this as any;
  }
  /** run f(value, analyses) on every value, in order */
  each(f: (v: V, a: Results<N>) => unknown): this {
    return this._set('each', f);
  }
  /** run f(fn, analyses) once per function */
  run(f: (fn: Fn<any>, a: Results<N>) => unknown): this {
    return this._set('run', f);
  }
  /** run f(module) once: for passes over the functions together (inlining, removing functions) */
  module(f: (m: Module<any>) => unknown): this {
    return this._set('module', f);
  }
  /** apply rule sets greedily to a fixpoint */
  rules(...sets: RuleSet<any>[]): this {
    for (const s of sets)
      if (!(s instanceof RuleSet))
        throw new TypeError(`pass ${this.name}: .rules(…) takes rule sets (tk.rules), got ${describe(s)}`);
    this.kind = 'rules';
    this.sets = sets;
    return this;
  }
  _set(kind: 'each' | 'run' | 'module', f: unknown): this {
    if (typeof f !== 'function') throw new TypeError(`pass ${this.name}: .${kind}(…) takes a function, got ${describe(f)}`);
    if (this.kind) throw new TypeError(`pass ${this.name} already has a .${this.kind}(…) body`);
    this.kind = kind;
    this.body = f as (...a: any[]) => unknown;
    return this;
  }
  applyTo<T extends Module<any> | Fn<any>>(target: T): T {
    this._apply(target);
    return target;
  }
  /**
   * apply; whether it changed anything (what tk.ifChanged reads): the body's own answer when it returns a boolean or a
   * number (a count of changes), otherwise whether the target's revision moved; false when an instrument skipped it
   */
  _apply(target: Module<any> | Fn<any>): boolean {
    if (!this.kind)
      throw new TkError(`pass ${this.name} has no body: give it .each(…), .run(…), .module(…) or .rules(…)`);
    if (this.kind === 'module') {
      if (!(target instanceof Module)) throw new TypeError(`pass ${this.name} works on a module, not on ${describe(target)}`);
      const rev0 = target.revision;
      return step(this.name, 'module', target, () => changedBy(this.body!(target), target, rev0), same) === true;
    }
    let any = false;
    const kind = this.kind === 'rules' ? 'rules' : 'pass';
    for (const fn of fnsOf(target)) {
      const rev0 = fn.revision;
      const r = step(this.name, kind, fn, () => this._run(fn, rev0), same);
      if (r === true) any = true;
    }
    return any;
  }
  _run(fn: Fn<any>, rev0: number): boolean {
    if (this.kind === 'rules') return rewriteGreedy(fn, this.sets, this.name) !== 0;
    const a = analysesFor(this, fn);
    if (this.kind === 'run') return changedBy(this.body!(fn, a), fn, rev0);
    for (const v of fn.values()) if (!v.erased) this.body!(v, a);
    return fn.revision !== rev0;
  }
}

const same = (b: boolean): boolean => b;

/** what seq, fixpoint, when and choose make: a name and applyTo */
export class Combinator implements Applicable {
  declare name: string;
  declare applyTo: <T extends Module<any> | Fn<any>>(target: T) => T;
  constructor(name: string, applyTo: (target: any) => any) {
    this.name = name;
    this.applyTo = applyTo;
  }
}

const check = (p: Applicable, where: string): Applicable => {
  if (!p || typeof p.applyTo !== 'function') throw new TypeError(`${where} takes passes, got ${describe(p)}`);
  return p;
};

/** passes in order */
export const seq = (...passes: Applicable[]): Combinator => {
  passes.forEach(p => check(p, 'tk.seq(…)'));
  return new Combinator(`seq(${passes.map(p => p.name).join(', ')})`, target => {
    for (const p of passes) p.applyTo(target);
    return target;
  });
};

/** repeat until the target stops changing */
export const fixpoint = (pass: Applicable, { max = 100 }: { max?: number } = {}): Combinator => {
  check(pass, 'tk.fixpoint(…)');
  return new Combinator(`fixpoint(${pass.name})`, target => {
    for (let n = 0; ; n++) {
      if (n === max)
        throw new TkError(
          `fixpoint(${pass.name}) still changes ${target instanceof Fn ? target.name : 'the module'} after ${max} rounds`,
        );
      const before = revisionOf(target);
      pass.applyTo(target);
      if (revisionOf(target) === before) return target;
    }
  });
};

/** apply a pass to the functions a predicate accepts */
export const when = (pred: (fn: Fn<any>) => unknown, pass: Applicable): Combinator => {
  check(pass, 'tk.when(…)');
  return new Combinator(`when(${pass.name})`, target => {
    for (const fn of fnsOf(target)) if (pred(fn)) pass.applyTo(fn);
    return target;
  });
};

/**
 * apply `then` when `pass` changed the target: a pass's own answer (its body's boolean or count, else the target's
 * revision), any other pass's by the revision. An optimizer's "rerun gvn if licm hoisted something".
 */
export const ifChanged = (pass: Applicable, then: Applicable): Combinator => {
  check(pass, 'tk.ifChanged(…)');
  check(then, 'tk.ifChanged(…)');
  return new Combinator(`ifChanged(${pass.name}, ${then.name})`, target => {
    if (changes(pass, target)) then.applyTo(target);
    return target;
  });
};

/** apply a pass; whether it changed the target */
export function changes(pass: Applicable, target: Module<any> | Fn<any>): boolean {
  if (pass instanceof Pass) return pass._apply(target);
  const rev0 = revisionOf(target);
  pass.applyTo(target);
  return revisionOf(target) !== rev0;
}

/**
 * run each alternative on a clone of the module and keep the one with the lowest cost; with { per: 'fn' }, keep the
 * cheapest alternative of each function by cost(fn), as the functions of a module are independent
 */
export function choose(alternatives: Applicable[], cost: (m: Module<any>) => number, opts?: { per?: 'module' }): Combinator;
export function choose(alternatives: Applicable[], cost: (f: Fn<any>) => number, opts: { per: 'fn' }): Combinator;
export function choose(
  alternatives: Applicable[],
  cost: ((m: Module<any>) => number) | ((f: Fn<any>) => number),
  { per = 'module' }: { per?: 'module' | 'fn' } = {},
): Combinator {
  alternatives.forEach(p => check(p, 'tk.choose(…)'));
  if (per !== 'module' && per !== 'fn') throw new TypeError(`tk.choose(…): per is 'module' or 'fn', got ${describe(per)}`);
  return new Combinator(per === 'fn' ? 'choose(per fn)' : 'choose', target => {
    if (!(target instanceof Module)) throw new TypeError('tk.choose(…) works on a module: it clones it once per alternative');
    if (per === 'fn') {
      target._writable();
      const clones = alternatives.map(p => ({ name: p.name, m: p.applyTo(target.clone()) as Module<any> }));
      for (const { name: fn } of target.fns) {
        const costs = clones.map(c => ({ name: c.name, cost: (cost as (f: Fn<any>) => number)(c.m.fn(fn)) }));
        const best = costs.reduce((a, b, k) => (b.cost < costs[a].cost ? k : a), 0);
        withBy('choose', () => target.adopt(clones[best].m, [fn]));
        target.choices.push({ fn, picked: costs[best].name, costs });
      }
      return target;
    }
    const tried = alternatives.map((p, i) => {
      const m = target.clone();
      p.applyTo(m);
      return { i, name: p.name, m, cost: (cost as (m: Module<any>) => number)(m) };
    });
    const best = tried.reduce((a, b) => (b.cost < a.cost ? b : a));
    withBy('choose', () => target.adopt(best.m));
    target.choices.push({ picked: best.name, costs: tried.map(t => ({ name: t.name, cost: t.cost })) });
    return target;
  });
}
