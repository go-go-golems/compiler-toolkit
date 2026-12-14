// From the repository root, run with node --conditions=ctk-source. This counts work, not elapsed time.
import { readFileSync } from 'node:fs';
import { describe, experiment } from '@go-go-golems/ctk-egraph';
const fixtures = readFileSync('apps/egraph/test/egg.tsv', 'utf8').trim().split('\n');
const table = [
  ['source','egg','input','strengthFirst','factorFirst','cleanupFirst','joint','extracted','ops','initialNodes','nodes','classes','merges','rounds','matches','stop']
];
for (const row of fixtures) {
  const [source, cost] = row.split('\t');
  const g = experiment(source);
  const { stats } = g.get('search');
  const out = describe(g.get('result').output);
  table.push([source, cost, ...['input','strengthFirst','factorFirst','cleanupFirst','joint'].map(k => describe(g.get(k)).cost),
    out.cost, out.operations, stats.initialNodes, stats.nodes, stats.classes, stats.merges, stats.rounds, stats.matches, stats.stop]);
}
console.log(table.map(r => r.join('\t')).join('\n'));
