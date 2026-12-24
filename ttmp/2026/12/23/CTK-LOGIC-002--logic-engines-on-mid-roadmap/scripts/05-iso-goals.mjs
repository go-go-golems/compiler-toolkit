// Goals whose outcome follows from ISO 13211-1, written by hand for the review of CTK-PROLOG-001, on three engines.
// node --conditions=ctk-source --stack-size=4000 05-iso-goals.mjs WORKTREE
import { pathToFileURL } from 'node:url';
const { prolog } = await import(pathToFileURL(`${process.argv[2]}/apps/prolog/src/index.ts`).href);
const P = `
q(1). q(2). q(3).
r(a). r(b).
t(X) :- ( q(X), X > 1, ! ; X = none ).
t(last).
u(X) :- \\+ \\+ ( q(X), ! ), X = free.
v(X) :- ( q(X), ( X > 1 -> ! ; fail ) ; X = 9 ).
v(10).
w(X) :- once(( q(X), X > 1 )).
w(z).
n(X) :- G = ( q(X), ! ), G.
n(z).
m(X) :- G = ! , ( q(X), G ).
m(z).
k(X) :- ( ! , q(X) ; X = no ).
k(no).
app([], L, L).
app([H|T], L, [H|R]) :- app(T, L, R).
map(_, [], []).
map(G, [X|Xs], [Y|Ys]) :- call(G, X, Y), map(G, Xs, Ys).
inc(X, Y) :- Y is X + 1.
s7(A,B,C,D,E,F,G, G-A) :- A = 1, B = C, D = E, F = 6.
s9(A,B,C,D,E,F,G,H,I) :- I = r(A,B,C,D,E,F,G,H).
s9(_,_,_,_,_,_,_,_,second).
s12(0,_,_,_,_,_,_,_,_,_,L,L).
s12(N,A,B,C,D,E,F,G,H,I,J,L) :- N > 0, M is N - 1, s12(M,B,C,D,E,F,G,H,I,A,J,L).
c8(A,B,C,D,E,F,G,H) :- H = [A,B,C,D,E,F,G].
loop(0). loop(N) :- N > 0, M is N - 1, G = loop(M), call(G).
deep(0, []). deep(N, [N|T]) :- N > 0, M is N - 1, deep(M, T).
e(X) :- q(X), ( X > 2 -> throw(big(X)) ; true ).
:- dynamic(nothing/1).
`;
const CASES = [
  ['t(X)', 'X = 2'], ['u(X)', 'X = free'], ['v(X)', 'X = 2'], ['w(X)', 'X = 2 ; X = z'], ['n(X)', 'X = 1 ; X = z'], ['k(X)', 'X = 1 ; X = 2 ; X = 3'],
  ['m(X)', 'X = 1 ; X = 2 ; X = 3 ; X = z'],
  ['G = !, call((q(X), G))', 'G = !, X = 1'], ['q(X), call(!), X > 1', 'X = 2 ; X = 3'], ['q(X), !, r(Y)', 'X = 1, Y = a ; X = 1, Y = b'],
  ['call((fail, 1))', 'type_error(callable, (fail,1))'], ['call((q(X), Y))', 'instantiation_error'], ['call((fail, Y))', 'no'], ['\\+ call(fail)', 'yes'],
  ['call((q(X) -> r(Y) ; Y = 0))', 'X = 1, Y = a ; X = 1, Y = b'], ['( fail -> true ; X = 1 ; X = 2 )', 'X = 1 ; X = 2'], ['( q(X) -> true )', 'X = 1'], ['( fail -> true )', 'no'],
  ['( \\+ q(_) ; X = 1 )', 'X = 1'], ['\\+ (q(X), X > 5)', 'yes'], ['once((q(X), X > 1)), r(Y)', 'X = 2, Y = a ; X = 2, Y = b'],
  ['map(inc, [1,2,3], L)', 'L = [2,3,4]'], ['map(app([x]), [[], [y]], L)', 'L = [[x],[x,y]]'], ['call(app, X, [c], [b,c])', 'X = [b]'],
  ['G = app(_, [c]), call(G, [b,c])', 'G = app([b],[c])'], ['call(1, a)', 'type_error(callable, 1)'], ['call(_, a)', 'instantiation_error'],
  ['s7(A,b,C,D,5,F,g,R)', 'A = 1, C = b, D = 5, F = 6, R = g-1'], ['s9(1,2,3,4,5,6,7,8,X)', 'X = r(1,2,3,4,5,6,7,8) ; X = second'],
  ['s12(23,a,b,c,d,e,f,g,h,i,[x],L)', 'L = [x]'], ['call(s9(1,2), 3,4,5,6,7,8,X)', 'X = r(1,2,3,4,5,6,7,8) ; X = second'], ['call(c8, 1,2,3,4,5,6,7, X)', null], ['call(c8(1), 2,3,4,5,6,7, X)', 'X = [1,2,3,4,5,6,7]'],
  ['loop(300000)', 'yes'], ['deep(20000, L), L = [H|_]', null], ['e(X)', 'X = 1 ; X = 2 ; big(3)'], ['X = 1 ; throw(a)', 'X = 1 ; a'], ['throw(_)', 'instantiation_error'],
  ['throw(f(X, Y, X))', 'f(_A,_B,_A)'], ['nothing(X)', 'no'], ['call(nothing, X)', 'no'], ['missing(X)', 'existence_error(procedure, missing/1)'], ['fail, missing(X)', 'no'],
  ['G = missing(1), call(G, 2)', 'existence_error(procedure, missing/2)'], ['call(q, 1, 2)', 'existence_error(procedure, q/2)'], ["G = 'no such', G", "existence_error(procedure, 'no such'/0)"],
  ["X = '$cut'(5), X", "existence_error(procedure, '$cut'/1)"], ["call('$goal'(true, 0))", null], ["G = '$run'(q(1)), G", null], ['G = (X is 2 * 3 + 1), G', 'G = (7 is 2*3+1), X = 7'], ['G = (1 < 2), G', 'G = (1<2)'],
  ['X = f(Y), Y = 1', 'X = f(1), Y = 1'], ['call(call, q(X))', 'X = 1 ; X = 2 ; X = 3'], ['call(call(call, q), X), X > 2', 'X = 3'], ['call(;, fail, X = 1)', 'X = 1'], ['call((\',\'), q(X), X > 2)', 'X = 3'], ['call(once, q(X))', 'X = 1'], ['call(\\+, q(7))', 'yes'],
];
const norm = s => s.replace(/, (?=\()/g, ',').replace(/\s+/g, ' ');
let bad = 0;
for (const engine of ['mid', 'wasm', 'native']) {
  const program = prolog.open(P, { engine });
  for (const [goal, want] of CASES) {
    if (engine === 'mid' && /300000|20000/.test(goal)) continue;
    const got = [];
    try { for (const a of program.query(goal)) if (got.push(String(a)) > 20) break; } catch (e) { got.push(e.constructor.name === 'Uncaught' ? e.message.replace('uncaught error: ', '') : `${e.constructor.name}: ${e.message}`); }
    const text = got.join(' ; ') || 'no', show = text.length > 160 ? text.slice(0, 60) + ` … (${text.length} characters)` : text;
    if (want === null) { if (engine === 'wasm') console.log(`look    ${goal}  =>  ${show}`); }
    else if (norm(text).replace(/ /g, '') !== norm(want).replace(/ /g, '')) { bad++; console.log(`DIFFERS ${engine}: ${goal}\n   want ${want}\n   got  ${show}`); }
  }
}
console.log(`${CASES.length} goals on three engines, ${bad} differences`);
