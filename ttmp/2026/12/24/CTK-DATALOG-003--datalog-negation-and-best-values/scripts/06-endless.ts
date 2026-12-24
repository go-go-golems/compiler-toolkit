// How soon is a program noticed that never ends, and what does the check cost one that only takes many rounds? Times in ms.
// From the repository root: node --conditions=ctk-source <this file>
import { mid } from '@go-go-golems/ctk-mid';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';
import { datalog } from './prototype/index.ts';
import { open, withMid } from './prototype/mid.ts';

const ms = (x: number) => x.toFixed(x < 10 ? 2 : 0), one = 'dist(X, min(C)) :- source(X, C). dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).';
const all = 'dist(X, Y, min(W)) :- edge(X, Y, W). dist(X, Z, min(C + W)) :- dist(X, Y, C), edge(Y, Z, W).';
function attempt(what: string, text: string, { database = true } = {}) {
  const g = withMid(datalog.compiler(text), { rows: 2 ** 20 });
  for (const [who, make] of [['database', () => datalog.open(g.get('program'))], ['Wasm', () => open(g.get('mid'), { plan: mid.standard })]] as const) {
    if (who === 'database' && !database) continue;
    g.get('mid');
    const t = performance.now();
    let out: string;
    try { const db = make(); out = `ends, ${db.relation('dist').size} rows` + ('components' in db.report ? `, ${db.report.components[0].rounds} rounds` : `, ${ms((db.report as any).ms)} ms in generated code`); } catch (e) { out = (e as Error).message; }
    console.log(`  ${what.padEnd(42)}${who.padEnd(10)}${ms(performance.now() - t).padStart(6)}  ${out.length > 150 ? out.slice(0, 150) + ' …' : out}`);
  }
}
function graph(nodes: number, edges: number, extra: string) {
  const next = numbers(1), int = (n: number) => Math.floor(next() * n);
  return Array.from({ length: edges }, () => `edge(n${int(nodes)},n${int(nodes)},${1 + int(100)}).`).join(' ') + ' source(n0,0). ' + extra;
}
console.log('a circle that improves');
attempt('two nodes', 'source(a,0). edge(a,b,1). edge(b,a,-2). ' + one);
attempt('one of 400 nodes, 4,000 edges, from one', graph(400, 4000, 'edge(n5,n6,3). edge(n6,n7,2). edge(n7,n5,-6). ') + one);
attempt('the same, all pairs', graph(400, 4000, 'edge(n5,n6,3). edge(n6,n7,2). edge(n7,n5,-6). ') + all, { database: false });
attempt('100 nodes, 1,000 edges, all pairs', graph(100, 1000, 'edge(n5,n6,3). edge(n6,n7,2). edge(n7,n5,-6). ') + all);
attempt('a circle of 1,000 nodes, 1 shorter each time', Array.from({ length: 1000 }, (_, k) => `edge(n${k},n${(k + 1) % 1000},${k ? 0 : -1}).`).join(' ') + ' source(n0,0). ' + one);
attempt('two recursive goals', 'edge(a,b,1). edge(b,a,-2). dist(X, Y, min(W)) :- edge(X, Y, W). dist(X, Z, min(C + D)) :- dist(X, Y, C), dist(Y, Z, D).');
console.log('no circle, but many rounds');
const line = (n: number) => Array.from({ length: n }, (_, k) => `edge(n${k},n${k + 1},-1).`).join(' ') + ' source(n0,0). ' + one;
for (const n of [1000, 20000]) attempt(`a line of ${n} edges, each -1`, line(n));
console.log('a relation without a value in the middle of the circle: it is found once, so the value starts anew');
attempt('no error', 'source(a,5). e(a,a,3). dist(X, min(C)) :- source(X, C). on(X) :- dist(X, C). dist(Y, min(C)) :- on(X), e(X, Y, C).');
