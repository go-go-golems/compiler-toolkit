import { tk } from '@go-go-golems/compiler-toolkit';
import type { Plan } from './compile.ts';
import type { Value } from './terms.ts';
import type { Proof } from './unify.ts';

function variables(t: Value, result = new Set<number>()): Set<number> {
  if (t !== null && typeof t === 'object') {
    if ('variable' in t) result.add(t.variable);
    else {
      variables(t.head, result);
      variables(t.tail, result);
    }
  }
  return result;
}

export function specialize(plan: Plan) {
  const ids = plan.nodes.map((_, i) => i);
  const graph = tk.view.graph({ nodes: ids, entry: plan.entry, succ(i) {
    const n = plan.nodes[i];
    return n.kind === 'choice' ? n.targets : n.kind === 'unify' ? [n.next] : [];
  } });
  const refs = plan.nodes.map(n => n.kind === 'unify'
    ? { left: variables(n.left), right: variables(n.right) } : undefined);

  // Track the complement of definite groundness. If *any* path leaves x
  // possibly open, it is still open after the join (the toolkit union lattice).
  function proof(i: number, open: Set<number>): Proof | undefined {
    const use = refs[i];
    if (!use) return;
    if ([...use.left].every(id => !open.has(id))) return 'left';
    if ([...use.right].every(id => !open.has(id))) return 'right';
  }
  const facts = tk.std.dataflow<number, Set<number>>(graph, {
    ...tk.lattice.sets,
    boundary: new Set(Array.from({ length: plan.variables }, (_, i) => i)),
    max: ids.length, // acyclic plan, reverse postorder visits every reachable instruction exactly once
    transfer(i, input) {
      if (!proof(i, input)) return input;
      // Failed unification has no outgoing edge. On success, both sides are ground.
      const result = new Set(input);
      for (const id of refs[i]!.left) result.delete(id);
      for (const id of refs[i]!.right) result.delete(id);
      return result;
    },
  });
  const nodes = plan.nodes.slice();
  // A failed prefix can leave an unreachable suffix. Bottom facts there do
  // not justify annotating an instruction, so consider reachable nodes only.
  for (const i of tk.std.depthFirst(graph).rpo) {
    const n = nodes[i];
    const side = proof(i, facts.in(i));
    if (n.kind === 'unify' && side) nodes[i] = { ...n, proof: side };
  }
  return { ...plan, nodes, visits: facts.iterations };
}
