import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datalog } from '../src/index.ts';
import type { Database, Operand, Options, Plan, Value } from '../src/index.ts';
import { limits, remembered } from './heights.ts';
import { print } from './random.ts';
import type { Edit } from './random.ts';
import { sorted } from './reference.ts';

const LINEAR = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z). ';
const PAIRS = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), path(Y,Z). ';
const BOTH = 'odd(X,Y) :- edge(X,Y). odd(X,Z) :- even(X,Y), edge(Y,Z). even(X,Z) :- odd(X,Y), edge(Y,Z). ';
const DIST = 'dist(X, min(C)) :- start(X, C). dist(Y, min(C + D)) :- dist(X, C), way(X, Y, D). ';
/** fails when `v` has a symbol in its last column */
const SUM = 'sum(X, min(C + D)) :- v(X, C), v(X, D). ';
const compile = (text: string) => datalog.compiler(text, s => s.input('edge', 2).input('way', 3).input('start', 2).input('v', 2));

type Step = readonly [present: boolean, name: string, ...row: Value[]];
const plus = (name: string, ...row: Value[]): Step => [true, name, ...row], minus = (name: string, ...row: Value[]): Step => [false, name, ...row];
const keyOf = ([, name, ...row]: Step) => print([{ name, row }]);
const chain = (n: number) => Array.from({ length: n }, (_, i) => plus('edge', 'n' + i, 'n' + (i + 1)));
const less = ([, name, ...row]: Step): Step => [false, name, ...row];

/** What the first group in the report did in each batch. Rows, heights and counts are compared with new databases. */
function run(rules: string, start: readonly Step[], batches: readonly (readonly Step[])[], options: Options = { repair: Infinity }): { modes: string; db: Database } {
  const make = (facts: Iterable<string>) => compile([...facts].join('') + rules).get('program');
  let now = new Set(start.map(keyOf));
  const program = make(now), db = datalog.open(program, options), modes: string[] = [];
  for (const batch of batches) {
    const next = new Set(now), late = limits(db, program, options.repair ?? .6);
    for (const step of batch) if (step[0]) next.add(keyOf(step)); else next.delete(keyOf(step));
    try {
      db.apply(b => { for (const [present, name, ...row] of batch) b[present ? 'insert' : 'remove'](name, ...row); });
      now = next;
      modes.push(db.report.components[0].mode);
      assert.deepEqual([...late()], []);
    } catch (error) {
      if (!/needs integers/.test(String(error))) throw error;
      modes.push('error');
    }
    const fresh = datalog.open(make(now)), rows = (d: Database) => program.bound.predicates.map(({ name }) => [name, sorted(d.relation(name).rows())]);
    assert.deepEqual(rows(db), rows(fresh));
    assert.deepEqual([...remembered(db, program)], [], `after ${modes}`);
  }
  return { modes: modes.join(' '), db };
}
const work = (db: Database, k = 0) => { const { mode, repair } = db.report.components[k]; return { mode, ...repair }; };

test('a row stays if lower rows give it, and the report says what was done', () => {
  const start = [plus('edge', 'a', 'b'), plus('edge', 'b', 'c'), plus('edge', 'c', 'b'), plus('edge', 'a', 'c')];
  const one = run(LINEAR, start, [[minus('edge', 'a', 'b')]]).db;
  // path(a,b) goes, because path(a,c) is higher. It comes back from there. path(a,c) stands on edge(a,c).
  assert.deepEqual(work(one), { mode: 'repair', matches: 2, searches: 3, searched: 9, out: 1, back: 1 });
  assert.deepEqual(one.changes('path'), { added: [], removed: [] });
  // Now both are only held by each other.
  const two = run(LINEAR, start, [[minus('edge', 'a', 'b')], [minus('edge', 'a', 'c')]]).db;
  assert.deepEqual(work(two), { mode: 'repair', matches: 3, searches: 4, searched: 14, out: 2, back: 0 });
  assert.deepEqual(sorted(two.changes('path').removed), sorted([['a', 'b'], ['a', 'c']]));
  assert.ok(Object.isFrozen(two.report.components[0].repair));
});

test('rows that hold each other, rows used twice, and everything at once', () => {
  const path = chain(8), cycle = [plus('edge', 'a', 'b'), plus('edge', 'b', 'c'), plus('edge', 'c', 'b')];
  assert.equal(run(LINEAR, cycle, [[minus('edge', 'a', 'b')], [plus('edge', 'a', 'b')], [minus('edge', 'c', 'b')]]).modes, 'repair insert repair');
  assert.equal(run(PAIRS, path, [path.map(less), path]).modes, 'repair insert');
  assert.equal(run('two(X, Z) :- edge(X, Y), edge(Y, Z).', path, [[less(path[1]), less(path[2])]]).modes, 'repair');
  assert.equal(run('loop(X) :- edge(X, X), edge(X, X).', [plus('edge', 'a', 'a')], [[minus('edge', 'a', 'a')]]).modes, 'repair');
  const graph = [...'abcdef'].flatMap((x, i) => [1, 2, 3].map(k => plus('edge', x, 'abcdef'[(i + k * k) % 6])));
  for (const rules of [LINEAR, PAIRS, BOTH]) assert.match(run(rules, graph, graph.map(e => [less(e)])).modes, /^repair( repair){17}$/);
});

test('a batch fails, and the heights are those from before', () => {
  const path = chain(6), wrong = plus('v', 'x', 'y'), cut = [minus('edge', 'n1', 'n2')];
  // Six rounds of the first batch are taken back. The log of rounds must not keep them.
  for (const rules of [LINEAR, BOTH]) assert.equal(run(rules + SUM, path.slice(0, 2), [[...path.slice(2), wrong], [path[2]], [path[3], path[4]], cut]).modes, 'error insert insert repair');
  const ways = [plus('start', 'a', 0n), plus('way', 'a', 'b', 5n), plus('way', 'b', 'c', 1n), plus('way', 'c', 'd', 1n), plus('v', 'x', 1n)];
  const better = [plus('way', 'a', 'b', 2n), wrong], [bc, cd] = [[minus('way', 'b', 'c', 1n)], [minus('way', 'c', 'd', 1n)]];
  // The rows that the better values had replaced are back behind the others. So their order says nothing, once.
  assert.equal(run(DIST + SUM, ways, [better, cd, bc]).modes, 'error rebuild repair');
  assert.equal(run(DIST + SUM, ways, [cd, better, bc]).modes, 'repair error repair');
});

test('best values: the next best one comes back, and a group that ignores its own starts again', () => {
  const ways = [plus('start', 'a', 0n), plus('way', 'a', 'b', 5n), plus('way', 'b', 'c', 1n)], short = plus('way', 'a', 'b', 2n);
  const { modes, db } = run(DIST, ways, [[short], [less(short)], [minus('way', 'a', 'b', 5n)]]);
  assert.equal(modes, 'insert repair repair');
  assert.deepEqual(sorted(db.changes('dist').removed), sorted([['b', 5n], ['c', 6n]]));
  const ignores = 'last(X, min(C)) :- start(X, C). last(Y, min(D)) :- last(X, C), way(X, Y, D).';
  assert.deepEqual([DIST, ignores].map(r => compile(r).get('plans').map(p => p.component.repairable)), [[true], [false]]);
  assert.equal(run(ignores, ways, [[short], [less(short)]]).modes, 'insert rebuild');
  // Two relations, one of them with a best value: their order says nothing. The first loss starts them again.
  const two = 'far(X, min(C)) :- start(X, C). far(Y, min(C)) :- near(Y, C). near(Y, min(C + D)) :- far(X, C), way(X, Y, D).';
  assert.equal(run(two, [...ways, short], [[less(short)], [minus('way', 'b', 'c', 1n)]]).modes, 'rebuild repair');
});

test('a negated relation takes rows away and gives some, without starting again', () => {
  const rules = 'reach(X) :- start(X, C). reach(Y) :- reach(X), edge(X, Y), not v(Y, 1).', start = [plus('start', 'n0', 0n), ...chain(6)], closed = plus('v', 'n3', 1n);
  const { modes, db } = run(rules, start, [[closed], [less(closed)]]);
  assert.equal(modes, 'repair insert');
  assert.deepEqual(sorted(db.changes('reach').added), sorted([['n3'], ['n4'], ['n5'], ['n6']]));
  // Both kinds in one batch, with two negated goals and one more edge
  assert.equal(run('p(X, Z) :- not v(X, 1), edge(X, Y), not v(Y, 1), edge(Y, Z).', [...chain(5), closed], [[less(closed), plus('v', 'n1', 1n), minus('edge', 'n4', 'n5'), plus('edge', 'n3', 'n5')]]).modes, 'repair');
});

test('a repair that costs too much gives up at its limit, and changes nothing', () => {
  const path = chain(40), cut = [less(path[20])], modes = [0, .1, .6, 1, 8].map(repair => run(LINEAR, path, [cut, [path[20]], cut], { repair }));
  assert.deepEqual(modes.map(m => m.modes), ['rebuild insert rebuild', 'rebuild insert rebuild', 'rebuild insert rebuild', 'rebuild insert rebuild', 'repair insert repair']);
  assert.deepEqual(modes.map(m => work(m.db).out), [undefined, 0, 0, 0, 420]);
  // The default is .6, and an edge at the end is no work for it.
  const db = datalog.open(compile(path.map(keyOf).join('') + LINEAR).get('program'));
  assert.deepEqual([[20], [39]].map(([k]) => work(db.apply(b => b.remove('edge', 'n' + k, 'n' + (k + 1)))).mode), ['rebuild', 'repair']);
});

test('one edge less in a graph with 22,000 paths reads a hundredth of what a new computation reads', () => {
  const edges: Edit[] = [];
  for (let i = 0; i < 150; i++) for (const k of [1, 7, 31]) edges.push({ name: 'edge', row: ['n' + i, 'n' + (i + k) % 150] });
  const db = datalog.open(compile(print(edges) + LINEAR).get('program')), all = db.report.components[0].visited;
  assert.equal(db.relation('path').size, 22500);
  for (const k of [0, 100, 200, 300]) {
    db.apply(b => b.remove('edge', ...edges[k].row));
    const [{ mode, visited, repair }] = db.report.components;
    assert.equal(mode, 'repair');
    assert.ok(visited + repair!.searched < all / 100, `${visited} + ${repair!.searched} of ${all}`);
  }
});

test('a strategy orders the search for one row like any other plan', () => {
  const describe = ({ rule, phase, steps }: Plan) => `${phase}:` + steps.map(({ view, atom: { predicate, args, negated }, key }) =>
    ` ${view} ${negated ? 'not ' : ''}${predicate.name}(${args.map((x: Operand, i) => (key.includes(i) ? '+' : '') + (typeof x === 'number' ? rule.variables[x] : String(x)))})`).join('');
  const [{ checks, negated }] = compile('path(X,Y) :- edge(X,Y), not v(X, Y). path(X,Z) :- path(X,Y), edge(Y,Z).').get('plans');
  assert.deepEqual(checks.map(describe), ['check: current edge(+X,+Y)', 'check: current edge(Y,+Z) current path(+X,+Y)']);
  assert.deepEqual(negated.map(describe), ['insert: delta not v(X,Y) old edge(+X,+Y)']);
  // The value of a best head is not known: the search looks for the best one.
  assert.deepEqual(compile(DIST).get('plans')[0].checks.map(describe), ['check: current start(+X,C)', 'check: current way(X,+Y,D) current dist(+X,C)']);
});
