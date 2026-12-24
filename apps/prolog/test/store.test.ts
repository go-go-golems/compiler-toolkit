// Clauses that change: what the predicates do, what a running call sees, when a clause is given back, and a store that is full.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answers, engines, prolog, solutions, writeq } from '../src/index.ts';
import type { OpenOptions, Options } from '../src/index.ts';
import { ask, CHECKS, large, small, stress } from './conform.ts';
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
const nameless = (s: string) => s.replace(/_\w+/g, '_').replace(/\s/g, '');
/** without the optimizer in the second run of `npm test`, where the checks make it slow */
const plain = CHECKS ? { plan: false } as const : {}, engine = CHECKS ? 'mid' : 'wasm', other = CHECKS ? 'mid' : 'native';
/** In the first run on Wasm and natively, with a collection at every call, which also overwrites what the store gives back. That takes the interpreter too long. */
const ways = [{ engine, ...plain, compile: CHECKS ? { ...large, heapTop: 'global', index: false } : stress }, { engine: other, ...plain, compile: CHECKS ? { ...large, shallow: false } : stress }] satisfies OpenOptions[];
/** the outcomes of the goals are these, in each way, and each time from one program */
const check = (program: string, rows: readonly (readonly [goal: string, want: string])[], same = (s: string) => s) => {
  for (const how of ways) for (const [i, { got }] of ask(program, rows.map(([goal]) => goal), how).entries()) assert.equal(same(got), same(rows[i][1]), `${rows[i][0]} ${how.engine} ${JSON.stringify(how.compile)}`);
};
const agree = (goals: string[]) => check(P, goals.map(goal => [goal, textbook(goal)]), nameless);
/** on Wasm also in the second run: the interpreter needs a minute for some of these loops */
const run = (program: string, goal: string, options: Options = {}, on: string = 'wasm') => { const c = prolog.open(program, { ...plain, compile: { ...large, ...options } }).compile(goal); return { c, e: engines[on](c.program, c.at.end) }; };

test('the predicates that change clauses, and their errors', () => {
  agree(['assertz(_)', 'assertz(4)', 'assertz((foo :- 4))', 'assertz((foo :- X, 4))', 'assertz((atom(_) :- true))', 'assertz(s(3))', 'assertz((_ :- foo))', 'assertz((4 :- foo))', 'assertz((foo :- X)), clause(foo, B)',
    'assertz((foo(X) :- X -> true ; Y)), clause(foo(A), B)', 'asserta(p(0)), all(L)', 'assertz(p(X)), p(foo), all(L)', 'assertz(new(1)), new(X)', 'new(X)', 'z', 'asserta([a]), [X]', 'assertz(p([1, 2|T])), p([1|Z])',
    'clause(X, B)', 'clause(4, B)', 'clause(p(_), 5)', 'clause(atom(_), B)', 'clause(s(_), B)', 'clause(p(X), B)', 'clause(p(X), true)', 'clause(p(X), fail)', 'clause(nope, B)', 'clause(r(X, Y), B)',
    'retract((x :- in_win(_)))', 'retract((atom(_) :- X))', 'retract(X)', 'retract(4)', 'retract(p(X)), X >= 2', 'retract(s(1))', 'retract((4 :- X))', 'retract((r(X, Y) :- B)), r(2, Z)', 'retract((r(9, _) :- B))',
    'retractall(p(_)), p(X)', 'retractall(new(_)), new(X)', 'retractall(s(1))', 'retractall(X)', 'retractall(p(2)), all(L)', 'dynamic(foo/3), foo(1, 2, 3)', 'dynamic(X)', 'dynamic(foo)', 'dynamic(foo/a)', 'dynamic(foo/_)', 'dynamic(atom/1)', 'dynamic((a1/1, b1/2)), a1(X)', 'dynamic([a1/1, b1/2]), b1(X, X)']);
  // where the textbook has no answer or another one, the standard decides
  check(P, [['clause(4, 5)', 'error type_error(callable,4)'], ['dynamic(s/1)', 'error permission_error(modify,static_procedure,s/1)'], ['dynamic(foo/(-1))', 'error domain_error(not_less_than_zero,-1)'],
    ['abolish(p/1), p(X)', 'error existence_error(procedure,p/1)'], ['abolish(p/1), assertz(p(7)), p(X)', 'X = 7'], ['p(X), abolish(p/1)', 'X = 1 ; X = 2 ; X = 3'], ['abolish(foo/2)', 'yes'], ['abolish(foo/_)', 'error instantiation_error'], ['abolish(foo)', 'error type_error(predicate_indicator,foo)'],
    ['abolish(foo(_))', 'error type_error(predicate_indicator,foo(_A))'], ['abolish(1/2)', 'error type_error(atom,1)'], ['abolish(foo/a)', 'error type_error(integer,a)'], ['abolish(abolish/1)', 'error permission_error(modify,static_procedure,abolish/1)'], ['abolish(foo/300)', 'error representation_error(max_arity)'],
    ['assertz((a, b))', 'error permission_error(modify,static_procedure,(\',\')/2)'], ['assertz((a :- (b, c), d)), clause(a, B)', 'B = ((b,c),d)']]);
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
]));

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
  for (const engine of CHECKS ? ['wasm'] : ['wasm', 'native']) {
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
  assert.deepEqual(ask(program, ['list(9000, L), catch(assertz(q(L)), error(E, _), true), L = [_|_], catch(q(_), error(F, _), true), L = [a|_]',
    'list(9000, L), catch(assertz(q(L)), error(E, _), true), catch(q(_), error(F, _), true), L = [X|_], X = 9000, M = E-F, throw(M)'], { ...plain, compile: options }).map(o => o.got), ['no', 'error resource_error(memory)-existence_error(procedure,q/1)']);
});

test('a large clause gets room in the heap before it is copied', () => {
  // After a collection the heap may grow to twice of what is left. One copy fits then, and the second one goes over the end if nobody asks.
  const program = `:- dynamic(p/1).  list(0, []) :- !.  list(N, [N|L]) :- M is N - 1, list(M, L).  make(N) :- list(N, L), assertz(p(L)).
    again(0).  again(N) :- N > 0, p([X|_]), X > 0, M is N - 1, again(M).`;
  const { c, e } = run(program, 'make(28000), list(30000, L0), again(60), p(L), L = [28000|_], L0 = [30000|_]', { heapBytes: 640 << 10, storeBytes: 1 << 20, envBytes: 1 << 20, collect: true });
  assert.equal(e.start(), 1);
  assert.ok(e.memory().getInt32(c.at.collections, true) >= 10);
  e.close();
});

test('a program that changes no clauses has no store, and a run begins with the clauses of the text', () => {
  const c = prolog.open(P, { ...plain, compile: small }).compile('p(X), r(X, Y)');
  assert.equal(c.at.readers, c.at.procs);
  assert.ok(!c.names.functions.some(name => /stored|clause/.test(name)));
  const { c: d, e } = run(P, 'next(X), all(L)');
  for (let i = 0; i < 3; i++) assert.equal(answers(d, e).length, 1);
  assert.deepEqual([contents(d, e).clauses, e.bench(5)], [6, 5]);
  const program = prolog.open(P, plain), one = program.query('p(X), retract(p(3))'), two = program.query('p(X)');
  assert.deepEqual([one.first()?.toString(), two.all().map(String).join()], ['X = 1', 'X = 1,X = 2,X = 3']);
  assert.throws(() => prolog.open(P, { compile: { storeBytes: 1 << 16 } }).compile(`assertz(p([${Array.from({ length: 40 }, (_, i) => i)}])), p(X)`) && prolog.open(`:- dynamic(q/1).\n${'q([1, 2, 3, 4, 5, 6, 7, 8]). '.repeat(900)}`, { compile: { storeBytes: 1 << 16 } }).compile('retract(q(X))'), /more than storeBytes/);
});

test('a run forgets the predicates that the last one made and named', () => {
  const make = "atom_concat(foo_, '1', N), G =.. [N, a], catch(( call(G), R = known ), error(R, _), true), assertz(G), H =.. [N, X], call(H)", missing = 'existence_error(procedure,foo_1/1)';
  const { c, e } = run(P, make), R = c.query.findIndex(v => v.name === 'R');
  for (let i = 0; i < 3; i++) assert.deepEqual(answers(c, e).map(values => writeq(values[R])), [missing], `run ${i + 1}`);
  e.close();
  // `together` puts the tables of names back between two questions, and what the store knows about each name. Machine code keeps the names
  const once = `N = foo_1, G = foo_1(a), R = ${missing}, H = foo_1(a), X = a`;
  check(P, [[make, once], [make, once], ["atom_concat(bar_, '1', N), G =.. [N, X], call(G)", 'error existence_error(procedure,bar_1/1)']]);
  const program = prolog.open(P, plain);
  assert.equal(program.query(make).all().length, 1);
  assert.throws(() => program.query("atom_concat(foo_, '1', N), G =.. [N, X], call(G)").all(), /existence_error.*foo_1/);
});

test('a clause with names that the run has made is read back, also after more names, at a collection at every call', () => {
  const program = `:- dynamic(name/2).  name(N, K) :- N < 0, atom_concat(minus_, x, K).
    all(L) :- findall(N-K, name(N, K), L).  make(0) :- !.  make(N) :- key(N, K), assertz(name(N, K)), M is N - 1, make(M).
    key(N, K) :- number_codes(N, C), atom_codes(A, C), atom_concat(a_name_that_is_longer_than_a_block_, A, K).
    right(0) :- !.  right(N) :- name(N, K), key(N, J), K == J, M is N - 1, right(M).`;
  check(program, [['make(30), right(30), key(77, _), retract(name(7, K)), \\+ name(7, _), key(7, K), name(-1, X)', 'K = a_name_that_is_longer_than_a_block_7, X = minus_x'],
    ["atom_concat(foo_, '1', N), assertz((bar(X) :- ( X = N ; X = f(N) ))), key(1, _), bar(Y)", 'N = foo_1, Y = foo_1 ; N = foo_1, Y = f(foo_1)'], ["atom_concat(foo_, '1', N), dynamic(N/1), G =.. [N, X], \\+ G, assertz((G :- X = b)), G", 'N = foo_1, G = foo_1(b), X = b']]);
});

test('a stored clause and the built-in predicates', () => {
  const program = `:- dynamic(p/1).  p(1).  p(2).  p(3).  all(L) :- findall(X, p(X), L).  :- dynamic(append/3).  append(a, b, c).
    :- dynamic(foo/1).  foo(X) :- X == 1, atom_length(abc, N), N @> 2, X =.. L, L = [_|_].`;
  const body = 'A==1,atom_length(abc,_A),_A@>2,A=.._B,_B=[_C|_D]';
  check(program, [
    // goals of the clause that would be code in line if it were compiled
    ['clause(foo(A), B)', `B = (${body})`], ['retract((foo(A) :- B)), \\+ foo(1)', `B = (${body})`], ['foo(1), retractall(p(0))', 'yes'], ['foo(2), retractall(p(0))', 'no'],
    ['assertz((g(X) :- X @< b, functor(X, N, 0), atom_length(N, 1))), g(a), clause(g(Y), B)', 'B = (Y@<b,functor(Y,_A,0),atom_length(_A,1))'],
    // one of the predicates that a program can define itself: this one does
    ['append(X, Y, Z), retract(append(X, Y, Z)), assertz(append(1)), \\+ append(_, _, _)', 'X = a, Y = b, Z = c'], ['assertz(member(1, 2))', 'error permission_error(modify,static_procedure,member/2)'],
    ['p(X), write(X), assertz(p(9)), fail ; all(L)', 'writes 123 ; L = [1,2,3,9,9,9]'], ['setof(X, p(X), L), retract(p(2)), bagof(X, p(X), M)', 'L = [1,2,3], M = [1,3]'], ['forall(p(X), retract(p(X))), all(L)', 'L = []'],
    ['p(X), copy_term(p(X), G), assertz(G), all(L)', 'X = 1, G = p(1), L = [1,2,3,1] ; X = 2, G = p(2), L = [1,2,3,1,2] ; X = 3, G = p(3), L = [1,2,3,1,2,3]']]);
  // A stored clause is the only place with these functions, so they are compiled for it. Without `retractall/1` this program would have no
  // store, and with `functor/3` or `=..` it would have all functions.
  check(':- dynamic(f/1).  f(max(1, 2)).  f(X) :- X is min(7, 4) + 1.', [['f(E), X is E, retractall(f(0))', 'E = max(1,2), X = 2 ; E = 5, X = 5']]);
});

for (const [engine, seed, count, options] of CHECKS ? [['mid', 1, 40, {}]] as const : [['wasm', 2, 80, { collect: 'stress' }], ['native', 3, 20, {}]] as const)
  test(`${count} random programs that change themselves on ${engine}`, () => {
    const { compared, answers, errors, skipped, waiting } = compareChanges(engine, seed, count, options);
    assert.ok(compared > .8 * count && answers > 1.5 * count && waiting > 0, JSON.stringify({ compared, answers, errors, skipped, waiting }));
  });
