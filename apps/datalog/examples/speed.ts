// The same plans on the executor and as Wasm: npm run -s speed -w apps/datalog
// The best of five runs. The executor's time includes loading the facts. For Wasm the first number is the evaluation
// alone, and the second one adds the optimizer, the module, loading the facts and reading all rows back.
import { mid } from '@go-go-golems/ctk-mid';
import { datalog } from '../src/index.ts';
import { open, withMid } from '../src/mid.ts';
import { numbers } from '../test/random.ts';

function graph(nodes: number, edges: number) {
  const next = numbers(1);
  const found = new Set<string>();
  while (found.size < edges) {
    const a = Math.floor(next() * nodes), b = Math.floor(next() * nodes);
    if (a !== b) found.add(`edge(n${a},n${b}).`);
  }
  return [...found].join('\n') + '\n';
}
const path = 'path(X,Y) :- edge(X,Y).', cousins = 'sg(X,Y) :- edge(P,X), edge(P,Y). sg(X,Y) :- edge(P,X), sg(P,Q), edge(Q,Y).';
for (const [name, rules, nodes, edges] of [
  ['path, linear', path + ' path(X,Z) :- path(X,Y), edge(Y,Z).', 400, 800],
  ['path, linear', path + ' path(X,Z) :- path(X,Y), edge(Y,Z).', 1000, 2000],
  ['path, two recursive goals', path + ' path(X,Z) :- path(X,Y), path(Y,Z).', 200, 400],
  ['same generation', cousins, 400, 800],
] as const) {
  const g = withMid(datalog.compiler(graph(nodes, edges) + rules)), program = g.get('program'), relation = rules.slice(0, rules.indexOf('('));
  const best = (run: () => number) => Math.min(...Array.from({ length: 5 }, run)), now = () => performance.now();
  let size = 0, rows = 0;
  const executor = best(() => { const t = now(); size = datalog.open(program).relation(relation).size; return now() - t; });
  const lowered = g.get('mid'), wasm = best(() => open(lowered, { plan: mid.standard }).report.ms);
  const total = best(() => { const t = now(); rows = open(lowered, { plan: mid.standard }).relation(relation).rows().length; return now() - t; });
  if (rows !== size) throw Error('different sizes');
  console.log(`${name}, ${nodes} nodes, ${edges} edges: ${size} rows, executor ${executor.toFixed(0)} ms, Wasm ${wasm.toFixed(1)} ms, with everything around it ${total.toFixed(0)} ms`);
}
