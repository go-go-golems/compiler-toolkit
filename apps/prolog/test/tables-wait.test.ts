// Tables (tables.ts) and goals that wait for a value (wait.ts) in one program: the places where one has to know of the other.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engines, optimize, prolog, solutions } from '../src/index.ts';
import { small } from './conform.ts';
import { numbers } from './random.ts';
import { ASK, run, sorted, tablesOf, ways } from './tables.ts';
import type { Tables } from './tables.ts';

const PROGRAM = `:- table path/2, same/2, late/1, open/2, cond/1, two/2, twice/1, got/1, text/1, on/1, via/1, body/1.
:- dynamic(f/2).   :- dynamic(h/3).
edge(a, b). edge(b, c). edge(c, a). edge(c, d).
path(X, Y) :- path(X, Z), edge(Z, Y).            path(X, Y) :- edge(X, Y).
same(X, Y) :- dif(X, Y), same(X, Z), edge(Z, Y). same(X, Y) :- dif(X, Y), edge(X, Y).
late(X) :- freeze(X, X \\== c), late(Y), edge(Y, X).     late(a).
two(X, Y) :- freeze(X, behind(Y)), two(Z, _), edge(Z, X). two(a, b).     behind(Y) :- path(a, Y).
twice(X) :- freeze(Y, freeze(X, X \\== b)), twice(Z), edge(Z, X), Y = 1.  twice(a).
chain(X) :- freeze(X, Y = 1), freeze(Y, fail), path(a, X).
open(X, Y) :- dif(X, Y).
cond(X) :- dif(f(X), f(1)), X = 2.               cond(X) :- dif(p(X, Y), p(1, 2)), Y = 3.
bill(T) :- shift(p(5)), T = 1.                   cut(X) :- reset(bill(_), p(X), _), !.     cut(none).
rest(X, R) :- reset(bill(_), p(5), R), !, X = 0. rest(1, none).
on(X) :- freeze(Z, on(Z)), on(Z), edge(Z, X).                on(a).
via(X) :- freeze(Y, via(Y)), via(Z), Y = Z, edge(Y, X).      via(a).
body(X) :- freeze(Y, body(Y)), body(Z), h(Z, Y, X).          body(a).
h(Z, Z, X) :- edge(Z, X).    h(Z, Z, X) :- edge(Z, X), X \\== a.
f(1, one). f(2, two). f(3, three).
got(1).   got(Y) :- got(X), integer(X), X < 3, Y is X + 1.   got(X-N) :- freeze(X, got(X)), retract(f(X, N)).
text(X) :- text(Y), atom_length(Y, N), N < 4, atom_concat(Y, x, X).   text(a).\n`;
const CASES: readonly (readonly [goal: string, show: string, rows: readonly string[]])[] = [
  ['freeze(Q, Q \\== b), path(a, Q)', 'Q', ['a', 'c', 'd']],                                           // the caller's goal sees each row
  ['freeze(Q, Q \\== b), path(a, Q), path(a, b)', 'Q', ['a', 'c', 'd']],                               // and the table has all of them
  ['dif(Q, c), path(Q, Q)', 'Q', ['a', 'b']],
  ['chain(X)', 'X', []],                                                                               // a goal that wakes another one
  ['same(X, Y)', 'X-Y', ['a-b', 'a-c', 'a-d', 'b-a', 'b-c', 'b-d', 'c-a', 'c-b', 'c-d']],              // a condition in front of a goal that waits
  ['late(X)', 'X', ['a', 'b']], ['twice(X)', 'X', ['a']],
  ['two(X, _), X \\== a', 'X', ['b', 'c', 'c', 'd'].filter((x, i, all) => all.indexOf(x) === i).flatMap(x => Array(4).fill(x) as string[])], // a goal that a row wakes asks for a table
  // The woken goal has to wait for a table that is not complete. What is left to do behind it: the frames of another goal, the rest
  // of a clause, the body of a stored clause.
  ['on(X)', 'X', ['a', 'b', 'c', 'd']], ['via(X)', 'X', ['a', 'b', 'c', 'd']], ['body(X)', 'X', ['a', 'b', 'c', 'd']],
  ['open(1, 2)', 'x', ['x']], ['open(1, 1)', 'x', []],
  ['cond(X), ( var(X) -> Y = free ; Y = X )', 'Y', ['2', 'free']],                                     // decided conditions do not count
  ['freeze(X, X \\== 5), cut(X)', 'X', ['none']], ['freeze(R, R == none), rest(X, R)', 'X-R', ['1-none']], // values from shift/1, in front of the cut
  ['got(X)', 'X', ['1', '2', '3', '1-one', '2-two', '3-three']],                                       // a goal that the match of retract/1 wakes
  ['text(X)', 'X', ['a', 'ax', 'axx', 'axxx']],
];

test('goals that wait in front of tables, inside of them, and woken by their rows', () => {
  const program = PROGRAM + CASES.map(([goal, show], i) => `question(${i}, ${show}, ( ${goal} )).\n`).join('');
  for (const way of ways) { const { rows } = run(program, way); CASES.forEach(([goal, , want], i) => assert.deepEqual(sorted(rows.get(String(i))!), sorted(want), `${goal} ${JSON.stringify(way)}`)); }
});

test('an answer that holds only under a condition is refused, and names it', () => {
  const { rows } = run(`${PROGRAM}question(1, X-Y, open(X, Y)).   question(2, Y, ( open(1, Y), Y = 2 )).   question(3, X, late(X)).\n`, {});
  assert.deepEqual([...rows.values()].map(x => x.map(t => t.replace(/\b_\w+/g, '_'))), [['conditional_answer(open(_,_),dif(_,_))'], ['conditional_answer(open(1,_),dif(1,_))'], ['a', 'b']]);
});

test('a goal that waits for a table has the goals of its variables in the store', () => {
  const compiled = prolog.open(`:- table p/1.
    p(X) :- dif(X, Y), freeze(Y, Y \\== X), p(Z), look, e(Z, X), Y = d.   p(a).   e(a, b). e(b, c). e(c, d). e(d, a).   look :- write(x).${ASK}question(1, X, p(X)).`, { compile: { ...small, storeBytes: 1 << 18 } }).compile('ask(K, L)');
  optimize(compiled);
  const e = engines.wasm(compiled.program, compiled.at.end), looks: Tables[] = [];
  const all = [...solutions(compiled, e, () => { looks.push(tablesOf(compiled, e)); })];
  assert.equal(all.length, 1);
  assert(looks.length >= 3 && looks.every(l => l.tables[0].waiting === 1 && l.tables[0].records === 2), JSON.stringify(looks.map(l => l.tables)));
  assert.deepEqual(sorted(tablesOf(compiled, e).tables[0].rows), ['a', 'b', 'c']);
});

test('a condition in front of the goals of a tabled clause has the rows of a test behind them', () => {
  const next = numbers(11), pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)], questions: string[] = [];
  const text = Array.from({ length: 24 }, (_, i) => {
    const n = 3 + i % 4, edges = Array.from({ length: n * n }, (_, k) => [Math.floor(k / n), k % n]).filter(() => next() < .4), [a, b] = [pick(['X', 'Y', 'Z']), pick(['X', 'Y', 'Z', '1'])], c = pick([1, 2]);
    const [wait, check] = pick([[`dif(${a}, ${b})`, `${a} \\== ${b}`], [`dif(f(${a}, ${c}), f(${c}, ${b}))`, `f(${a}, ${c}) \\== f(${c}, ${b})`], [`freeze(${a}, ${a} =\\= ${c})`, `${a} =\\= ${c}`], [`freeze(X, freeze(Y, X + Y =\\= ${n}))`, `X + Y =\\= ${n}`], [`when(ground(X-Z), e${i}(Z, X))`, `e${i}(Z, X)`]]);
    const goals = pick([(p: string) => [`${p}(X, Z)`, `e${i}(Z, Y)`], (p: string) => [`e${i}(X, Z)`, `${p}(Z, Y)`], (p: string) => [`${p}(X, Z)`, `${p}(Z, Y)`]]), head = ['X, Y'];
    questions.push(`question(${i}, w, S) :- S = ( findall(X-Y, w${i}(X, Y), L), msort(L, M), findall(X-Y, t${i}(X, Y), K), msort(K, M) ).`);
    const at = (p: string, k: number, x: string) => { const g = goals(p); g.splice(k, 0, x); return g.join(', '); };
    return `:- table w${i}/2, t${i}/2.\n${edges.map(e => `e${i}(${e}).`).join(' ')} e${i}(0, 1).\nw${i}(${head}) :- ${at(`w${i}`, i % 2, wait)}.\nw${i}(X, Y) :- e${i}(X, Y).\nt${i}(${head}) :- ${at(`t${i}`, 2, check)}.\nt${i}(X, Y) :- e${i}(X, Y).\n`;
  }).join('');
  for (const way of [ways[0], ways[3]]) { const { rows } = run(`${text}${questions.join('\n')}\n`, way); assert.deepEqual([...rows.values()], questions.map(() => ['w'])); }
});
