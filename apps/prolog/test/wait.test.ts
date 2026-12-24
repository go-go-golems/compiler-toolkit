// Goals that wait for the value of a variable: freeze/2, dif/2, when/2 and frozen/2.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answers, engines, prolog } from '../src/index.ts';
import type { Options } from '../src/index.ts';
import { watched } from './collector.ts';
import type { Seen } from './collector.ts';
import { ask, CHECKS, how, large, questions, small } from './conform.ts';
import { compareWaiting, numbers } from './waiting.ts';

const PROGRAM = `
step(N, X) :- X is N + 1, !, note(N, X).
step(N, N).
note(_, _).
constant(_, 1) :- !.
constant(_, _).
structure(f(1), _) :- !.
structure(_, _).
list(_, [_|_]) :- !.
list(_, _).
twice(X, X) :- !.
twice(_, _).
behind(X, Y) :- note(X, Y), Y = 1, !, note(Y, X).
behind(X, _) :- note(X, X).
last(X, Y) :- note(X, Y), Y = 1.
last(_, 2).
three(X, Y, Z, R) :- X = 1, Y = 2, Z = 3, !, R = all(X, Y, Z).
three(_, _, _, none).
kept(X, R) :- note(X, R), X = 1, A = f(X, B), B = 2, note(A, B), R = [A, B, X], !, note(A, B).
kept(_, none).
p(1). p(2). p(3).
q(a, 1). q(b, 2). q(X, 3) :- p(X).
nat(N, [N|L]) :- freeze(L, ( M is N + 1, nat(M, L) )).
take(0, _) :- !.
take(N, [_|L]) :- M is N - 1, take(M, L).
total(L, S, T) :- freeze(L, sum(L, S, T)).
sum([], S, S).
sum([X|L], S, T) :- R is S + X, total(L, R, T).
apart([]).
apart([X|L]) :- differ(L, X), apart(L).
differ([], _).
differ([Y|L], X) :- dif(X, Y), differ(L, X).
each([]).
each([X|L]) :- p(X), each(L).
`;
const { check } = questions(PROGRAM);

test('a goal runs as soon as its variable has a value, and in front of the next cut', check([
  ['freeze(X, X =\\= 5), step(4, X)', 'X = 4'],
  ['step(4, X)', 'X = 5'],
  ['freeze(X, Y = f(X)), X = 1', 'X = 1, Y = f(1)'],
  ['X = 1, freeze(X, Y = f(X))', 'X = 1, Y = f(1)'],
  ['freeze(X, X \\== 1), constant(a, X)', 'freeze(X,X\\==1)'],
  ['freeze(X, X \\== f(1)), structure(X, a)', 'freeze(X,X\\==f(1))'],
  ['freeze(X, X \\== 1), structure(f(X), a)', 'freeze(X,X\\==1)'],
  ['freeze(X, atom(X)), list(a, X)', 'freeze(X,atom(X))'],
  ['freeze(X, X \\== 1), twice(X, 1)', 'freeze(X,X\\==1)'],
  ['freeze(X, X \\== 1), behind(a, X)', 'freeze(X,X\\==1)'],
  ['freeze(X, X \\== 1), last(a, X)', 'X = 2'],
  ['freeze(X, fail), ( unify_with_occurs_check(X, 1), ! ; true )', 'freeze(X,fail)'],
  ['freeze(L, L \\== [1]), ( findall(Y, Y = 1, L), ! ; true )', 'freeze(L,L\\==[1])'],
  ['freeze(X, X \\== 1), catch(throw(f(1)), f(X), true)', 'error f(1)'],                      // the catcher does not take this term
  ['freeze(X, X \\== f), ( functor(f(1), X, N), ! ; true )', 'freeze(X,X\\==f)'],
]));

test('in the condition of -> and inside of \\+, the goals belong to the condition', check([
  ['freeze(X, fail), ( X = 1 -> Y = a ; Y = b )', 'Y = b, freeze(X,fail)'],
  ['freeze(X, true), ( X = 1 -> Y = a ; Y = b )', 'X = 1, Y = a'],
  ['freeze(X, p(Y)), ( X = 1 -> true ; true )', 'X = 1, Y = 1'],
  ['freeze(X, fail), \\+ X = 1', 'freeze(X,fail)'],
  ['freeze(X, true), \\+ X = 1', 'no'],
  ['freeze(X, fail), X \\= 1', 'freeze(X,fail)'],
  ['freeze(X, p(Y)), once(X = 1)', 'X = 1, Y = 1'],
]));

test('two variables with goals become equal: the goals of both wait for the older one', check([
  ['freeze(X, A = 1), freeze(Y, B = 2), X = Y', 'Y = X, freeze(X,A=1), freeze(X,B=2)'],
  ['freeze(X, A = 1), freeze(Y, B = 2), Y = X, Y = c', 'X = c, A = 1, Y = c, B = 2'],
  ['freeze(X, A = 1), Y = X', 'Y = X, freeze(X,A=1)'],
  ['Y = f(Z), freeze(X, A = 1), Z = X, Z = 3', 'Y = f(3), Z = 3, X = 3, A = 1'],
  ['freeze(X, A = 1), ( X = Y, Y = 2 ; Y = 3 ; X = 4 )', 'X = 2, A = 1, Y = 2 ; Y = 3, freeze(X,A=1) ; X = 4, A = 1'],
  ['freeze(X, write(1)), freeze(Y, write(2)), freeze(X, write(3)), f(X, Y) = f(a, b)', 'writes 132 ; X = a, Y = b'],
  ['freeze(X, write(1)), freeze(Y, write(2)), f(X, Y) = f(Y, b)', 'writes 21 ; X = b, Y = b'],
]));

test('what was added behind a choice point goes away with it', check([
  ['freeze(X, A = 1), ( freeze(X, B = 2), freeze(X, C = 3), X = a ; freeze(X, B = 4), X = b ; X = c )', 'X = a, A = 1, B = 2, C = 3 ; X = b, A = 1, B = 4 ; X = c, A = 1'],
  ['( freeze(X, A = 1) ; freeze(X, A = 2) ; true ), ( X = a ; true )', 'X = a, A = 1 ; freeze(X,A=1) ; X = a, A = 2 ; freeze(X,A=2) ; X = a ; yes'],
  ['freeze(X, p(A)), q(X, B), A >= B', 'X = a, A = 1, B = 1 ; X = a, A = 2, B = 1 ; X = a, A = 3, B = 1 ; X = b, A = 2, B = 2 ; X = b, A = 3, B = 2 ; X = 1, A = 3, B = 3 ; ...'],
]));

test('a woken goal fails, leaves choices, throws, writes, and wakes others', check([
  ['freeze(X, p(Y)), X = 1', 'X = 1, Y = 1 ; X = 1, Y = 2 ; X = 1, Y = 3'],
  ['freeze(X, p(Y)), three(X, 2, 3, R), Y > 1', 'no'],
  ['freeze(X, p(Y)), three(X, 2, 3, R)', 'X = 1, Y = 1, R = all(1,2,3)'],
  ['freeze(X, p(A)), freeze(Y, p(B)), freeze(Z, B > 1), three(X, Y, Z, R)', 'X = 1, A = 1, Y = 2, B = 2, Z = 3, R = all(1,2,3)'],
  ['freeze(Z, fail), three(X, Y, Z, R)', 'R = none, freeze(Z,fail)'],
  ['freeze(X, p(Y)), kept(X, R)', 'X = 1, Y = 1, R = [f(1,2),2,1]'],
  ['freeze(X, X > 1), kept(X, R)', 'R = none, freeze(X,X>1)'],
  ['freeze(X, throw(oops(X))), catch(X = 1, oops(Y), true)', 'Y = 1, freeze(X,throw(oops(X)))'],
  ['catch(freeze(X, throw(oops)), _, true), X = 1', 'error oops'],
  ['freeze(X, X > a), X = 1', 'error type_error(evaluable,a/0)'],
  ['freeze(X, G), X = 1', 'error instantiation_error'],
  ['freeze(X, 1), X = 1', 'error type_error(callable,1)'],
  ['freeze(X, Y = 1), freeze(Y, Z = 2), freeze(Z, write(z)), X = 0', 'writes z ; X = 0, Y = 1, Z = 2'],
  ['freeze(X, ( write(a), ! ; write(b) )), X = 1', 'writes a ; X = 1'],
  ['freeze(X, freeze(Y, write(X))), Y = 2, X = 1', 'writes 1 ; X = 1, Y = 2'],
]));

test('copies have plain variables', check([
  ['freeze(X, fail), findall(X, true, L), L = [1]', 'L = [1], freeze(X,fail)'],
  ['freeze(X, fail), copy_term(f(X, Y, X), C), C = f(1, 2, Z)', 'C = f(1,2,1), Z = 1, freeze(X,fail)'],
  ['freeze(X, fail), catch(throw(f(X)), f(1), true)', 'freeze(X,fail)'],
  ['freeze(X, fail), term_variables(f(Y, X, Y), L), L = [A, B], A = 1', 'Y = 1, L = [1,X], A = 1, B = X, freeze(X,fail)'],
  ['freeze(X, fail), term_variables(X, [Y]), Y = 1', 'no'],
  ['freeze(X, fail), \\+ ground(f(X)), var(X), X == X, f(X) \\== f(_)', 'freeze(X,fail)'],
  ['freeze(X, fail), setof(Y-X, p(Y), L)', 'L = [1-_A,2-_B,3-_C], freeze(X,fail)'],
]));

test('dif/2', check([
  ['dif(X, 2), p(X)', 'X = 1 ; X = 3'],
  ['dif(X, X)', 'no'],
  ['dif(f(X), g(X))', 'yes'],
  ['dif(X, Y), X = Y', 'no'],
  ['dif(X, Y), X = 1, ( Y = 1 ; Y = 2 ; true )', 'X = 1, Y = 2 ; X = 1, dif(1,Y)'],
  ['dif(f(A, B), f(C, D)), A = C', 'C = A, dif(f(A,B),f(A,D))'],
  ['dif(f(A, B), f(C, D)), A = C, ( B = D ; B = 1, ( D = 1 ; D = 2 ) )', 'B = 1, C = A, D = 2'],
  ['dif(f(A, B), f(1, 2)), B = 3', 'B = 3'],
  ['dif(f(A, B), f(1, 2)), B = 2, A = 1', 'no'],
  ['dif(X, Y), dif(Y, Z), dif(X, Z), p(X), p(Y), p(Z), !', 'X = 1, Y = 2, Z = 3'],
  ['L = [A, B, C], apart(L), each(L), A = 2', 'L = [2,1,3], A = 2, B = 1, C = 3 ; L = [2,3,1], A = 2, B = 3, C = 1'],
  ['dif(A, B), dif(C, D), A = C, B = D', 'C = A, D = B, dif(A,B), dif(A,B)'],
  ['dif(X, f(Y)), X = f(Z), Z = Y', 'no'],
  ['dif([X|T], [1, 2]), T = [Y], X = 1, Y = 2', 'no'],
]));

test('when/2', check([
  ['when(nonvar(X), Y = f(X)), X = g(_)', 'X = g(_A), Y = f(g(_A))'],
  ['when(ground(f(X, Y)), Z = done), X = 1, ( true ; Y = g(W), ( true ; W = 2 ) )', 'X = 1, when(ground(f(1,Y)),Z=done) ; X = 1, Y = g(W), when(ground(f(1,g(W))),Z=done) ; X = 1, Y = g(2), Z = done, W = 2'],
  ['when(?=(f(A, B), f(1, 2)), Z = done), ( B = 3 ; A = 1, B = 2 ; A = 1 )', 'B = 3, Z = done ; A = 1, B = 2, Z = done ; A = 1, when(?=(f(1,B),f(1,2)),Z=done)'],
  ['when(?=(X, Y), Z = done), X = Y', 'Y = X, Z = done'],
  ['when(( nonvar(X) ; ground(Y) ), Z = done), ( Y = 1 ; X = 1 ; X = Y )', 'Y = 1, Z = done ; X = 1, Z = done ; Y = X, when((nonvar(X);ground(X)),Z=done)'],
  ['when(( nonvar(X) , ground(Y) ), Z = done), ( Y = 1 ; X = 1, Y = 2 )', 'Y = 1, when((nonvar(X),ground(1)),Z=done) ; X = 1, Y = 2, Z = done'],
  ['when(( nonvar(X) ; nonvar(Y) ), write(once)), f(X, Y) = f(1, 2)', 'writes once ; X = 1, Y = 2'],
  ['when(ground(f(a)), X = 1)', 'X = 1'],
  ['when(_, true)', 'error instantiation_error'],
  ['when(( nonvar(X), foo(Y) ), true)', 'error domain_error(when_condition,foo(_A))'],
  ['when(( nonvar(X) ; _ ), true)', 'error instantiation_error'],
]));

test('frozen/2, and the goals of an answer', check([
  ['frozen(X, G)', 'G = true'],
  ['frozen(f(1), G)', 'G = true'],
  ['freeze(X, a), frozen(X, G)', 'G = freeze(X,a), freeze(X,a)'],
  ['dif(X, Y), when(nonvar(X), a), freeze(Y, b), frozen(f(X, Y), G), write(G), fail', 'writes dif(_A,_B),when(nonvar(_A),a),freeze(_B,b) ; no'],
  ['dif(f(X, Y), f(1, 2)), Y = 3, frozen(X, G)', 'Y = 3, G = true'],
  ['dif(X, Y), X = 1, X = 1, frozen(Y, G)', 'X = 1, G = dif(1,Y), dif(1,Y)'],
  ['X = f(Y), dif(Y, Z), freeze(Z, dif(Y, W))', 'X = f(Y), dif(Y,Z), freeze(Z,dif(Y,W))'],
]));

test('a producer and a consumer that wait for each other', check([
  ['freeze(L, nat(0, L)), L = [_, _, X, Y|_]', 'L = [0,1,2,3|_A], X = 2, Y = 3, freeze(_A,(_B is 3+1,nat(_B,_A)))'],
  ['total(L, 0, S), L = [1, 2|T], T = [3]', 'L = [1,2,3], S = 6, T = [3]'],
]));

test('clauses that change: a goal that runs behind the match of retract/1 can remove the clause, and its block can hold another one', () => {
  const all = 'findall(A, p(A), L), findall(B, q(B), M)', program = ':- dynamic(p/1). :- dynamic(q/1). p(1). p(2). one :- retractall(p(2)). r(X) :- p(Y), Y > 1, !, X = Y. r(0).';
  const cases: [string, string][] = [
    ['one, freeze(X, ( retract(p(1)), assertz(q(1)) )), retract(p(X))', 'X = 1, L = [], M = [1]'],
    ['one, freeze(X, ( retract(p(1)), assertz(p(1)) )), retract(p(X))', 'X = 1, L = [1], M = []'],
    ['one, freeze(X, ( retract(p(1)), assertz(q(1)), assertz(p(3)) )), retract(p(X))', 'X = 1, L = [3], M = [1]'],
    ['one, freeze(X, ( assertz(q(1)), asserta(p(0)) )), retract(p(X))', 'X = 1, L = [0], M = [1]'],
    ['one, freeze(X, ( p(_), retract(p(1)), assertz(q(1)) )), retract(p(X))', 'X = 1, L = [], M = [1]'],
    ['freeze(X, X > 1), retract(p(X))', 'X = 2, L = [1], M = []'],
    ['freeze(X, ( retract(p(1)), assertz(q(1)) )), retract(p(X))', 'X = 1, L = [2], M = [1]'],
    ['dif(X, 1), r(X)', 'X = 2, L = [1,2], M = []'],
    ['freeze(X, p(X)), assertz(q(f(X, X))), q(f(1, Z))', 'Z = 1, L = [1,2], M = [f(_A,_A)], freeze(X,p(X))'],
    ['freeze(X, X > 1), assertz(( q(X) :- p(X) )), clause(q(X), G), q(2)', 'G = p(X), L = [1,2], M = [1,2], freeze(X,X>1)'],
  ];
  const got = ask(program, cases.map(([goal]) => `${goal}, ${all}`), how()).map(o => o.got);
  cases.forEach(([goal, want], i) => assert.equal(got[i], want, goal));
});

test('a program can have its own freeze/2', () => {
  assert.equal(ask('freeze(X, X). p(X) :- dif(X, 1), when(nonvar(X), Y = 2), X = Y.', '( freeze(1, X) ; p(X), X = 2 )').got, 'X = 1 ; X = 2');
});

test('a program without these names has no code for them', () => {
  const names = (goal: string) => { const c = prolog.open('p(1). step(N, X) :- X is N + 1, !, p(X). step(N, N).').compile(goal); return [c.waits, c.names.functions.filter(name => /\d@\d|^\$(wait|woken|unifier|wake\/1)$/.test(name)).length > 0]; };
  assert.deepEqual(names('step(4, X), p(X), call(p(Y)), copy_term(Y, _)'), [false, false]);
  assert.deepEqual(names('freeze(X, true), step(4, X)'), [true, true]);
  assert.deepEqual(names('atom_codes(A, "p"), call(A, X)'), [false, false]);
});

test('dif/2 in front of other goals has the answers of a test behind them', () => {
  const next = numbers(3), pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)], vs = ['A', 'B', 'C', 'D'];
  const term = (d: number): string => { const x = next(); return x < .6 ? pick(vs) : x < .8 || !d ? pick(['1', '2', 'a']) : `${pick(['f', 'g', "'.'"])}(${term(d - 1)}, ${term(d - 1)})`; };
  const goal = () => next() < .3 ? `${term(1)} = ${term(1)}` : `${pick(['e', 'f'])}(${pick(vs)}, ${pick(vs)})`, pairs: [string, string][] = [];
  for (let i = 0; i < 60; i++) {
    const x = term(2), y = term(2), body = [goal(), goal(), goal(), 'each([A, B, C, D])'].join(', '), all = 'length([A, B, C, D], 4)';
    pairs.push([`${all}, dif(${x}, ${y}), ${body}`, `${all}, ${body}, ${x} \\== ${y}`]);
  }
  const got = ask("each([]). each([X|L]) :- e(X, _), each(L). e(1, 2). e(2, a). e(a, 1). e(f(X, Y), g(Y, X)) :- X = 1, Y = 2. f(X, f(X, X)) :- X = 1. f(X, X). f(2, 1).", pairs.flat(), how()).map(o => o.got);
  pairs.forEach(([goal], i) => assert.equal(got[2 * i], got[2 * i + 1], goal));
  assert.ok(got.filter(x => x !== 'no').length > 40, `${got.filter(x => x !== 'no').length}`);
});

test('random programs beside the textbook: the same answers in the same order, and the same goals left over', () => {
  for (const [engine, seed, count, options] of CHECKS ? [['mid', 12, 40, {}]] as const : [['wasm', 11, 20, {}], ['wasm', 13, 10, { watch: true }], ['mid', 14, 60, { collect: true, first: 8 }]] as const) {
    const { compared, answers, left, skipped } = compareWaiting(engine, seed, count, options);
    assert.ok(compared >= .8 * count && answers > count && left > count / 2, JSON.stringify({ engine, compared, answers, left, skipped }));
  }
});

const GOALS = ['freeze(X, X =\\= 5), step(4, X)', 'freeze(X, p(Y)), kept(X, R)', 'freeze(X, p(A)), freeze(Y, p(B)), freeze(Z, B > 1), three(X, Y, Z, R)', 'freeze(X, A = 1), ( freeze(X, B = 2), freeze(X, C = 3), X = a ; freeze(X, B = 4), X = b ; X = c )',
  'freeze(X, A = 1), freeze(Y, B = 2), n, ( X = Y, n, fail ; n, X = 1, n, fail ; freeze(X, n), n, X = 2, n )', 'dif(X, Y), dif(Y, Z), dif(X, Z), p(X), p(Y), p(Z)', 'when(ground(f(X, Y)), Z = done), n, X = 1, n, Y = g(W), n, W = 2', 'freeze(L, nat(0, L)), take(30, L)', 'L = [_, _, _], apart(L), each(L)',
  // going back gives up the record of Y, to which the one of X leads as long as both have values
  'freeze(X, true), n, ( freeze(Y, true), f(X, Y) = f(1, 2), n, fail ; n, take(3, L), n, n, X = 3, n )'];
test('a collection leaves what the host\'s collector leaves', () => {
  const seen: Seen = { collections: 0, cells: 0, kept: 0 }, own: Options = { ...small, collect: 'stress', watch: true, heapTop: CHECKS ? 'global' : 'argument' };
  const c = prolog.open(`${PROGRAM} n. ${GOALS.map((g, i) => `go(${i}) :- ${g}.`).join('\n')}`, { compile: own }).compile('go(N)');
  assert.deepEqual(answers(c, watched(c, seen)).map(([n]) => (n as { value: number }).value).join(' '), '0 1 2 3 3 3 4 5 5 5 5 5 5 6 7 8 8 8 8 8 8 9');
  assert.ok(seen.collections > 1000, JSON.stringify(seen));
});
test('goals that have run take no memory', () => {
  const c = prolog.open(`${PROGRAM} go(N) :- freeze(L, nat(0, L)), take(N, L).`, { compile: { ...large, first: 1 << 12 } }).compile('go(200000)'), e = engines.wasm(c.program, c.at.end);
  assert.equal(e.start(), 1);
  assert.ok(e.memory().getInt32(c.at.collections, true) > 100);
});
