// What it costs that a group starts again: one more edge while `apart` negates `path`, and one more closed node on the way of `reach`.
// Times in ms: the median of the batches. From the repository root: node --conditions=ctk-source <this file>
import { mid } from '@go-go-golems/ctk-mid';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';
import { datalog } from './prototype/index.ts';
import type { Value } from './prototype/index.ts';
import { open, withMid } from './prototype/mid.ts';

const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[xs.length >> 1], ms = (x: number) => x.toFixed(x < 10 ? 2 : 0);
function graph(nodes: number, edges: number, more: number) {
  const next = numbers(1), node = () => 'n' + Math.floor(next() * nodes), found = new Map<string, [string, string]>();
  while (found.size < edges + more) { const a = node(), b = node(); if (a !== b) found.set(a + ',' + b, [a, b]); }
  const all = [...found.values()];
  return { all: all.slice(0, edges).map(e => `edge(${e}).`).join(' ') + Array.from({ length: nodes }, (_, k) => ` node(n${k}).`).join(''), later: all.slice(edges) };
}
const path = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).';
function run(name: string, text: string, later: readonly (readonly [string, ...Value[]])[], watch: string) {
  const g = withMid(datalog.compiler(text, s => s.input('closed', 1)), { rows: 2 ** 17 }), program = g.get('program');
  let t = performance.now();
  const db = datalog.open(program), first = performance.now() - t, linear = open(g.get('mid'), { plan: mid.standard }), start = linear.report.ms;
  const js: number[] = [], generated: number[] = [], whole: number[] = [], matches: number[] = [];
  let again = 0, restarts = 0, changed = 0;
  for (const [relation, ...row] of later) {
    t = performance.now(); db.apply(b => b.insert(relation, ...row)); js.push(performance.now() - t);
    t = performance.now(); linear.apply(b => b.insert(relation, ...row)); whole.push(performance.now() - t); generated.push(linear.report.ms);
    matches.push(db.report.components.reduce((n, c) => n + c.attempts, 0));
    again += db.report.components.filter(c => c.mode === 'rebuild').length; restarts += linear.report.restarts;
    const { added, removed } = db.changes(watch); changed += added.length + removed.length;
    if (db.relation(watch).size !== linear.relation(watch).size) throw Error('different');
  }
  const { rows, dead, room } = linear.report.relations.find(r => r.name === watch)! as any;
  console.log(`${name}\n  ${watch}: ${rows} rows, ${changed} changed by ${later.length} batches; ${again} groups started again; matches of one batch ${median(matches)}`);
  console.log(`  database: first ${ms(first)}, one batch ${ms(median(js))} | Wasm: first ${ms(start)}, one batch ${ms(median(generated))} in generated code, ${ms(median(whole))} with everything, slowest ${ms(Math.max(...whole))}`);
  console.log(`  at the end ${dead} rows of earlier versions, room for ${room}; ${restarts} new instances`);
}
for (const nodes of [100, 200]) {
  const { all, later } = graph(nodes, 2 * nodes, 30);
  run(`one more edge, ${nodes} nodes, ${2 * nodes} edges, apart(X,Y) :- node(X), node(Y), not path(X,Y)`, all + path + ' apart(X,Y) :- node(X), node(Y), not path(X,Y).', later.map(e => ['edge', ...e] as const), 'apart');
}
{
  const { all } = graph(20000, 60000, 0);
  run('one more closed node, 20,000 nodes, 60,000 edges, reach(Y) :- reach(X), edge(X,Y), not closed(Y)', all + ' source(n1). reach(X) :- source(X). reach(Y) :- reach(X), edge(X,Y), not closed(Y).',
    Array.from({ length: 30 }, (_, k) => ['closed', 'n' + (100 + k)] as const), 'reach');
}
