// Goals that are terms, compared with the textbook's complete system.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agree, ask } from './conform.ts';

const P = `p(1). p(2).
  map(_, [], []).  map(G, [X|Xs], [Y|Ys]) :- call(G, X, Y), map(G, Xs, Ys).
  size(N, S) :- ( N < 10 -> S = small ; S = large ).
  t :- fail.  u(X) :- p(X), ( X > 1 -> true ; fail ).
  w(X) :- ( p(X), ! ; X = 9 ).  w(10).
  z(X) :- ( ( !, fail ) -> X = 1 ; X = 2 ).  z(3).
  y(X) :- p(X), ( X > 1 -> ! ; true ).  y(7).
  five(A, B, C, D, E) :- X = [A, B, C, D, E], p(A).
  [H|T] :- p(H), T = done.
  r(Y, X) :- call((p(Y), X)).
  s(Y, X) :- ( p(Y), X, Y > 1 -> true ; Y = 9 ).
  v(Y, X) :- once((p(Y), X, Y > 1)).
  n(X) :- \\+ (fail, X).
  loop(0).  loop(N) :- N > 0, M is N - 1, G = loop(M), G.`;
test('goals that are terms', () => agree(P, ['G = (p(X), !), G', 'G = w(X), G', 'G = (p(X) -> X = 1 ; true), call(G)', 'G = (\\+ p(3)), G', 'G = (\\+ p(X)), G', 'G = (p(X), \\+ X = 1), G',
  'G = once(p(X)), G', 'G = (X = 1 ; X = 2), G, X > 1', 'G = (!, fail ; true), G', 'G = ((p(X), ! -> true ; X = 5)), G', 'G = (Y = 1, X = Y), G', 'p(X), G = (X > 1), G',
  'call(p(X)), !', 'call((!, fail ; true))', 'once(p(X))', 'loop(20)', 'G = (var(_), atom(a), integer(1), atomic(1), nonvar(b), true), G', 'G = fail, G']));
test('call/N adds all arguments at once', () => agree(P, ['map(size, [7, 50], L)', 'call(size, 7, S)', 'call(five(1), 2, 3, 4, 5)', 'call(five, 1, 2, 3, 4, 5)', 'call(call, p, X)', 'call(call, call, call, p, X)',
  "call(',', p(X), X > 1)", 'call(;, p(X), X = 9)', "G = [X|Y], G", "call('.', X, Y)", "call('.'(X), Y)", 'X = p, call(X, 1)', 'call(=(X), 3)', 'call(<, 1, 2)']));
test('a goal is read as a whole before it runs, and a variable in it is a goal of its own', () => agree(P, ['call((p(Y), X = !, X))', 'call((X = (fail, 1), X))', 'call((p(Y), fail, X))',
  'r(Y, !)', 'r(3, 1)', 's(Y, !)', 's(Y, true)', 'v(Y, !)', 'v(Y, true)', 'n(1)', 'n(true)', 'X = !, call((p(Y), X))', 'X = 1, once((fail, X))', 'call((fail, \\+ 1))']));
test('errors of goals that are terms', () => agree(P, ['call(nosuch, 7)', 'call(nosuch, 7, 8)', 'G = nosuch, G', 'G = nosuch(1), G', 'call((fail, 1))', 'call(1)', 'call(X)', 'call(X, 1)', 'call(1, 2)', '\\+ 1', '\\+ X', 'once(X)', '\\+ (fail, 1)',
  'call([a])', 'call(call)', 'call(-)', 'G = -(3), G', 'X = p, call(X, 1, 2)', "G = '$cut'(5), call(G)", "G = '$goal'(true, 0), G", "X = '$none'(1), call(X)", 'p(X), G = throw(f(X, Y)), G', 'G = throw(_), G', 'G = (p(X), nosuch), G']));
test('arithmetic in goals that are terms', () => {
  agree(P, ['call(X is 1 + 2)', 'G = (X is (7 - 2) * 3 // 2 mod 4), G', 'G = (X is -(5) mod 3, Y is 5 mod -(3)), G', 'G = (1 + 1 =:= 2, 1 =\\= 2, 1 =< 1, 2 >= 1, 2 > 1), G', 'G = (X = 4, Y is X * X), G']);
  for (const goal of ['G = (X is 1 // 0), G', 'G = (X is foo + 1), G', 'G = (X is Y), G', 'G = (X is 134217727 + 1), G']) assert.match(ask(P, goal).got, /^refused: the run was stopped: unreachable/, goal);
});
