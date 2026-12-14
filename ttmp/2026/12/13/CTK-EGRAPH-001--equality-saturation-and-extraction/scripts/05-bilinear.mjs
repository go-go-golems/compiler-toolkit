// Recompute the structural evidence from the repository root with --conditions=ctk-source.
import { describe } from '@go-go-golems/ctk-egraph';
import { grouped, optimize, optimum, supports } from '../../../../../../apps/egraph/examples/bilinear.ts';

console.log(['support','greedy','grouped','unit','optimum','unitAsWeighted','weighted','weightedOptimum',
  'nodes','classes','matches','rounds','unitTree','weightedTree'].join('\t'));
for (const products of supports()) {
  const { greedy, rowWeight, unit, search, weighted } = optimize(products);
  const { nodes, classes, matches, rounds } = search.stats;
  console.log([products.map(p => p.join('')).join(','), describe(greedy).cost, grouped(products),
    unit.cost, optimum(products,1), describe(unit.output, rowWeight).cost, weighted.cost, optimum(products,3),
    nodes, classes, matches, rounds, describe(unit.output).text, describe(weighted.output).text].join('\t'));
}
