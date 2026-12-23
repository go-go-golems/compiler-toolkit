// Is it the generated code that makes Datalog fast, or where the rows are? The same rules on the database of apps/datalog,
// as JavaScript that the textbook generates (Chapter 18, rows are arrays in hash tables), and as Wasm over linear memory.
// Milliseconds, the best of five, the facts already loaded for the last two.
// From the repository root: node --conditions=ctk-source <this file>
import { createRequire } from 'node:module';
import { mid } from '@go-go-golems/ctk-mid';
import { datalog } from '../../../../../../apps/datalog/src/index.ts';
import { evaluate, withMid } from '../../../../../../apps/datalog/src/mid.ts';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';

createRequire(import.meta.url)('../../../../../../logic/textbook/harness/load.js')(18);
function graph(nodes, edges) {
  const next = numbers(1), found = new Set();
  while (found.size < edges) {
    const a = Math.floor(next() * nodes), b = Math.floor(next() * nodes);
    if (a !== b) found.add(`edge(n${a},n${b}).`);
  }
  return [...found].join('\n') + '\n';
}
const best = run => Math.min(...Array.from({ length: 5 }, run)), now = () => performance.now();
const path = 'path(X,Y) :- edge(X,Y).\n';
for (const [name, rules, nodes, edges] of [
  ['path, linear', path + 'path(X,Z) :- path(X,Y), edge(Y,Z).', 400, 800],
  ['path, two recursive goals', path + 'path(X,Z) :- path(X,Y), path(Y,Z).', 200, 400],
]) {
  const text = graph(nodes, edges) + rules, g = withMid(datalog.compiler(text)), program = g.get('program');
  const mine = Datalog.program(text), made = Spec.generate(mine), code = Spec.callable(made);
  let sizes = [];
  const database = best(() => { const t = now(); sizes[0] = datalog.open(program).relation('path').size; return now() - t; });
  const generated = best(() => { const db = Spec.database(mine), t = now(); code(db, Spec.grow, Spec.settle); const d = now() - t; sizes[1] = [...Spec.finish(db).get('path')].length; return d; });
  const wasm = best(() => { const r = evaluate(g.get('mid'), { plan: mid.standard }); sizes[2] = r.rows('path').length; return r.ms; });
  if (new Set(sizes).size !== 1) throw Error('different sizes: ' + sizes);
  console.log(`${name}, ${nodes} nodes, ${edges} edges, ${sizes[0]} rows: database ${database.toFixed(0)}, generated JavaScript ${generated.toFixed(0)}, Wasm ${wasm.toFixed(1)}`);
}
