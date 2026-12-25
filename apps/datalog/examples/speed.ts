// The same plans in the database and in linear memory as Wasm: npm run -s speed -w apps/datalog
// `first` is the first evaluation, the best of three. The database's includes loading the facts. For Wasm it is the time
// in generated code, and `with everything` adds the optimizer, the module, loading the facts and reading all rows back.
// `one edge` is the median of 30 batches with one new edge each, and `one less` that of the batches that remove them again.
// The first removal takes longer, in both.
import { mid } from '@go-go-golems/ctk-mid';
import { datalog } from '../src/index.ts';
import type { Batch } from '../src/index.ts';
import { open, withMid } from '../src/mid.ts';
import { numbers } from '../test/random.ts';

function graph(nodes: number, edges: number) {
  const next = numbers(1), node = () => 'n' + Math.floor(next() * nodes), found = new Map<string, [string, string]>();
  while (found.size < edges + 30) { const a = node(), b = node(); if (a !== b) found.set(a + ',' + b, [a, b]); }
  const all = [...found.values()];
  return { facts: all.slice(0, edges).map(e => `edge(${e}).`).join('\n') + '\n', later: all.slice(edges) };
}
const now = () => performance.now(), timed = (run: () => void) => { const t = now(); run(); return now() - t; };
const best = (run: () => number) => Math.min(...Array.from({ length: 3 }, run)), ms = (x: number) => x.toFixed(x < 10 ? 2 : 0) + ' ms';
const path = 'path(X,Y) :- edge(X,Y).', cousins = 'sg(X,Y) :- edge(P,X), edge(P,Y). sg(X,Y) :- edge(P,X), sg(P,Q), edge(Q,Y).', table = [];
for (const [name, rules, nodes] of [
  ['path, linear', path + ' path(X,Z) :- path(X,Y), edge(Y,Z).', 400],
  ['path, linear', path + ' path(X,Z) :- path(X,Y), edge(Y,Z).', 1000],
  ['path, two recursive goals', path + ' path(X,Z) :- path(X,Y), path(Y,Z).', 200],
  ['same generation', cousins, 400],
] as const) {
  const { facts, later } = graph(nodes, 2 * nodes), g = withMid(datalog.compiler(facts + rules)), relation = rules.slice(0, rules.indexOf('('));
  const program = g.get('program'), lowered = g.get('mid'), plan = mid.standard;
  let db = datalog.open(program), linear = open(lowered, { plan });
  const first = best(() => timed(() => { db = datalog.open(program); })), wasm = best(() => (linear = open(lowered, { plan })).report.ms);
  const everything = best(() => timed(() => open(lowered, { plan }).relation(relation).rows())), { size } = db.relation(relation);
  const each = (db: { apply(edit: (b: Batch) => void): unknown }, what: 'insert' | 'remove') => later.map(e => timed(() => db.apply(b => b[what]('edge', ...e)))).sort((a, b) => a - b);
  const updates = each(db, 'insert'), inserts = each(linear, 'insert'), less = [db, linear].map(d => each(d, 'remove'));
  if (db.relation(relation).size !== linear.relation(relation).size) throw Error('different sizes');
  table.push({ program: name, nodes, edges: 2 * nodes, rows: size, 'database, first': ms(first), 'Wasm, first': ms(wasm), 'with everything': ms(everything),
    'database, one edge': ms(updates[15]), 'Wasm, one edge': ms(inserts[15]), 'database, one less': ms(less[0][15]), 'Wasm, one less': ms(less[1][15]) });
}
console.table(table);
