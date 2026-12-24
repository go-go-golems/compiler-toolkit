// Clauses that change: what the predicates do, what a running call sees, when a clause is given back, and a store that is full.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answers, engines, prolog, solutions } from '../src/index.ts';
import type { OpenOptions, Options } from '../src/index.ts';
import { ask, large, small } from './conform.ts';
import { compareChanges } from './random.ts';
import { Index } from './reference.ts';
import { contents } from './store.ts';

const P = `:- dynamic(p/1).  :- dynamic(z/0).  :- dynamic(r/2).
  p(1).  p(2).  p(3).  s(1).  s(2).
  r(X, Y) :- X = 1, !, Y = one.  r(X, Y) :- ( X = 2 -> Y = two ; fail ).  r(_, other).
  m(1).  m(2).  m(3).  n(0, _).  n(N, G) :- N > 0, G, M is N - 1, n(M, G).
  all(L) :- findall(X, p(X), L).
  drain :- retract(p(X)), s(_), drain.  drain.
  next(N) :- retract(p(M)), !, N is M + 1, assertz(p(N)).`;
/** what the textbook's machine of Chapter 9 says, in the form of `ask` */
function textbook(goal: string): string {
  const { answers, end, error } = Index.solve(P, goal, { answers: 8 });
  return [...answers.length > 7 ? [...answers.slice(0, 6), '...'] : answers, ...end === 'error' ? [`error ${error!.replace(/^error\((.*), _\w*\)$/, '$1')}`] : []].join(' ; ') || 'no';
}
const plain = (s: string) => s.replace(/_\w+/g, '_').replace(/\s/g, '');
const ways = [{}, { engine: 'native' }, { plan: false, compile: { ...small, heapTop: 'global', index: false } }, { plan: false, compile: { ...small, shallow: false } }] satisfies OpenOptions[];
/** on the interpreter, and in turns in four other ways. `collect`: 'stress' also overwrites what the store gives back */
const agree = (goals: string[], collect: Options['collect'] = true) => goals.forEach((goal, i) => { const want = plain(textbook(goal)); for (const how of [{ engine: 'mid', plan: false, compile: { ...small, collect } }, ways[i % 4]] satisfies OpenOptions[]) assert.equal(plain(ask(P, goal, how).got), want, `${goal} ${JSON.stringify(how)}`); });
const run = (program: string, goal: string, options: Options = {}, engine = 'wasm') => { const c = prolog.open(program, { compile: { ...large, ...options } }).compile(goal); return { c, e: engines[engine](c.program, c.at.end) }; };

test('the predicates that change clauses, and their errors', () => {
  agree(['assertz(_)', 'assertz(4)', 'assertz((foo :- 4))', 'assertz((foo :- X, 4))', 'assertz((atom(_) :- true))', 'assertz(s(3))', 'assertz((_ :- foo))', 'assertz((4 :- foo))', 'assertz((foo :- X)), clause(foo, B)',
    'assertz((foo(X) :- X -> true ; Y)), clause(foo(A), B)', 'asserta(p(0)), all(L)', 'assertz(p(X)), p(foo), all(L)', 'assertz(new(1)), new(X)', 'new(X)', 'z', 'asserta([a]), [X]', 'assertz(p([1, 2|T])), p([1|Z])',
    'clause(X, B)', 'clause(4, B)', 'clause(p(_), 5)', 'clause(atom(_), B)', 'clause(s(_), B)', 'clause(p(X), B)', 'clause(p(X), true)', 'clause(p(X), fail)', 'clause(nope, B)', 'clause(r(X, Y), B)',
    'retract((x :- in_win(_)))', 'retract((atom(_) :- X))', 'retract(X)', 'retract(4)', 'retract(p(X)), X >= 2', 'retract(s(1))', 'retract((4 :- X))', 'retract((r(X, Y) :- B)), r(2, Z)', 'retract((r(9, _) :- B))',
    'retractall(p(_)), p(X)', 'retractall(new(_)), new(X)', 'retractall(s(1))', 'retractall(X)', 'retractall(p(2)), all(L)', 'dynamic(foo/3), foo(1, 2, 3)', 'dynamic(X)', 'dynamic(foo)', 'dynamic(foo/a)', 'dynamic(foo/_)', 'dynamic(atom/1)', 'dynamic((a1/1, b1/2)), a1(X)', 'dynamic([a1/1, b1/2]), b1(X, X)']);
  // where the textbook has no answer or another one, the standard decides
  for (const [goal, want] of [['clause(4, 5)', 'error type_error(callable,4)'], ['dynamic(s/1)', 'error permission_error(modify,static_procedure,s/1)'], ['dynamic(foo/(-1))', 'error domain_error(not_less_than_zero,-1)'],
    ['abolish(p/1), p(X)', 'error existence_error(procedure,p/1)'], ['abolish(p/1), assertz(p(7)), p(X)', 'X = 7'], ['p(X), abolish(p/1)', 'X = 1 ; X = 2 ; X = 3'], ['abolish(foo/2)', 'yes'], ['abolish(foo/_)', 'error instantiation_error'], ['abolish(foo)', 'error type_error(predicate_indicator,foo)'],
    ['abolish(foo(_))', 'error type_error(predicate_indicator,foo(_A))'], ['abolish(1/2)', 'error type_error(atom,1)'], ['abolish(foo/a)', 'error type_error(integer,a)'], ['abolish(abolish/1)', 'error permission_error(modify,static_procedure,abolish/1)'], ['abolish(foo/300)', 'error representation_error(max_arity)'],
    ['assertz((a, b))', 'error permission_error(modify,static_procedure,(\',\')/2)'], ['assertz((a :- (b, c), d)), clause(a, B)', 'B = ((b,c),d)']]) assert.equal(ask(P, goal).got, want, goal);
});

test('a stored body has its control constructs, and a cut in it ends its own predicate', () => agree(['r(1, Y)', 'r(2, Y)', 'r(X, Y)', 'm(X), r(X, Y)', 'assertz((p(7) :- !)), assertz(p(8)), all(L)', 'assertz((c(X) :- X = 1, !)), assertz(c(2)), findall(Y, c(Y), L)',
  'assertz((d(X) :- ( X = 1, ! ; X = 2 ))), assertz(d(3)), m(Z), d(X)', 'assertz((d(X) :- \\+ !, X = 1)), assertz(d(3)), d(X)', 'assertz((d(X) :- m(X), call(!))), assertz(d(3)), d(X)', 'assertz((d(X) :- ( m(X), X > 1 -> true ; X = 9 ))), d(X)',
  'assertz((d(X) :- catch(( m(X), X > 2, throw(e(X)) ), e(Y), ( X = Y, ! )))), assertz(d(4)), d(X)', 'G = ( m(X), ! ), assertz((d(X) :- G)), assertz(d(X)), d(Y)', 'assertz((d :- nosuch(1))), d', 'assertz((d(X) :- X)), d(m(Y))', 'assertz((d(X) :- X)), d(!)', 'assertz((d(X) :- X)), d(_)', 'assertz((len([], 0))), assertz((len([_|T], N) :- len(T, M), N is M + 1)), len([a, b, c], N)']));

test('a call sees the clauses that were there when it began, whatever happens around it', () => agree([
  'p(X), assertz(p(9))', 'p(X), asserta(p(9)), X > 1', 'p(X), retract(p(3))', 'p(X), retractall(p(_))', 'p(X), retract(p(X)), all(L)', 'retract(p(X)), retract(p(2))', 'retract(p(X)), retract(p(X))', 'retract(p(X)), assertz(p(X)), X > 2, all(L)',
  // on the way back, retract/1 finds that its last clause has gone, and only its own reader has kept it
  'retract(p(X)), retract(p(3)), fail ; assertz(p(4)), assertz(p(5)), all(L)', 'retract(p(X)), retractall(p(_)), fail ; assertz(p(4)), assertz(p(5)), all(L)',
  // one feature inside the other, with several answers on both sides
  'findall(X, retract(p(X)), L), all(M)', 'findall(X-Y, ( p(X), retract(p(Y)), assertz(p(Y)) ), L), all(M)', 'findall(L, ( retract(p(X)), all(L) ), M)', 'm(X), findall(Y, ( retract(p(Y)), Y > X, ! ), L), all(M)',
  'catch(( m(X), assertz(p(X)), X = 2, throw(e) ), e, all(L))', 'catch(( p(X), assertz(p(X)), X = 3, throw(e) ), e, retract(p(Y)))', 'p(X), catch(( retract(p(Y)), Y = 3, throw(e(Y)) ), e(Z), all(L))', 'findall(X, catch(( p(X), retractall(p(_)), X > 1, throw(e) ), e, p(X)), L)',
  'p(X), p(Y), retract(p(Y)), all(L)', 'p(X), \\+ ( p(Y), retract(p(Y)), fail ), assertz(p(X)), all(L)', 'once(p(X)), retract(p(X)), all(L)', 'p(X), ( retract(p(X)), ! ; true ), all(L)', 'p(X), clause(p(Y), true), retract(p(X)), Y >= X',
  'drain, all(L)', 'drain, assertz(p(1)), asserta(p(0)), all(L)', 'findall(X, ( p(X), once(drain), assertz(p(X)) ), L), all(M)', 'next(X), next(Y), all(L)', 'n(5, \\+ \\+ next(_)), all(L)', 'p(X), n(3, \\+ \\+ next(_)), all(L)',
], 'stress'));

test('no clause is kept longer than a call can read it', () => {
  const { c, e } = run(`${P}\n go(1) :- p(_), assertz(p(4)), retract(p(2)).  go(2) :- !, n(50, ( assertz(p(5)), retract(p(5)) )).  go(3) :- retractall(p(_)).  go(4).`, 'once(m(_)), go(X)');
  const seen = [];
  for (const [x] of solutions(c, e)) seen.push([x, contents(c, e)]);
  const [first, second] = seen.map(([, s]) => s as ReturnType<typeof contents>);
  assert.deepEqual([first.waiting, first.readers], [1, 1], 'the call p(_) can come back for p(2)');
  assert.deepEqual([second.waiting, second.readers], [0, 0]);
  e.close();
  // the call p(_) has been cut off, and other choice points stand where its own was
  const { c: c2, e: e2 } = run(P, 'once(p(_)), m(_), m(_), m(_), retract(p(1)), retract(p(2)), retract(p(3))');
  assert.equal(e2.start(), 1);
  assert.deepEqual(contents(c2, e2), { clauses: 3, waiting: 0, readers: 0, used: contents(c2, e2).used });
  e2.close();
});

test('a loop that changes a clause needs the same memory at every step, also inside of a call that stays open', () => {
  for (const goal of ['n(20000, \\+ \\+ next(_))', 'r(3, _), n(20000, \\+ \\+ next(_))', 's(X), n(20000, \\+ \\+ next(_))', 'p(X), n(20000, \\+ \\+ next(_))', 'n(20000, ( assertz(big(X, [1, 2, 3])), assertz(p(7)), retract(big(_, _)), retract(p(7)) ))']) {
    const { c, e } = run(P, goal, { storeBytes: 1 << 16, collect: true });
    assert.equal(e.start(), 1, goal);
    const { clauses, used } = contents(c, e);
    assert.ok(clauses < 10 && used < 1500, `${goal}: ${clauses} clauses, ${used} bytes`);
    e.close();
  }
});

test('a full store is an error that a program can catch, and nothing is half added', () => {
  const program = `:- dynamic(p/1).  :- dynamic(k/1).  k(0).
    fill(N) :- assertz(p(N)), M is N + 1, fill(M).
    list(0, []) :- !.  list(N, [N|L]) :- M is N - 1, list(M, L).
    count(N) :- p(_), retract(k(M)), K is M + 1, assertz(k(K)), fail.  count(N) :- retract(k(N)).
    last(X, X, []) :- !.  last(_, X, [Y|L]) :- last(Y, X, L).`;
  const options = { storeBytes: 1 << 16, collect: true };
  for (const engine of ['mid', 'wasm', 'native']) {
    const { c, e } = run(program, 'catch(fill(1), error(E, _), true), ( X = 1 ; retractall(p(_)), list(5000, L), assertz(p(L)), X = 2 ; catch(assertz(p(L)), error(resource_error(R), _), X = 3) ; list(8000, L), catch(assertz(q(L)), error(resource_error(R), _), ( X = 4 )), catch(q(_), error(F, _), true) )', options, engine);
    let used = 0;
    for (const values of solutions(c, e)) {
      const s = contents(c, e), x = values[c.query.findIndex(v => v.name === 'X')];
      if (used === 0) assert.ok(s.clauses > 1000 && s.used > 65000, JSON.stringify(s));           // full, with small clauses
      used = s.used;
      if (x.type === 'con' && x.value === 2) assert.ok(s.clauses === 2 && s.used > 40000, JSON.stringify(s));          // their memory is one block again
    }
    assert.ok(used > 40000);
    e.close();
  }
  assert.equal(ask(program, 'list(9000, L), catch(assertz(q(L)), error(E, _), true), L = [_|_], catch(q(_), error(F, _), true), L = [a|_]', { compile: options }).got, 'no');
  assert.equal(ask(program, 'list(9000, L), catch(assertz(q(L)), error(E, _), true), catch(q(_), error(F, _), true), L = [X|_], X = 9000, M = E-F, throw(M)', { compile: options }).got, 'error resource_error(memory)-existence_error(procedure,q/1)');
});

test('a large clause gets room in the heap before it is copied', () => {
  const program = `:- dynamic(p/1).  list(0, []) :- !.  list(N, [N|L]) :- M is N - 1, list(M, L).
    again(0).  again(N) :- N > 0, p([X|_]), X > 0, M is N - 1, again(M).`;
  const { c, e } = run(program, 'list(30000, L0), assertz(p(L0)), again(60), p(L), L = L0', { heapBytes: 640 << 10, storeBytes: 1 << 20, envBytes: 1 << 20, collect: true });
  assert.equal(e.start(), 1);
  assert.ok(e.memory().getInt32(c.at.collections, true) >= 10);
  e.close();
});

test('a program that changes no clauses has no store, and a run begins with the clauses of the text', () => {
  const c = prolog.open(P, { compile: small }).compile('p(X), r(X, Y)');
  assert.equal(c.at.readers, c.at.procs);
  assert.ok(!c.names.functions.some(name => /stored|clause/.test(name)));
  const { c: d, e } = run(P, 'next(X), all(L)');
  for (let i = 0; i < 3; i++) assert.equal(answers(d, e).length, 1);
  assert.deepEqual([contents(d, e).clauses, e.bench(5)], [6, 5]);
  const program = prolog.open(P), one = program.query('p(X), retract(p(3))'), two = program.query('p(X)');
  assert.deepEqual([one.first()?.toString(), two.all().map(String).join()], ['X = 1', 'X = 1,X = 2,X = 3']);
  assert.throws(() => prolog.open(P, { compile: { storeBytes: 1 << 16 } }).compile(`assertz(p([${Array.from({ length: 40 }, (_, i) => i)}])), p(X)`) && prolog.open(`:- dynamic(q/1).\n${'q([1, 2, 3, 4, 5, 6, 7, 8]). '.repeat(900)}`, { compile: { storeBytes: 1 << 16 } }).compile('retract(q(X))'), /more than storeBytes/);
});

for (const [engine, seed, count] of [['mid', 1, 100], ['wasm', 2, 20], ['native', 3, 20]] as const)
  test(`${count} random programs that change themselves on ${engine}`, () => {
    const { compared, answers, errors, skipped, waiting } = compareChanges(engine, seed, count);
    assert.ok(compared > .8 * count && answers > 1.5 * count && waiting > 0, JSON.stringify({ compared, answers, errors, skipped, waiting }));
  });
