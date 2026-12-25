// reset/3 and shift/1: the rest of a goal as a term (capture.ts), beside the textbook's machine of Chapter 16.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prolog } from '../src/index.ts';
import type { OpenOptions } from '../src/index.ts';
import { ask, small } from './conform.ts';
import { numbers } from './random.ts';
import { Tabling } from './reference.ts';

/** One program answers all questions. The last argument of a question is its goal, and the one in front of it is what the answers show. */
const ASK = '\nask(K, L) :- question(K, V, G), catch(findall(V, G, L), error(E, _), L = E).\n';
const answers = (program: string, how: OpenOptions) => prolog.open(program + ASK, { compile: small, ...how }).query('ask(K, L)').all().map(String);
const nameless = (rows: string[]) => rows.map(row => row.replace(/\b_[A-Z]*\d*\b/g, '_'));

test('what is left of a goal, and what goes on with it: beside the textbook', () => {
  const program = `
    % the six programs of Interactive 16.3
    bill(T) :- price(Y), T is Y + 1.                 price(Y) :- shift(number(X)), Y is X * 3.
    pay(S) :- bill(T), S is T * 2.                   last(Y) :- shift(number(Y)).
    unit(3). unit(10).                               per_unit(Y) :- unit(K), shift(number(X)), Y is X * K.
    choice(T) :- per_unit(Y), T is Y + 1.            both(T) :- price(A), price(B), T is A + B.
    six(6).                                          known(T) :- six(Y), T is Y + 1.
    question(six_1, [T, N], ( reset(bill(T), number(N), R), R \\== 0, ( N = 2 ; N = 5 ), call(R) )).
    question(six_2, [S, N], ( reset(pay(S), number(N), R), ( N = 2 ; N = 5 ), call(R) )).
    question(six_3, [T, N], ( reset(last(T), number(N), R), ( N = 2 ; N = 5 ), call(R) )).
    question(six_4, [T, N], ( reset(choice(T), number(N), R), ( N = 2 ; N = 5 ), call(R) )).
    question(six_5, [T, N], ( reset(both(T), number(N), R), N = 2, call(R) )).
    question(six_6, [T, N, R], reset(known(T), number(N), R)).
    question(alone, T, bill(T)).
    % a handler with facts
    num(2). num(5).
    answer(G) :- reset(G, number(X), R), ( R == 0 -> true ; num(X), answer(R) ).
    question(answer_1, T, answer(bill(T))).          question(answer_2, T, answer(both(T))).
    % what a ball that does not fit has given a value to is free again
    ball(X) :- shift(a(X, c)).
    question(ball_1, [X, Y], ( reset(reset(ball(X), a(b, _), _), a(Y, _), R), Y = 3, call(R) )).
    question(ball_2, [X, Y], ( reset(reset(ball(X), a(b, d), _), a(Y, _), R), Y = 3, call(R) )).
    question(ball_3, [X, R], reset(ball(X), a(d, _), R)) :- R = 0.
    % a cut in the rest goes back to the beginning of call/1, whether the program or the library has kept the place
    p(X) :- q(X), shift(s), !.
    p(9). q(1). q(2). r(5). r(6).
    a(X, Y) :- ( q(X), shift(s), r(Y), ! ; X = 7 ), q(_).
    b(X, Y) :- G = ( q(X), shift(s), r(Y), ! ; X = 7 ), call(G), q(_).
    c(X, Y) :- q(X), once(( shift(s), r(Y) )), ( shift(s), r(Y) -> true ; X = 8 ).
    run(G) :- reset(G, s, R), ( R == 0 -> true ; run(R) ).
    question(cut_1, X, run(p(X))).                   question(cut_2, [X, Y], run(a(X, Y))).
    question(cut_3, [X, Y], run(b(X, Y))).           question(cut_4, [X, Y], run(c(X, Y))).
    question(cut_5, [X, Y], run(( q(X), shift(s), r(Y) ))).
    question(cut_6, [X, Y], run(( q(X), ( shift(s), r(Y), ! ; Y = 3 ) ))).`;
  const want = nameless(Tabling.solve(program + ASK, 'ask(K, L)', { answers: 100 }).answers);
  assert.equal(want.length, 18);
  for (const how of [{}, { engine: 'mid', plan: false }, { engine: 'native', compile: { ...small, heapTop: 'global' } }, { compile: { ...small, collect: 'stress' } }, { compile: { ...small, collect: false } }] satisfies OpenOptions[]) assert.deepEqual(nameless(answers(program, how)), want, JSON.stringify(how));
});

test('an error in the rest goes to the catch/3 that was around it, each time that the rest runs; and what cannot be taken out', () => {
  const lists = ['[x]', "['$frame'(1000000,1)]", "['$frame'(0)]", '[a|b]', 'c', '_'];
  const program = `
    p(X) :- catch(( shift(a(Y)), X is Y + 1 ), error(E, _), X = E).
    r(X) :- catch(( member(Y, [1, 2]), catch(( shift(a(Z)), Z ), one(W), X = i(W)), X = Y ), W, X = o(W)).
    question(each, X, ( reset(p(X), a(Y), R), ( Y = 1 ; Y = b ; true ), call(R) )).
    question(two, X, ( reset(r(X), a(Z), R), ( Z = true ; Z = throw(one(1)) ; Z = throw(two) ), call(R) )).
    question(copies, [X, A, B], ( reset(p(X), a(Y), R), Y = 1, copy_term(X-R, A-S), copy_term(X-R, B-T), call(S), call(T) )).
    f(X) :- findall(Y, ( shift(a), Y = 1 ), X).
    question(collected, X, reset(f(X), a, _)).
    ${lists.map((list, i) => `question(${i}, x, call_continuation(${list})).`).join('\n')}`;
  assert.deepEqual(nameless(answers(program, {})), nameless(['K = each, L = [2,type_error(evaluable,b/0),instantiation_error]', 'K = two, L = [1,o(two),2,o(two)]', 'K = copies, L = [[_,2,2]]', 'K = collected, L = permission_error(capture,goal,findall/3)',
    ...lists.map((list, i) => `K = ${i}, L = type_error(continuation,${list})`)]));
  assert.equal(ask('reset(X, Y, Z) :- Z is X + Y. shift(1).', 'reset(1, 2, Z), shift(A)').got, 'Z = 3, A = 1');         // a program can have its own
});

test('the rest of a deep recursion: the heap is collected until it has room, or there is an error', () => {
  const program = `down(0, X) :- !, shift(a(X)).
    down(N, X) :- M is N - 1, down(M, Y), X is Y + 1.
    again(0) :- !.
    again(N) :- reset(down(1000, X), a(Y), R), Y = 1, call(R), X =:= 1001, M is N - 1, again(M).
    question(1, x, again(100)).
    question(2, x, reset(down(15000, _), a(_), _)).`;                                  // each rest of 1 takes 28 KB, and that of 2 takes 420
  const compile = { heapBytes: 1 << 19, envBytes: 1 << 20, choiceBytes: 1 << 18, sideBytes: 1 << 16 };
  assert.deepEqual(answers(program, { compile }), ['K = 1, L = [x]', 'K = 2, L = resource_error(memory)']);
});

test('a goal that asks its handler for facts has the answers of the goal that calls them: random programs', () => {
  const next = numbers(9), pick = <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)], count = 25;
  const goals = ['q(X)', 'r(X, Y)', 'ASK(X)', 'ASK(Y)', 'Y = X', 'X \\== Y', 't(X)', 't(Y)', 'call(t(X))', '( X == Y -> true ; t(Y) )', '\\+ q(Y)', '( t(X) ; q(Y) )', 'call(( t(Y), q(X) ))', 'catch(( ASK(X), t(Y) ), _, true)', '( ASK(X), r(Y, X) ; t(X) )'];
  const program = Array.from({ length: count }, (_, i) => {
    const body = (n: number) => Array.from({ length: n }, () => pick(goals)).join(', '), text = `p(X, Y) :- ${body(3)}.\np(X, Y) :- ${body(2)}.`;
    const named = (ask: string, to: string) => text.replace(/ASK\((\w)\)/g, ask).replace(/\bt\(/g, `${to}(`).replace(/^p\(/gm, `${to}${i}(`);
    return `${named('num($1)', 'u')}\n${named('shift(ask($1))', 'v')}\nplain(${i}, X, Y) :- u${i}(X, Y).\nasking(${i}, v${i}(X, Y), X, Y).`;
  }).join('\n') + `
    u(X) :- r(X, _), q(X). u(X) :- num(X).
    v(X) :- r(X, _), q(X). v(X) :- shift(ask(X)).
    q(1). q(2). r(1, 2). r(2, Y) :- q(Y), q(Z), Z = Y.
    num(1). num(3). num(2).
    handle(G) :- reset(G, ask(X), R), ( R == 0 -> true ; num(X), handle(R) ).
    named(X, Y) :- ( var(X), X == Y -> X = both ; true ), ( var(X) -> X = free ; true ), ( var(Y) -> Y = free ; true ).
    question(I, same(N), ( findall(X-Y, ( plain(I, X, Y), named(X, Y) ), K), findall(X-Y, ( handle(G), named(X, Y) ), L), ( K == L -> length(K, N) ; N = K-L ) )) :- asking(I, G, X, Y).`;
  const rows = answers(program, {});
  assert.equal(rows.length, count);
  assert.deepEqual(rows.filter(row => !/L = \[same\(\d+\)\]$/.test(row)), []);
  assert.ok(rows.filter(row => !row.includes('same(0)')).length > count / 2);
});
