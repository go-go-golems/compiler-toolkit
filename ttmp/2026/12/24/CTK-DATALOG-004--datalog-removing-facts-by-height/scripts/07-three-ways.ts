// The three ways to lose a row: a fact is removed, a better value takes a place, and a negated relation gains a row. The
// app before this ticket (./before, see 08-on-uu.sh) beside the app now, medians of 30 batches.
// From the repository root: node --conditions=ctk-source <this file>
import { datalog as app } from './before/index.ts';
import { datalog } from '../../../../../../apps/datalog/src/index.ts';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';
import { RULES, edges, facts, mean, median, ms, time } from './graphs.ts';

type Edit = readonly [name: string, row: readonly (string | bigint)[], present: boolean];
const next = numbers(8), int = (n: number) => Math.floor(next() * n), names = (n: number) => Array.from({ length: n }, (_, i) => ['n' + i]);
const weighted = (nodes: number, count: number, seed: number) => edges(nodes, count, seed).map(e => [...e, BigInt(1 + int(99))]);
function run(what: string, text: string, batches: readonly (readonly Edit[])[]) {
  const dbs = [app.open(app.compiler(text).get('program')), datalog.open(datalog.compiler(text).get('program'))] as const, times: number[][] = [[], []], modes = new Map<string, number>();
  for (const batch of batches) {
    dbs.forEach((db, i) => times[i].push(time(() => db.apply(b => { for (const [name, row, present] of batch) b[present ? 'insert' : 'remove'](name, ...row); }))));
    for (const c of dbs[1].report.components) { const m = `${c.predicates} ${c.mode}${c.mode === 'rebuild' && c.repair ? ' (gave up)' : ''}`; modes.set(m, (modes.get(m) ?? 0) + 1); }
    if (dbs[0].report.rows !== dbs[1].report.rows) throw Error('other rows');
  }
  const [a, b] = times.map(median);
  console.log(`${what}\n  before ${ms(a)} ms (mean ${ms(mean(times[0]))}), now ${ms(b)} ms (mean ${ms(mean(times[1]))}, slowest ${ms(Math.max(...times[1]))}, the first ${ms(times[1][0])}); ${[...modes].map(([m, n]) => `${m} ${n}`).join(', ')}`);
}
const shuffled = <T>(xs: readonly T[]) => xs.map(x => [next(), x] as const).sort((a, b) => a[0] - b[0]).map(x => x[1]);
const DIST = 'dist(X, min(C)) :- source(X, C). dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W). ';
{
  const list = edges(20000, 60000), text = facts(list) + facts(names(20000), 'node') + 'closed(none). start(n0). reach(X) :- start(X). reach(Y) :- reach(X), edge(X, Y), not closed(Y).';
  const nodes = shuffled(names(20000)).slice(0, 30);
  run('a closed node more, 20,000 nodes, 60,000 edges, reach(Y) :- reach(X), edge(X,Y), not closed(Y)', text, nodes.map(n => [['closed', n, true]]));
  run('open them again', text + nodes.map(n => `closed(${n}).`).join(''), nodes.map(n => [['closed', n, false]]));
}
{
  const list = edges(200, 430), text = facts(list.slice(0, 400)) + facts(names(200), 'node') + 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z). apart(X,Y) :- node(X), node(Y), not path(X,Y).';
  run('an edge more, 200 nodes, 400 edges, apart(X,Y) :- node(X), node(Y), not path(X,Y)', text, list.slice(400).map(e => [['edge', e, true]]));
  run('an edge less in the same', text, shuffled(list.slice(0, 400)).slice(0, 30).map(e => [['edge', e, false]]));
}
{
  const list = weighted(20000, 100000, 1), text = facts(list) + 'source(n0,0). ' + DIST + 'reach(X) :- dist(X, C). near(X) :- dist(X, C), limit(C). limit(50).';
  run('a weighted edge more, 20,000 nodes, 100,000 edges: dist, and reach, which reads it', text, weighted(20000, 30, 5).map(e => [['edge', [e[0], e[1], 1n], true]]));
  run('a weighted edge less in the same', text, shuffled(list).slice(0, 30).map(e => [['edge', e, false]]));
}
{
  const list = weighted(150, 1500, 1), text = facts(list) + 'dist(X,Y,min(W)) :- edge(X,Y,W). dist(X,Z,min(C + W)) :- dist(X,Y,C), edge(Y,Z,W).';
  run('a weighted edge less, all pairs of 150 nodes, 1,500 edges', text, shuffled(list).slice(0, 30).map(e => [['edge', e, false]]));
}
for (const [rules, nodes, count, removals] of [['linear', 1000, 2000, 10], ['linear', 400, 800, 20], ['pairs', 150, 300, 20], ['both', 200, 400, 20]] as const) {
  const list = edges(nodes, count);
  run(`an edge less, ${rules}, ${nodes} nodes, ${count} edges`, facts(list) + RULES[rules], Array.from({ length: removals }, (_, k) => [['edge', list[k * 7], false]]));
}
