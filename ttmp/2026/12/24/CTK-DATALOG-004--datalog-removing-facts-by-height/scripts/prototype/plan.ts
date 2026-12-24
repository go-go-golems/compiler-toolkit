import { Documented } from '@go-go-golems/compiler-toolkit';
import type { Component } from './components.ts';
import type { Bound, BoundAtom, Rule } from './resolve.ts';

export type View = 'current' | 'delta' | 'old';
export interface Candidate {
  readonly atom: BoundAtom;
  readonly view: View;
  readonly key: readonly number[];
}

export class Strategy extends Documented {
  declare readonly name: string;
  declare readonly score: (candidate: Candidate) => number;
  constructor(name: string, score: (candidate: Candidate) => number) {
    super();
    this.name = name;
    this.score = score;
  }
}

export const strategies = {
  source: new Strategy('source', () => 0).doc({ summary: 'Visit each occurrence in source order.' }),
  indexed: new Strategy('indexed', c => c.key.length).doc({
    summary: 'Prefer the most bound columns. Source position breaks ties.',
  }),
  delta: new Strategy('delta', ({ atom, view, key }) => view === 'delta' ? Infinity
    : key.length + (key.length && atom.predicate.input ? .5 : 0)).doc({
    summary: 'Begin with the new rows. Then prefer the most bound columns, and an input relation on a tie.',
    detail: 'An update reads little more than the matches of its new rows. A first evaluation can visit more rows than with `indexed`.',
  }),
};

export interface JoinStep extends Candidate {
  // Writes are first bindings in physical order. Other columns must agree.
  readonly writes: readonly boolean[];
  /** Negated goals whose variables are all known behind this step. */
  readonly absent: readonly BoundAtom[];
}
export interface Plan {
  readonly rule: Rule;
  readonly phase: 'seed' | 'insert' | 'round' | 'check';
  readonly pivot?: BoundAtom;
  /** Negated goals without variables, to test before the first step. */
  readonly absent: readonly BoundAtom[];
  readonly steps: readonly JoinStep[];
  /** The goals whose best value goes into the head's while it can still change, the pivot first. */
  readonly passes: readonly BoundAtom[];
}
export interface Schedule {
  readonly component: Component;
  readonly variants: readonly Plan[];
  /** For each negated goal, a variant that begins with rows of the negated relation. */
  readonly negated: readonly Plan[];
  /** For each rule: which matches give this row? The head's variables are known from the start, except a best value. */
  readonly checks: readonly Plan[];
}

function variants(rule: Rule, component: Component, strategy: Strategy) {
  const internal = (a: BoundAtom) => component.predicates.includes(a.predicate);
  const plain = rule.body.filter(a => !a.negated);
  function compile(pivot?: BoundAtom, check = false): Plan {
    const phase = check ? 'check' : !pivot ? 'seed' : internal(pivot) ? 'round' : 'insert';
    // Partition witnesses in logical order, before choosing a physical order.
    function view(atom: BoundAtom): View {
      if (!pivot || internal(atom) !== internal(pivot)) return 'current';
      if (atom === pivot) return 'delta';
      return atom.occurrence < pivot.occurrence ? 'old' : 'current';
    }
    const remaining = pivot?.negated ? [...plain, pivot] : plain.slice();
    const bound = new Set<number>(check ? rule.head.args.filter(x => typeof x === 'number' && x !== rule.sum?.slot) as number[] : []);
    const waiting = new Set(rule.body.filter(a => a.negated && a !== pivot));
    const ready = () => {
      const now = [...waiting].filter(a => a.args.every(x => typeof x !== 'number' || bound.has(x)));
      for (const a of now) waiting.delete(a);
      return Object.freeze(now);
    };
    const absent = ready();
    const steps: JoinStep[] = [];
    while (remaining.length) {
      const candidates = remaining.map(atom => {
        const key = atom.args.flatMap((arg, i) =>
          typeof arg !== 'number' || bound.has(arg) ? [i] : []);
        const candidate = Object.freeze({ atom, view: view(atom), key: Object.freeze(key) });
        return { candidate, score: strategy.score(candidate) };
      });
      const { candidate } = candidates.reduce((a, b) => a.score >= b.score ? a : b);
      remaining.splice(remaining.indexOf(candidate.atom), 1);
      const writes = candidate.atom.args.map(arg => {
        if (typeof arg !== 'number' || bound.has(arg)) return false;
        bound.add(arg);
        return true;
      });
      steps.push(Object.freeze({ ...candidate, writes: Object.freeze(writes), absent: ready() }));
    }
    const passes = phase !== 'round' ? [] : plain.filter(a => internal(a) && a.predicate.best && rule.sum?.of.includes(a.args.at(-1)!));
    return Object.freeze({ rule, phase, pivot, absent, steps: Object.freeze(steps), passes: Object.freeze(pivot && passes.includes(pivot) ? [pivot] : passes) });
  }
  // Seed rules run once for initial builds and recomputations. Each body
  // occurrence supplies a distinct insertion or recursive delta variant, except the negated ones: their new rows take
  // matches away, and then the group is computed again.
  const plans = plain.map(a => compile(a));
  if (!rule.body.some(internal)) plans.unshift(compile());
  return { plans, negated: rule.body.filter(a => a.negated).map(a => compile(a)), check: compile(undefined, true) };
}

export function plan(components: readonly Component[], strategy: Strategy): readonly Schedule[] {
  return Object.freeze(components.filter(c => c.rules.length).map(component => {
    const made = component.rules.map(r => variants(r, component, strategy));
    return Object.freeze({ component, variants: Object.freeze(made.flatMap(m => m.plans)), negated: Object.freeze(made.flatMap(m => m.negated)), checks: Object.freeze(made.map(m => m.check)) });
  }));
}

export interface Program {
  readonly bound: Bound;
  readonly plans: readonly Schedule[];
  readonly consumers: readonly (readonly number[])[];
}

export function assemble(bound: Bound, plans: readonly Schedule[]): Program {
  const consumers = bound.predicates.map((): number[] => []);
  plans.forEach(({ component }, i) => {
    for (const input of component.dependencies) consumers[input.id].push(i);
  });
  return Object.freeze({ bound, plans, consumers: Object.freeze(consumers.map(row => Object.freeze(row))) });
}
