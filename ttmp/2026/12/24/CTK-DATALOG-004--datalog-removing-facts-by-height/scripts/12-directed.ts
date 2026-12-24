// Cases that random programs hardly ever reach. After each batch: rows as in a new database, and what check.ts looks at.
// From the repository root: node --conditions=ctk-source <this file>
import { datalog } from './prototype/index.ts';
import { remembered, same, sorted } from './check.ts';
import { RULES, chain, edges, facts } from './graphs.ts';

type Edit = readonly [name: string, row: readonly (string | bigint)[], present: boolean];
const edge = (a: string, b: string, present = true): Edit => ['edge', [a, b], present];
let failed = 0;
/** `modes`: what the first group in the report did in each batch, or `error`. */
function run(what: string, text: string, start: readonly Edit[], batches: readonly (readonly Edit[])[], modes: string) {
  const print = (list: Iterable<Edit>) => [...list].map(e => facts([e[1]], e[0])).join('');
  const schema = (s: any) => s.input('v', 2).input('edge', 2), make = (list: Iterable<Edit>) => datalog.compiler(print(list) + text, schema).get('program');
  let now = new Map(start.map(e => [JSON.stringify([e[0], String(e[1])]), e]));
  const g = make(now.values()), db = datalog.open(g, { repair: Infinity }), said: string[] = [], wrong: string[] = [];
  for (const batch of batches) {
    const next = new Map(now);
    for (const e of batch) if (e[2]) next.set(JSON.stringify([e[0], String(e[1])]), e); else next.delete(JSON.stringify([e[0], String(e[1])]));
    try { db.apply(b => { for (const [name, row, present] of batch) b[present ? 'insert' : 'remove'](name, ...row); }); now = next; said.push(db.report.components[0]?.mode ?? 'nothing'); }
    catch (e) { if (!/needs integers/.test(String(e))) throw e; said.push('error'); }
    const fresh = datalog.open(make(now.values()));
    for (const { name } of g.bound.predicates) if (!same(sorted(db.relation(name).rows()), sorted(fresh.relation(name).rows()))) wrong.push(`rows of ${name}`);
    wrong.push(...remembered(db, g));
  }
  if (said.join(' ') !== modes) wrong.push(`modes: ${said.join(' ')}, not ${modes}`);
  if (wrong.length) failed++;
  console.log(`${wrong.length ? 'WRONG' : 'ok   '} ${what}${wrong.length ? ': ' + wrong.slice(0, 3).join('; ') : ''}`);
}
const path = chain(8).map(([a, b]) => edge(a, b)), SUM = 'w(X, min(C + D)) :- v(X, C), v(X, D). ';
run('two relations: a batch with many rounds fails, then other rounds come, then an edge goes', RULES.both + SUM, path.slice(0, 2), [
  [...path.slice(2, 6), ['v', ['x', 'y'], true]], [path[2]], [path[3], path[4]], [edge('n1', 'n2', false)]], 'error insert insert repair');
run('one relation: the same', RULES.linear + SUM, path.slice(0, 2), [
  [...path.slice(2, 6), ['v', ['x', 'y'], true]], [path[2]], [path[3], path[4]], [edge('n1', 'n2', false)]], 'error insert insert repair');
const DIST = 'dist(X, min(C)) :- start(X, C). dist(Y, min(C + D)) :- dist(X, C), way(X, Y, D). ', start: Edit = ['start', ['a', 0n], true];
const way = (a: string, b: string, n: bigint, present = true): Edit => ['way', [a, b, n], present];
const ways = [start, way('a', 'b', 5n), way('b', 'c', 1n), way('c', 'd', 1n), ['v', ['x', 1n], true] as Edit];
run('a batch improves a value and fails; then the group starts again once, and is repaired after that', DIST + SUM, ways, [
  [way('a', 'b', 2n), ['v', ['x', 'y'], true]], [way('c', 'd', 1n, false)], [way('b', 'c', 1n, false)]], 'error rebuild repair');
run('the same after a repair: the heights stay', DIST + SUM, ways, [
  [way('c', 'd', 1n, false)], [way('a', 'b', 2n), ['v', ['x', 'y'], true]], [way('b', 'c', 1n, false)]], 'repair error repair');
run('a better value goes, and an older one that was replaced comes back', DIST, ways, [[way('a', 'b', 2n)], [way('a', 'b', 2n, false)], [way('a', 'b', 5n, false)]], 'insert repair repair');
run('two rows of a cycle hold each other', RULES.linear, [edge('a', 'b'), edge('b', 'c'), edge('c', 'b')], [[edge('a', 'b', false)], [edge('a', 'b')], [edge('c', 'b', false)]], 'repair insert repair');
run('everything goes and comes', RULES.pairs, path, [path.map(e => [e[0], e[1], false] as const), path], 'repair insert');
run('a rule with two removed rows in one match', 'two(X, Z) :- edge(X, Y), edge(Y, Z). ', path, [[edge('n1', 'n2', false), edge('n2', 'n3', false)]], 'repair');
run('one row removed and used twice', 'loop(X) :- edge(X, X), edge(X, X). ', [edge('a', 'a')], [[edge('a', 'a', false)]], 'repair');
run('a long chain, cut in the middle', RULES.linear, chain(60).map(([a, b]) => edge(a, b)), [[edge('n30', 'n31', false)], [edge('n30', 'n31')], [edge('n0', 'n1', false)]], 'repair insert repair');
run('a graph with cycles, edge by edge until it is empty', RULES.pairs, edges(12, 24).map(([a, b]) => edge(a, b)), edges(12, 24).map(([a, b]) => [edge(a, b, false)]), Array(24).fill('repair').join(' '));
if (failed) process.exitCode = 1;
