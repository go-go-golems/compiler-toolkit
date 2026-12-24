// D1 before any change to the sources: one inserted edge with the default strategy and with one that starts at the delta.
// From the repository root: node --conditions=ctk-source <this file>
import { datalog } from '@go-go-golems/ctk-datalog';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';

const rules = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).';
const deltaFirst = datalog.strategy('delta first', c => c.view === 'delta' ? Infinity : c.key.length);
const median = xs => xs.sort((a, b) => a - b)[xs.length >> 1];
function setup(nodes, edges, inserts) {
  const next = numbers(1), pick = () => 'n' + Math.floor(next() * nodes), seen = new Set();
  while (seen.size < edges + inserts) { const a = pick(), b = pick(); if (a !== b) seen.add(a + ',' + b); }
  const all = [...seen];
  return { facts: all.slice(0, edges).map(e => `edge(${e}).`).join('\n'), extra: all.slice(edges).map(e => e.split(',')) };
}
for (const [nodes, edges] of [[400, 800], [1000, 2000]]) {
  const { facts, extra } = setup(nodes, edges, 15), sizes = [];
  for (const [name, strategy] of [['default', undefined], ['delta first', deltaFirst]]) {
    const graph = datalog.compiler(facts + '\n' + rules);
    if (strategy) graph.set('strategy', strategy);
    const db = datalog.open(graph.get('program')), before = db.relation('path').size, times = [], visited = [];
    for (const [a, b] of extra) {
      const t = performance.now();
      db.apply(x => x.insert('edge', a, b));
      times.push(performance.now() - t);
      visited.push(db.report.components.reduce((n, c) => n + c.visited, 0));
    }
    sizes.push(db.relation('path').size);
    console.log(`${nodes} nodes, ${edges} edges, ${before} paths, ${name}: median ${median(times).toFixed(2)} ms, ${median(visited)} rows visited, for one inserted edge (15 inserts)`);
  }
  if (sizes[0] !== sizes[1]) throw Error('different sizes ' + sizes);
}
