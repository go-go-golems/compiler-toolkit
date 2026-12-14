import { tk } from '@go-go-golems/compiler-toolkit';
import type { Plan } from './compile.ts';
import type { Value } from './terms.ts';
import { buildIndex } from './tables.ts';
import type { Index, Table } from './tables.ts';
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
    return n.kind === 'choice' ? n.targets : 'next' in n ? [n.next] : [];
  } });
  const refs = plan.nodes.map(n => {
    if (n.kind === 'unify') return [variables(n.left), variables(n.right)];
    if (n.kind === 'scan') return n.args.map(t => variables(t));
    return [];
  });
  const known = (ids: Set<number>, open: Set<number>) => [...ids].every(id => !open.has(id));

  // Track the complement of definite groundness. If *any* path leaves x
  // possibly open, it is still open after the join (the toolkit union lattice).
  function proof(i: number, open: Set<number>): Proof | undefined {
    const node = plan.nodes[i];
    if (node.kind === 'scan') return 'right'; // all rows are ground
    if (node.kind !== 'unify') return;
    if (known(refs[i][0], open)) return 'left';
    if (known(refs[i][1], open)) return 'right';
  }
  const facts = tk.std.dataflow<number, Set<number>>(graph, {
    ...tk.lattice.sets,
    boundary: new Set(Array.from({ length: plan.variables }, (_, i) => i)),
    max: ids.length, // acyclic plan, reverse postorder visits every reachable instruction exactly once
    transfer(i, input) {
      if (!proof(i, input)) return input;
      // Failed unification has no outgoing edge. On success, both sides are ground.
      const result = new Set(input);
      for (const arg of refs[i]) for (const id of arg) result.delete(id);
      return result;
    },
  });
  const nodes = plan.nodes.slice();
  const indexes = new Map<Table, Map<string, Index>>();
  // A failed prefix can leave an unreachable suffix. Bottom facts there do
  // not justify annotating an instruction, so consider reachable nodes only.
  for (const i of tk.std.depthFirst(graph).rpo) {
    const n = nodes[i];
    const side = proof(i, facts.in(i));
    if (n.kind === 'unify' && side) nodes[i] = { ...n, proof: side };
    if (n.kind === 'scan') {
      const key = refs[i].flatMap((arg, col) => known(arg, facts.in(i)) ? [col] : []);
      if (!key.length) {
        nodes[i] = { ...n, proof: 'right' };
        continue;
      }
      // Share the physical access path across every call with the same bound columns.
      if (!indexes.has(n.table)) indexes.set(n.table, new Map());
      const byKey = indexes.get(n.table)!;
      const pattern = key.join(',');
      if (!byKey.has(pattern)) byKey.set(pattern, buildIndex(n.table, key));
      nodes[i] = { ...n, proof: 'right', index: byKey.get(pattern) };
    }
  }
  return { ...plan, nodes, visits: facts.iterations };
}
