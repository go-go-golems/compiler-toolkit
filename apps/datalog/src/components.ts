import { tk } from '@go-go-golems/compiler-toolkit';
import type { Bound, BoundAtom, Predicate, Rule } from './resolve.ts';

export interface Component {
  readonly predicates: readonly Predicate[];
  /** the relations outside of the group that its rules read or negate */
  readonly dependencies: readonly Predicate[];
  /** Those that a rule negates. A new row of them can take rows away here. */
  readonly negated: readonly Predicate[];
  /** Those that a rule reads. A lost row of them can take rows away here. */
  readonly read: readonly Predicate[];
  readonly rules: readonly Rule[];
  readonly recursive: boolean;
  /** A rule adds to a best value of its own group. So a cycle can improve it without end. */
  readonly improves: boolean;
  /**
   * Can rows be taken out one by one (repair.ts)? Not if a rule ignores a best value of its own group: the value can
   * improve, and then the row that the rule made stays older than the row it was made from.
   */
  readonly repairable: boolean;
}

/** The last column of `goal` can still improve while `rule` reads it. The rule may only pass it on into the same kind of best value. */
function steady({ head, body, sum }: Rule, { predicate: { name, aggregate }, args }: BoundAtom) {
  const refuse = (why: string): never => { throw Error(`a rule of ${head.predicate.name} ${why}, while the ${aggregate} of ${name} can still change`); };
  const value = args.at(-1)!;
  if (typeof value !== 'number') return refuse('asks for one exact value');
  if (body.flatMap(a => a.args).filter(x => x === value).length > 1) refuse('uses the value to find other rows');
  if (head.args.includes(value)) refuse('keeps the value');
  if (sum?.of.includes(value) && head.predicate.aggregate !== aggregate) refuse(`takes the ${head.predicate.aggregate} of the value`);
}

export function components(bound: Bound): readonly Component[] {
  const rules = bound.predicates.map((): Rule[] => []);
  for (const rule of bound.rules) rules[rule.head.predicate.id].push(rule);
  // Head -> body, so Tarjan finishes dependencies before their consumers.
  const graph = tk.view.graph<Predicate>({
    nodes: [...bound.predicates],
    succ: p => rules[p.id].flatMap(r => r.body.map(a => a.predicate)),
  });
  return Object.freeze(tk.std.scc(graph).map(predicates => {
    const members = new Set(predicates);
    const local = predicates.flatMap(p => rules[p.id]);
    const external = new Set<Predicate>(), read = new Set<Predicate>(), negated = new Set<Predicate>();
    let recursive = false, improves = false, repairable = true;
    for (const rule of local) for (const atom of rule.body) {
      if (atom.negated) negated.add(atom.predicate);
      if (!members.has(atom.predicate)) { external.add(atom.predicate); if (!atom.negated) read.add(atom.predicate); continue; }
      if (atom.negated) throw Error(`${rule.head.predicate.name} depends on its own negation, through not ${atom.predicate.name}`);
      // One more match makes a sum another one, and not a better one. So all that it adds up has to be finished.
      if (rule.head.predicate.aggregate === 'sum') throw Error(`${rule.head.predicate.name} depends on its own sum, through ${atom.predicate.name}`);
      recursive = true;
      if (!atom.predicate.aggregate) continue;
      steady(rule, atom);
      if (!rule.sum?.of.includes(atom.args.at(-1)!)) repairable = false;
      if (rule.sum && rule.sum.of.length > 1 && rule.sum.of.includes(atom.args.at(-1)!)) improves = true;
    }
    return Object.freeze({ predicates: Object.freeze(predicates), rules: Object.freeze(local),
      dependencies: Object.freeze([...external]), negated: Object.freeze([...negated]), read: Object.freeze([...read]), recursive, improves, repairable });
  }));
}
