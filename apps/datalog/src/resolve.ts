import { Documented } from '@go-go-golems/compiler-toolkit';
import type { Aggregate, Clause, Row, Value } from './parser.ts';

export interface Declaration { readonly name: string; readonly arity: number }
export class Schema extends Documented {
  readonly #inputs: Declaration[] = [];
  input(name: string, arity: number): this {
    if (!/^[a-z][A-Za-z_0-9]*$/.test(name) || !Number.isSafeInteger(arity) || arity < 1)
      throw Error('invalid input declaration ' + name);
    this.#inputs.push(Object.freeze({ name, arity }));
    return this;
  }
  use(fragment: (schema: this) => void): this { fragment(this); return this; }
  describe(): readonly Declaration[] { return Object.freeze(this.#inputs.slice()); }
}

export interface Predicate extends Declaration {
  readonly id: number;
  readonly input: boolean;
  /** One row for each combination of the other columns: the last one has the best value, or the sum. */
  readonly aggregate?: Aggregate;
}
// Only variables use JS numbers. Program integers are bigint.
export type Operand = number | Value;
export interface BoundAtom {
  readonly predicate: Predicate;
  /** its place in the body, from 0 */
  readonly occurrence: number;
  /** Holds if the row is absent. Such a goal gives no variable a value. */
  readonly negated: boolean;
  readonly args: readonly Operand[];
  readonly start: number;
  readonly end: number;
}
export interface Rule {
  readonly id: number;
  readonly head: BoundAtom;
  readonly body: readonly BoundAtom[];
  readonly variables: readonly string[];
  /** What a match gives for the last column of the head: these are added up behind the last goal, and the slot gets the result. */
  readonly sum?: { readonly slot: number; readonly of: readonly Operand[] };
}
export interface Fact { readonly predicate: Predicate; readonly row: Row }
export interface Bound {
  readonly predicates: readonly Predicate[];
  readonly rules: readonly Rule[];
  readonly facts: readonly Fact[];
}

/** Only integers can be added up. The message is the same wherever another value turns up. */
export const noInteger = ({ name, aggregate }: { name: string; aggregate?: Aggregate }, value: Value) =>
  Error(`${name}: ${aggregate} needs integers, and ${typeof value === 'object' ? JSON.stringify(value.text) : value} is none`);

export function resolve(clauses: Clause[], inputs: readonly Declaration[]): Bound {
  const derived = new Set(clauses.filter(c => c.body.length).map(c => c.head.name));
  const predicates: Predicate[] = [], facts: Fact[] = [], rules: Rule[] = [];
  const byName = new Map<string, Predicate>(), aggregates = new Map<string, Aggregate | undefined>(), written = new Map<string, string>();
  for (const { head, body } of clauses) if (body.length) {
    const { kind } = head.last ?? {}, aggregate = kind === 'count' ? 'sum' : kind, text = kind ? kind + '(…)' : 'a plain column';
    if (aggregates.has(head.name) && aggregates.get(head.name) !== aggregate) throw Error(`the rules of ${head.name} disagree about its last column: ${written.get(head.name)} and ${text}`);
    aggregates.set(head.name, aggregate);
    written.set(head.name, text);
  }
  function intern(name: string, arity: number, input = false): Predicate {
    if (input && derived.has(name)) throw Error('derived predicate cannot be an input: ' + name);
    const existing = byName.get(name);
    if (existing) {
      if (existing.arity !== arity) throw Error('inconsistent arity for ' + name);
      return existing;
    }
    const aggregate = aggregates.get(name), predicate = Object.freeze({ id: predicates.length, name, arity, input: !derived.has(name), ...aggregate && { aggregate } });
    predicates.push(predicate);
    byName.set(name, predicate);
    return predicate;
  }
  for (const { name, arity } of inputs) intern(name, arity, true);
  for (const { head, body } of clauses) {
    if (!body.length) {
      const row = head.terms.map(t => {
        if (typeof t === 'object' && 'variable' in t) throw Error('expected ground fact for ' + head.name);
        return t;
      });
      facts.push(Object.freeze({ predicate: intern(head.name, row.length, true), row: Object.freeze(row) }));
      continue;
    }
    const variables = new Map<string, number>();
    let sum: Rule['sum'];
    function bind({ name, terms, last, negated, start, end }: Clause['head'], occurrence: number): BoundAtom {
      const predicate = intern(name, terms.length + (last ? 1 : 0));
      const operand = (t: typeof terms[number]): Operand => {
        if (typeof t !== 'object' || !('variable' in t)) return t;
        if (!variables.has(t.variable)) {
          if (occurrence < 0) throw Error('unbound head variable ' + t.variable);
          if (negated) throw Error(`${t.variable} occurs only under not, in a rule of ${head.name}: another goal must give it a value`);
          variables.set(t.variable, variables.size);
        }
        return variables.get(t.variable)!;
      };
      const args = terms.map(operand);
      if (last) {
        const given = last.sum.map(operand), of = Object.freeze(last.kind === 'count' ? [1n] : given), slot = variables.size;
        for (const x of of) if (typeof x !== 'number' && typeof x !== 'bigint') throw noInteger(predicate, x);
        variables.set(`${last.kind}(…)`, slot);
        args.push(slot);
        sum = Object.freeze({ slot, of });
      }
      return Object.freeze({ predicate, args: Object.freeze(args), occurrence, negated, start, end });
    }
    // Plain goals first: they give the variables their values, wherever the negated ones stand.
    const atoms: BoundAtom[] = [];
    for (const negated of [false, true]) body.forEach((a, i) => { if (a.negated === negated) atoms[i] = bind(a, i); });
    const target = bind(head, -1);
    rules.push(Object.freeze({ id: rules.length, head: target, body: Object.freeze(atoms),
      variables: Object.freeze([...variables.keys()]), ...sum && { sum } }));
  }
  return Object.freeze({ rules: Object.freeze(rules), predicates: Object.freeze(predicates), facts: Object.freeze(facts) });
}
