import { tk } from '@go-go-golems/compiler-toolkit';
import type { Bound, Predicate, Rule } from './resolve.ts';

export interface Component {
  readonly predicates: readonly Predicate[];
  /** the relations outside of the group that its rules read or negate */
  readonly dependencies: readonly Predicate[];
  /** Those that a rule negates. Any change of them can take rows away here. */
  readonly negated: readonly Predicate[];
  readonly rules: readonly Rule[];
  readonly recursive: boolean;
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
    const external = new Set<Predicate>(), negated = new Set<Predicate>();
    let recursive = false;
    for (const rule of local) for (const atom of rule.body) {
      if (atom.negated) negated.add(atom.predicate);
      if (!members.has(atom.predicate)) { external.add(atom.predicate); continue; }
      if (atom.negated) throw Error(`${rule.head.predicate.name} depends on its own negation, through not ${atom.predicate.name}`);
      recursive = true;
    }
    return Object.freeze({ predicates: Object.freeze(predicates), rules: Object.freeze(local),
      dependencies: Object.freeze([...external]), negated: Object.freeze([...negated]), recursive });
  }));
}
