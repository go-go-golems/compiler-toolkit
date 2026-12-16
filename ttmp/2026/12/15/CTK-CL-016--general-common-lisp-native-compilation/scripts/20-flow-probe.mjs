// Transfer through a cyclic tagbody and an independently seeded resume entry.
// NativeFlow needs both the backward fixed point and coverage of the last node.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';

const successors = [[1], [2, 3], [1], [], [3]];
const graph = tk.view.graph({ nodes: successors.map((_, i) => i), entry: 0, succ: n => successors[n] });
for (const coverage of ['reachable', 'all']) {
  const facts = tk.std.dataflow(graph, {
    ...tk.lattice.sets, dir: 'backward', coverage,
    transfer(n, out) {
      const live = new Set(out);
      if (n === 2) live.add(7);
      if (n === 3) live.add(8);
      return live;
    },
  });
  const before = graph.nodes.map(n => [...facts.in(n)].sort());
  console.log(coverage, facts.iterations, JSON.stringify(before));
  assert.deepEqual(before, [[7, 8], [7, 8], [7, 8], [8], coverage === 'all' ? [8] : []]);
}
