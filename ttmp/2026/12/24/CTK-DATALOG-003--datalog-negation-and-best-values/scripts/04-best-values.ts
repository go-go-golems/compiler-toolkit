// Shortest distances: the first evaluation, the rows that are left behind, and one more edge. Times in ms.
// From the repository root: node --conditions=ctk-source <this file>
import { mid } from '@go-go-golems/ctk-mid';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';
import { datalog } from './prototype/index.ts';
import { open, withMid } from './prototype/mid.ts';
import { tupleKey } from './prototype/relation.ts';

const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[xs.length >> 1], ms = (x: number) => x.toFixed(x < 10 ? 2 : 0);
function graph(nodes: number, edges: number, more: number) {
  const next = numbers(1), int = (n: number) => Math.floor(next() * n), found = new Map<string, [string, string, bigint]>();
  while (found.size < edges + more) { const e: [string, string, bigint] = ['n' + int(nodes), 'n' + int(nodes), BigInt(1 + int(100))]; found.set(e.join(), e); }
  const all = [...found.values()];
  return { facts: all.slice(0, edges).map(e => `edge(${e}).`).join(' ') + ' source(n0,0). ', later: all.slice(edges) };
}
const programs = {
  'from one node': 'dist(X, min(C)) :- source(X, C). dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).',
  'all pairs': 'dist(X, Y, min(W)) :- edge(X, Y, W). dist(X, Z, min(C + W)) :- dist(X, Y, C), edge(Y, Z, W).',
  'all pairs, two recursive goals': 'dist(X, Y, min(W)) :- edge(X, Y, W). dist(X, Z, min(C + D)) :- dist(X, Y, C), dist(Y, Z, D).',
};
for (const [name, nodes, edges] of [['from one node', 400, 4000], ['from one node', 20000, 100000], ['all pairs', 200, 2000], ['all pairs', 400, 4000], ['all pairs, two recursive goals', 100, 1000]] as const) {
  const { facts, later } = graph(nodes, edges, 30), g = withMid(datalog.compiler(facts + programs[name]), { rows: 2 ** 20 }), program = g.get('program');
  let t = performance.now();
  const db = datalog.open(program), js = performance.now() - t, [{ attempts, rounds }] = db.report.components;
  const runs = Array.from({ length: 5 }, () => open(g.get('mid'), { plan: mid.standard })), linear = runs[4], report = linear.report.relations.find(r => r.name === 'dist')! as any;
  const same = linear.relation('dist').rows().map(tupleKey).sort().join() === db.relation('dist').rows().map(tupleKey).sort().join();
  console.log(`${name}, ${nodes} nodes, ${edges} edges: ${report.rows} rows, ${attempts} matches in ${rounds} rounds, same: ${same}`);
  console.log(`  first: database ${ms(js)}, Wasm ${ms(median(runs.map(r => r.report.ms)))}; ${report.dead} dead rows`);
  const slow: number[] = [], fast: number[] = [], matches: number[] = [], better: number[] = [];
  for (const e of later) {
    t = performance.now(); db.apply(b => b.insert('edge', ...e)); slow.push(performance.now() - t);
    linear.apply(b => b.insert('edge', ...e)); fast.push(linear.report.ms);
    matches.push(db.report.components.reduce((n, c) => n + c.attempts, 0)); better.push(db.changes('dist').added.length);
    if (linear.changes('dist').added.length !== better.at(-1)) throw Error('different');
  }
  console.log(`  30 edges, one by one: database ${ms(median(slow))} (slowest ${ms(Math.max(...slow))}), Wasm ${ms(median(fast))} (slowest ${ms(Math.max(...fast))}); matches ${median(matches)} (most ${Math.max(...matches)}), better rows ${median(better)} (most ${Math.max(...better)})`);
}
