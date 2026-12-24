// What is compiled, what a program may define, and calls to predicates that do not exist.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check as refuse, compile, prolog, readProgram, SourceError } from '../src/index.ts';
import { cmp, con, variable } from '../src/cells.ts';
import type { Clause, Term } from '../src/cells.ts';
import { args, keyOf, refusal } from '../src/clauses.ts';
import { LATE, SUMMARIES } from '../src/library.ts';
import { library, link, split } from '../src/link.ts';
import { ask, check, CHECKS, small } from './conform.ts';

const goals = (text: string) => readProgram(`goal :- ${text}.`).clauses[0].body;
const linked = (text: string, goal: string) => link(readProgram(text).clauses, goals(goal));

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
  for (const engine of ['mid', 'wasm', 'native'] as const) assert.equal(ask(text, 'p(X)', { engine, plan: CHECKS ? false : undefined }).got, 'X = 1 ; error existence_error(procedure,q/2)');
  for (const [goal, want] of [['p(X), nosuch, p(Y)', 'error existence_error(procedure,nosuch/0)'], ['X = 1 ; nosuch', 'X = 1 ; error existence_error(procedure,nosuch/0)'], ['fail, nosuch', 'no']]) assert.equal(ask(text, goal).got, want);
});

test('a goal that is a term can reach the predicates whose names occur in terms, with every number of arguments', () => {
  const text = 'p(q).\np(X) :- X = r(1).\nq.\nq(_).\nq(_, _) :- s.\nr(_).\ns.\nt.\nu(t).\nv(X) :- X.';
  const own = (goal: string) => { const { predicates, callable } = linked(text, goal); return [[...predicates.keys()].filter(k => /^[a-z]\//.test(k)), [...callable]].map(x => x.sort().join(' ')); };
  assert.deepEqual(own('p(X)'), ['p/1', '']);
  // callable/1 is there because the library has the term type_error(callable, _).
  assert.deepEqual(own('p(X), call(X)'), ['p/1 q/0 q/1 q/2 r/1 s/0', '$none/1 call/1 callable/1 q/0 q/1 q/2 r/1']);
  assert.deepEqual(own('v(w)'), ['v/1', '$none/1 call/1 callable/1']);
  assert.deepEqual(own('v(true), X = (v ; u)'), ['t/0 u/1 v/1', '$none/1 call/1 callable/1 t/0 true/0 u/1 v/1']);
});

test('a program that makes names and calls terms can reach every predicate, but those that cost all others something only if it has their names', () => {
  const text = 'p(X) :- atom_codes(A, "p"), X = A.\nq(G) :- call(G, 1).\nr(_).\ns.', all = [...library().map(c => keyOf(c.head)).filter(k => !k.startsWith('$') && !LATE.has(split(k).name)), 'p/1', 'q/1', 'r/1', 's/0'];
  assert.equal(linked(text, 'p(X)').callable.size, 0);
  assert.ok(!linked(text, 'q(a)').callable.has('r/1'));
  for (const goal of ['p(X), q(X)', 'q(X), p(X)']) assert.deepEqual([...linked(text, goal).callable].filter(k => !k.startsWith('$')).sort(), [...new Set(all)].sort());
  const { callable } = linked(text + '\nt(dif).\nwhen(_).', 'p(X), q(X), t(Y)');
  assert.deepEqual(['dif/2', 'freeze/2', 'when/1', 'when/2', '$wake/1'].map(k => callable.has(k)), [true, false, true, true, false]);
  check([["atom_codes(A, [0'w, 0'o, 0'r, 0'd]), call(A, X, 2)", 'A = word, X = bob'], ['atom_chars(A, [n, o]), call(A, 1)', 'error existence_error(procedure,no/1)']], 'word(tea, 1). word(bob, 2).');
});

test('the library can be looked at', () => {
  assert.deepEqual(prolog.library.get('call/2'), { summary: 'Run a goal with one more argument.', replaceable: false });
  assert.equal(prolog.library.get('append/3')!.replaceable, true);
  assert.deepEqual(['is/2', 'once/1', ';/2', '$goal/2', 'append/3'].map(k => prolog.library.has(k)), [true, true, true, false, true]);
});

test('the library is complete, and calls nothing that a program can define', () => {
  const heads = new Set(library().map(c => keyOf(c.head))), syntax = [',/2', ';/2', '->/2', '!/0'];
  assert.deepEqual([...heads].filter(k => !k.startsWith('$')).sort(), Object.keys(SUMMARIES).filter(k => !syntax.includes(k)).sort());
  const inside = (g: Term): Term[] => ['->/2', ';/2', ',/2', '\\+/1', 'call/1'].includes(keyOf(g)) ? args(g).flatMap(inside) : [g];
  for (const { head, body } of library()) for (const g of body.flatMap(inside)) assert.ok(g.type === 'var' || refusal(keyOf(g)) || keyOf(g) === keyOf(head), `${keyOf(head)} calls ${keyOf(g)}`);
});

test('a dynamic predicate without clauses fails', () => {
  for (const goal of ['q(X)', 'G = q(X), G']) assert.equal(ask(`:- dynamic(q/1).\np(X) :- ${goal}.\np(3).`, 'p(X)').got, 'X = 3');
  assert.throws(() => compile([], goals('true'), { ...small, dynamic: ['is/2'] }), /is\/2: is built in/);
});

test('what a program cannot define or call is refused with its place', () => {
  const at = { line: 7, column: 3 }, place = (message: RegExp) => (e: unknown) => e instanceof SourceError && e.at === at && message.test(e.message);
  for (const [text, message] of [
    ['(a , b).', /line 7, column 3: ,\/2: is built in/], ['(a ; b).', /built in/], ['(a -> b).', /built in/], ["':-'(1, 2, 3) :- a.\n!.", /!\/0: is built in/],
    ['X = X.', /=\/2: is built in/], ['true.', /built in/], ['X < Y :- X = Y.', /built in/], ['once(_).', /built in/], ['call(_, _).', /call\/2: is built in/], ['throw(_).', /built in/],
    ["'$run'(_).", /belong to the compiler/], ["p :- '$cut'(5).", /\$cut\/1: names that begin with \$/], ["p(X) :- X is '$eval'(1) + 1.", /\$eval\/1: names/], ["p :- q ; \\+ once(( r, '$x' )).", /belong to the compiler/],
    ['p :- q, 1.', /a number cannot be a goal/], ['p :- ( q -> 1 ; true ).', /a number cannot be a goal/],
  ] as [string, RegExp][]) assert.throws(() => refuse(readProgram(text).clauses.map(c => ({ ...c, at }))), place(message), text);
  for (const text of ["p('$cut'(1)).", 'append([], L, L).', 'call(1, 2, 3, 4, 5, 6, 7, 8, 9).', 'p :- \\+ 1.', 'true(1).']) refuse(readProgram(text).clauses);
  assert.throws(() => refuse([{ head: { type: 'con', value: 1 }, body: [], at }]), place(/head of a clause/));
  assert.throws(() => compile([], goals('true, ( fail ; 1 )')), /a number cannot be a goal/);
  assert.equal(refusal(':-/1'), undefined);
});

test('what the compiler has no code for is refused with the place of its clause, if the query reaches it', () => {
  const at = { line: 7, column: 3 };
  const X = variable('X'), body = (g: Term) => ({ head: cmp('p', X), body: [g], at }), many = (n: number) => Array.from({ length: n }, () => con('a'));
  for (const [clause, message] of [
    [{ head: cmp('p', con(134217728)), body: [], at }, /line 7, column 3: .*only 28-bit integers/], [body(cmp('=', X, cmp('f', X, con(.5)))), /0\.5: only 28-bit integers/],
    [body(cmp('=', X, cmp('f', ...many(256)))), /f\/256: at most 255 arguments/], [body(cmp('=', X, many(9000).reduce<Term>((t, x) => cmp('.', x, t), con('[]')))), /more than the heap test keeps free/],
  ] as [Clause, RegExp][]) {
    assert.throws(() => compile([clause], goals('p(_)'), small), (e: unknown) => e instanceof SourceError && e.at === at && message.test(e.message), String(message));
    compile([clause], goals('true'), small);
  }
});
