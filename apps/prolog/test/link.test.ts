// What is compiled, what a program may define, and calls to predicates that do not exist.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, compile, SourceError } from '../src/index.ts';
import type { Clause } from '../src/index.ts';
import { keyOf, refusal } from '../src/clauses.ts';
import { SUMMARIES } from '../src/library.ts';
import { link } from '../src/link.ts';
import { library, read, small, solve } from './solve.ts';

const goals = (text: string) => read(`goal :- ${text}.`).clauses[0].body;
const linked = (text: string, goal: string, library: Clause[] = []) => { const { clauses, dynamic } = read(text); return link(clauses, goals(goal), { dynamic, library }); };

test('only what the query can reach is linked, in the order in which it is reached', () => {
  const text = 'a(X) :- b(X), ( c(X) ; \\+ d(X) ).\nb(1).\nc(2).\nd(X) :- a(X).\ne(X) :- a(X).\nf.';
  const { predicates, unknown, query } = linked(text, 'a(X), b(_)');
  assert.deepEqual([...predicates.keys()], ['$query/1', 'a/1', 'b/1', '$or1/1', '$or2/1', 'c/1', 'd/1']);
  assert.deepEqual([unknown.size, query.map(v => v.name).join()], [0, 'X']);
  assert.deepEqual([...linked(text, 'f').predicates.keys()], ['$query/0', 'f/0']);
});

test('a call to a predicate that does not exist ends the run with its error, after the answers in front of it', () => {
  const text = 'p(1).\np(X) :- q(X, 2).\np(3).';
  assert.deepEqual([...linked(text, 'p(X), r').unknown], ['r/0', 'q/2']);
  for (const engine of ['mid', 'wasm', 'native']) for (const optimized of [false, true])
    assert.equal(solve(text, 'p(X)', { engine, optimized }), 'X = 1 ; error error(existence_error(procedure,q/2),_0)');
  assert.equal(solve(text, 'p(X), nosuch, p(Y)'), 'error error(existence_error(procedure,nosuch/0),_0)');
  assert.equal(solve(text, 'X = 1 ; nosuch'), 'X = 1 ; error error(existence_error(procedure,nosuch/0),_0)');
  assert.equal(solve(text, 'fail, nosuch'), 'no');
});

test('a goal that is a term can reach the predicates whose names occur in terms, with every number of arguments', () => {
  const text = 'p(q).\np(X) :- X = r(1).\nq.\nq(_).\nq(_, _) :- s.\nr(_).\ns.\nt.\nu(t).\nv(X) :- X.';
  const own = (goal: string) => { const { predicates, callable } = linked(text, goal, library); return [[...predicates.keys()].filter(k => /^[a-z]\//.test(k)), [...callable]].map(x => x.sort().join(' ')); };
  assert.deepEqual(own('p(X)'), ['p/1', '']);
  assert.deepEqual(own('p(X), call(X)'), ['p/1 q/0 q/1 q/2 r/1 s/0', '$none/1 call/1 q/0 q/1 q/2 r/1']);
  assert.deepEqual(own('v(w)'), ['v/1', '$none/1 call/1']);
  assert.deepEqual(own('v(true), X = (v ; u)'), ['t/0 u/1 v/1', '$none/1 call/1 t/0 true/0 u/1 v/1']);
});

test('the library is complete, and calls nothing that a program can define', () => {
  const heads = new Set(library.map(c => keyOf(c.head))), syntax = [',/2', ';/2', '->/2', '!/0'];
  assert.deepEqual([...heads].filter(k => !k.startsWith('$')).sort(), Object.keys(SUMMARIES).filter(k => !syntax.includes(k)).sort());
  for (const { body } of library) for (const g of body) assert.ok(refusal(keyOf(g)), keyOf(g));
});

test('a dynamic predicate without clauses fails', () => {
  assert.equal(solve(':- dynamic(q/1).\np(X) :- q(X).\np(3).', 'p(X)'), 'X = 3');
  assert.equal(solve(':- dynamic(q/1).\np(X) :- G = q(X), G.\np(3).', 'p(X)'), 'X = 3');
  assert.throws(() => compile([], goals('true'), { ...small, dynamic: ['is/2'] }), /is\/2: is built in/);
});

test('what a program cannot define or call is refused with its place', () => {
  const at = { line: 7, column: 3 }, place = (message: RegExp) => (e: unknown) => e instanceof SourceError && e.at === at && message.test(e.message);
  for (const [text, message] of [
    ['(a , b).', /line 7, column 3: ,\/2: is built in/], ['(a ; b).', /built in/], ['(a -> b).', /built in/], ["':-'(1, 2, 3) :- a.\n!.", /!\/0: is built in/],
    ['X = X.', /=\/2: is built in/], ['true.', /built in/], ['X < Y :- X = Y.', /built in/], ['once(_).', /built in/], ['call(_, _).', /call\/2: is built in/], ['throw(_).', /built in/],
    ["'$run'(_).", /belong to the compiler/], ["p :- '$cut'(5).", /\$cut\/1: names that begin with \$/], ["p(X) :- X is '$eval'(1) + 1.", /\$eval\/1: names/], ["p :- q ; \\+ once(( r, '$x' )).", /belong to the compiler/],
    ['p :- q, 1.', /a number cannot be a goal/], ['p :- ( q -> 1 ; true ).', /a number cannot be a goal/],
  ] as [string, RegExp][]) assert.throws(() => check(read(text).clauses.map(c => ({ ...c, at }))), place(message), text);
  for (const text of ["p('$cut'(1)).", 'append([], L, L).', 'call(1, 2, 3, 4, 5, 6, 7, 8, 9).', 'p :- \\+ 1.', 'true(1).']) check(read(text).clauses);
  assert.throws(() => check([{ head: { type: 'con', value: 1 }, body: [], at }]), place(/head of a clause/));
  assert.throws(() => compile([], goals('true, ( fail ; 1 )')), /a number cannot be a goal/);
  assert.equal(refusal(':-/1'), undefined);
});

test('what the compiler has no code for is refused with the place of its clause, if the query reaches it', () => {
  const at = { line: 7, column: 3 };
  for (const [text, message] of [
    ['p(X) :- X is foo(X).', /line 7, column 3: foo\/1 is not a function here/], ['p(X) :- X < a.', /a\/0 is not a function/],
    ['p(134217728).', /only 28-bit integers/], ['p(X) :- q(f(X, 0.5)).\nq(_).', /0\.5: only 28-bit integers/],
    [`p(X) :- X = f(${Array(256).fill('a')}).`, /f\/256: at most 255 arguments/], [`p([${Array(9000).fill('a')}]).`, /more than the heap test keeps free/],
  ] as [string, RegExp][]) {
    const clauses = read(text).clauses.map(c => ({ ...c, at }));
    assert.throws(() => compile(clauses, goals('p(_)'), small), (e: unknown) => e instanceof SourceError && e.at === at && message.test(e.message), text.slice(0, 40));
    compile(clauses, goals('true'), small);
  }
});
