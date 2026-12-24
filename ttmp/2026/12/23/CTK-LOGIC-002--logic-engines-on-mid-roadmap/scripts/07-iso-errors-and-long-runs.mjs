// Two checks of catch/3, findall/3, errors and the garbage collector of apps/prolog, for the review of CTK-PROLOG-002.
// 1. Goals whose outcome follows from ISO 13211-1, written by hand. 2. Programs that run long in little memory, whose results
// are computed in JavaScript here. node --conditions=ctk-source --stack-size=4000 07-iso-errors-and-long-runs.mjs WORKTREE [ENGINE…]
import { pathToFileURL } from 'node:url';
const [root, ...named] = process.argv.slice(2), { prolog } = await import(pathToFileURL(`${root}/apps/prolog/src/index.ts`).href);
const P = `
q(1). q(2). q(3).
w(X) :- G = catch(throw(a), X, true), call(G).
deep(0) :- throw(bottom).
deep(N) :- M is N - 1, deep(M), q(_).
up(N, N) :- throw(top(N)).
up(I, N) :- J is I + 1, up(J, N).
keep(X) :- catch(q(X), _, true).
two(X) :- catch(q(X), late, X = inner), X > 1, throw(late).
first(X) :- catch(q(X), _, true), !.
rethrow(X) :- catch(catch(throw(a), b, X = wrong), a, X = right).
later(X, E) :- catch(( q(X), X > 2, Y is X + z ), error(E, _), true).
sum([], 0).
sum([X|Xs], S) :- sum(Xs, T), S is T + X.
`;
const CASES = [
  ['catch(throw(a), X, true)', 'X = a'], ['catch(throw(a), b, true)', 'a'], ['catch(q(X), _, true)', 'X = 1 ; X = 2 ; X = 3'], ['catch(fail, _, true)', 'no'],
  ['catch(throw(f(1, Z, Z)), f(A, B, C), true), B = 7, C = D, A = 1, Z = 0', 'Z = 0, A = 1, B = 7, C = 7, D = 7'],
  ['catch(catch(throw(a), b, true), a, Z = outer)', 'Z = outer'], ['catch(catch(throw(a), a, throw(b)), b, Z = 1)', 'Z = 1'], ['catch(throw(a), a, throw(b))', 'b'],
  ['catch((X = 1 ; X = 2), _, true), X = 2', 'X = 2'], ['catch((catch(q(X), _, Z = inner), X > 1, throw(late)), late, Z = outer)', 'Z = outer'], ['two(X)', 'late'], ['catch(two(X), late, X = outer)', 'X = outer'],
  ['( catch((q(X), !), _, true) ; X = 9 )', 'X = 1 ; X = 9'], ['( catch(throw(a), a, (q(X), !)) ; X = 9 )', 'X = 1 ; X = 9'], ['keep(X)', 'X = 1 ; X = 2 ; X = 3'], ['first(X)', 'X = 1'], ['rethrow(X)', 'X = right'],
  ['w(X)', 'X = a'], ['deep(1000)', 'bottom'], ['catch(deep(5000), X, true)', 'X = bottom'], ['catch(up(0, 5000), top(N), true)', 'N = 5000'],
  ['catch((X = 1, throw(f(X))), f(Y), true), X = 2', 'X = 2, Y = 1'], ['catch(\\+ throw(a), a, X = 1)', 'X = 1'], ['catch(( throw(a) -> true ; true ), a, X = 1)', 'X = 1'], ['catch(once(throw(a)), a, X = 1)', 'X = 1'],
  ['catch(( q(X), X > 1, throw(f(X)) ), f(Y), true), X = 0', 'X = 0, Y = 2'], ['q(X), catch(throw(X), 2, true)', '1'], ['q(X), catch(throw(X), Y, true), Y > 1', 'X = 2, Y = 2 ; X = 3, Y = 3'],
  ['findall(X, q(X), L), X = 0', 'X = 0, L = [1,2,3]'], ['findall(a, fail, L)', 'L = []'], ['findall(X - Y, (q(X), q(Y), X < Y), L), X = 0, Y = 0', 'X = 0, Y = 0, L = [1-2,1-3,2-3]'],
  ['findall(Z, q(_), [A, B, C]), A = 1, B = 2, C = 3, Z = 0', 'Z = 0, A = 1, B = 2, C = 3'], ['findall(f(Z, Z), q(1), [f(A, B)]), A = 1, Z = 0', 'Z = 0, A = 1, B = 1'], ['findall(X, q(X), [H|T]), X = 0', 'X = 0, H = 1, T = [2,3]'], ['findall(1, q(_), [_])', 'no'],
  ['findall(1, q(_), foo)', 'error(type_error(list,foo),_)'], ['findall(1, q(_), [1|foo])', 'error(type_error(list,[1|foo]),_)'], ['findall(1, _, _)', 'error(instantiation_error,_)'], ['findall(1, 4, _)', 'error(type_error(callable,4),_)'],
  ['findall(X - L, (q(X), findall(Y, (q(Y), Y < X), L)), R), X = 0, L = 0, Y = 0', 'X = 0, L = 0, Y = 0, R = [1-[],2-[1],3-[1,2]]'],
  ['catch(findall(1, (q(X), X > 1, throw(t(X))), _), t(Y), true), findall(Z, q(Z), L), X = 0, Z = 0', 'X = 0, Y = 2, Z = 0, L = [1,2,3]'],
  ['findall(X, catch((q(X), X > 1, throw(x)), x, X = caught), L), X = 0', 'X = 0, L = [caught]'], ['catch(findall(1, throw(a), _), E, true)', 'E = a'],
  ['X is Y + 1', 'error(instantiation_error,_)'], ['X is a + 1', 'error(type_error(evaluable,a/0),_)'], ['X is 1 + foo(2, 3)', 'error(type_error(evaluable,foo/2),_)'], ['X is 1 // 0', 'error(evaluation_error(zero_divisor),_)'], ['X is 1 mod 0', 'error(evaluation_error(zero_divisor),_)'],
  ['1 < a', 'error(type_error(evaluable,a/0),_)'], ['_ =:= 1', 'error(instantiation_error,_)'], ['X is 134217727 + 1', 'error(evaluation_error(int_overflow),_)'], ['X is 134217726 + 1', 'X = 134217727'], ['X is -134217727 - 1', 'X = -134217728'], ['X is -134217728 - 1', 'error(evaluation_error(int_overflow),_)'],
  ['X is 7 // -2', 'X = -3'], ['X is -7 mod 3', 'X = 2'], ['E = 2 * 3, X is E + 1', 'E = 2*3, X = 7'], ['E = 2 * a, X is E + 1', 'error(type_error(evaluable,a/0),_)'],
  ['later(X, E), X = 0', 'X = 0, E = type_error(evaluable,z/0)'], ['catch(nope(1), error(E, _), true)', 'E = existence_error(procedure,nope/1)'], ['catch(G, error(E, _), true), G = 0', 'G = 0, E = instantiation_error'], ['catch(call((fail, 1)), error(E, _), true)', 'E = type_error(callable,(fail,1))'],
  ['throw(_)', 'error(instantiation_error,_)'], ['catch(throw(_), error(E, _), true)', 'E = instantiation_error'], ['catch(sum([1, 2, a], S), error(E, _), S = none)', 'S = none, E = type_error(evaluable,a/0)'], ['X = 1 ; X is a ; X = 3', 'X = 1 ; error(type_error(evaluable,a/0),_)'],
];
let bad = 0;
// An uncaught error(E, _) is shown as E.
const shown = s => s.replace(/(^| ; )error\((.*),_\)$/, '$1$2');
const flat = s => s.replace(/\s+/g, '').replace(/_[A-Z]\w*/g, '_');
function outcome(program, goal, limit = 20) {
  const got = [];
  try { for (const a of program.query(goal)) if (got.push(String(a)) > limit) break; } catch (e) { got.push(e.constructor.name === 'Uncaught' ? e.message.replace('uncaught error: ', '') : `${e.constructor.name}: ${e.message}`); }
  return got.join(' ; ') || 'no';
}
const LONG = `
app([], L, L).
app([X|Xs], L, [X|Ys]) :- app(Xs, L, Ys).
rnd(X, Y) :- Y is (X * 1103 + 12345) mod 65536.
list(0, _, []) :- !.
list(N, S, [S|L]) :- rnd(S, T), M is N - 1, list(M, T, L).
split([], [], []).
split([X], [X], []) :- !.
split([X, Y|L], [X|A], [Y|B]) :- split(L, A, B).
merge([], L, L) :- !.
merge(L, [], L) :- !.
merge([X|A], [Y|B], [X|C]) :- X =< Y, !, merge(A, [Y|B], C).
merge(A, [Y|B], [Y|C]) :- merge(A, B, C).
msort([], []) :- !.
msort([X], [X]) :- !.
msort(L, S) :- split(L, A, B), msort(A, SA), msort(B, SB), merge(SA, SB, S).
hash([], H, H).
hash([X|Xs], H, R) :- G is (H * 31 + X) mod 1000003, hash(Xs, G, R).
sorted(N, S, H) :- list(N, S, L), msort(L, M), hash(M, 0, H).
again(0, _, H, H) :- !.
again(K, N, H, R) :- S is H mod 65536, sorted(N, S, G), J is K - 1, again(J, N, G, R).
rotate(0, L, L) :- !.
rotate(K, [X|Xs], R) :- app(Xs, [X], L), J is K - 1, rotate(J, L, R).
turned(N, K, H) :- list(N, 7, L), rotate(K, L, R), hash(R, 0, H).
put(nil, K, t(nil, K, 1, nil)).
put(t(L, K, C, R), K, t(L, K, D, R)) :- !, D is C + 1.
put(t(L, J, C, R), K, t(M, J, C, R)) :- K < J, !, put(L, K, M).
put(t(L, J, C, R), K, t(L, J, C, M)) :- put(R, K, M).
fill(0, _, T, T) :- !.
fill(N, S, T, U) :- rnd(S, R), K is R mod 500, put(T, K, V), M is N - 1, fill(M, R, V, U).
in(t(L, _, _, _), K, C) :- in(L, K, C).
in(t(_, K, C, _), K, C).
in(t(_, _, _, R), K, C) :- in(R, K, C).
counted(N, H) :- fill(N, 7, nil, T), findall(K, in(T, K, _), Ks), findall(C, in(T, _, C), Cs), hash(Ks, 0, G), hash(Cs, G, H).
sel(X, [X|L], L).
sel(X, [Y|L], [Y|M]) :- sel(X, L, M).
queens([], Qs, Qs).
queens(Un, Safe, Qs) :- sel(Q, Un, Rest), free(Q, 1, Safe), queens(Rest, [Q|Safe], Qs).
free(_, _, []).
free(Q, N, [Y|Ys]) :- Q =\\= Y + N, Q =\\= Y - N, M is N + 1, free(Q, M, Ys).
all(H, N) :- findall(Qs, queens([1, 2, 3, 4, 5, 6, 7, 8], [], Qs), L), len(L, 0, N), app(_, [Last], L), !, hash(Last, 0, H).
len([], N, N).
len([_|L], N, M) :- K is N + 1, len(L, K, M).
from(N, _, N).
from(N, Max, X) :- N < Max, M is N + 1, from(M, Max, X).
search(Max, X, H) :- from(1, Max, X), list(30, X, L), msort(L, M), hash(M, 0, H), H mod 1000 =:= 17, !.
tries(0, S, S) :- !.
tries(N, S, R) :- catch(( rnd(S, T), step(T, U) ), odd(V), U = V), M is N - 1, tries(M, U, R).
step(T, _) :- T mod 2 =:= 1, X = f(T, T), X = f(A, _), B is A - 1, throw(odd(B)).
step(T, U) :- U is T + 1.
`;
const rnd = x => (x * 1103 + 12345) % 65536, list = (n, s) => Array.from({ length: n }, () => { const x = s; s = rnd(s); return x; }), hash = (l, h = 0) => l.reduce((h, x) => (h * 31 + x) % 1000003, h), sorted = (n, s) => hash(list(n, s).sort((a, b) => a - b));
const again = (k, n, h) => { while (k--) h = sorted(n, h % 65536); return h; }, turned = (n, k) => { const l = list(n, 7), r = k % n; return hash([...l.slice(r), ...l.slice(0, r)]); };
const counted = n => { const m = new Map(); let s = 7; while (n--) { s = rnd(s); m.set(s % 500, (m.get(s % 500) ?? 0) + 1); } const e = [...m].sort((a, b) => a[0] - b[0]); return hash(e.map(x => x[1]), hash(e.map(x => x[0]))); };
const queens = (() => { const out = [], go = (un, safe) => { if (!un.length) out.push(safe); for (const q of un) if (safe.every((y, i) => q !== y + i + 1 && q !== y - i - 1)) go(un.filter(x => x !== q), [q, ...safe]); }; go([1, 2, 3, 4, 5, 6, 7, 8], []); return out; })();
const search = max => { for (let x = 1; x <= max; x++) { const h = sorted(30, x); if (h % 1000 === 17) return `X = ${x}, H = ${h}`; } return 'no'; }, tries = (n, s) => { while (n--) { const t = rnd(s); s = t % 2 ? t - 1 : t + 1; } return s; };
const small = { heapBytes: 1 << 20, envBytes: 1 << 20, choiceBytes: 1 << 20, sideBytes: 1 << 20 }, large = { ...small, heapBytes: 3 << 20, envBytes: 4 << 20 };
const RUNS = [
  ['again(400, 1000, 1, H)', `H = ${again(400, 1000, 1)}`, small], ['sorted(20000, 5, H)', `H = ${sorted(20000, 5)}`, large], ['turned(1000, 4321, H)', `H = ${turned(1000, 4321)}`, small],
  ['counted(60000, H)', `H = ${counted(60000)}`, small], ['all(H, N)', `H = ${hash(queens.at(-1))}, N = ${queens.length}`, small], ['search(20000, X, H)', search(20000), small], ['tries(300000, 1, S)', `S = ${tries(300000, 1)}`, small],
];
const STRESS = [
  ['again(3, 60, 1, H)', `H = ${again(3, 60, 1)}`], ['turned(40, 25, H)', `H = ${turned(40, 25)}`], ['counted(300, H)', `H = ${counted(300)}`], ['search(200, X, H)', search(200)], ['tries(2000, 1, S)', `S = ${tries(2000, 1)}`],
];
for (const engine of named.length ? named : ['wasm', 'native']) for (const collect of [true, 'stress']) {
  const program = prolog.open(P, { engine, compile: { ...small, collect } });
  for (const [goal, want] of CASES) { const got = outcome(program, goal); if (flat(got) !== flat(shown(want))) { bad++; console.log(`DIFFERS ${engine} ${collect}: ${goal}\n   want ${want}\n   got  ${got}`); } }
  for (const [goal, want, areas = small] of collect !== true ? STRESS : engine === 'mid' ? [] : RUNS) {
    const t = performance.now(), got = outcome(prolog.open(LONG, { engine, compile: { ...areas, collect } }), goal, 0);
    if (flat(got.split(' ; ')[0]) !== flat(want)) { bad++; console.log(`DIFFERS ${engine} ${collect}: ${goal}\n   want ${want}\n   got  ${got.slice(0, 300)}`); } else console.log(`ok ${engine} ${collect} ${goal} => ${want}  ${Math.round(performance.now() - t)} ms`);
  }
}
console.log(`${CASES.length} goals, ${RUNS.length} long runs, ${STRESS.length} with a collection at every call: ${bad} differences`);
