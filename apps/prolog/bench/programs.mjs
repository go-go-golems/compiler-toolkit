// Small classic programs, chosen for what they stress. `n`: how often one timed run repeats the first answer.
const list = (n, f) => '[' + Array.from({ length: n }, (_, i) => f(i)).join(',') + ']';
export const PROGRAMS = {
  nrev: { what: 'lists, no choice points', q: `nrev(${list(30, i => i + 1)}, R).`, p: `
app([], L, L).
app([H|T], L, [H|R]) :- app(T, L, R).
nrev([], []).
nrev([H|T], R) :- nrev(T, RT), app(RT, [H], R).` },
  tak: { what: 'arithmetic and calls', q: 'tak(18, 12, 6, A).', p: `
tak(X, Y, Z, A) :- X =< Y, !, Z = A.
tak(X, Y, Z, A) :- X1 is X - 1, Y1 is Y - 1, Z1 is Z - 1,
  tak(X1, Y, Z, A1), tak(Y1, Z, X, A2), tak(Z1, X, Y, A3), tak(A1, A2, A3, A).` },
  qsort: { what: 'deterministic after a test', q: 'qsort([27,74,17,33,94,18,46,83,65,2,32,53,28,85,99,47,28,82,6,11,55,29,39,81,90,37,10,0,66,51,7,21,85,27,31,63,75,4,95,99,11,28,61,74,18,92,40,53,59,8], R, []).', p: `
qsort([], R, R).
qsort([X|L], R, R0) :- partition(L, X, L1, L2), qsort(L2, R1, R0), qsort(L1, R, [X|R1]).
partition([], _, [], []).
partition([X|L], Y, [X|L1], L2) :- X =< Y, !, partition(L, Y, L1, L2).
partition([X|L], Y, L1, [X|L2]) :- partition(L, Y, L1, L2).` },
  queens: { what: 'search, all answers', all: true, q: 'queens(8, Qs).', p: `
queens(N, Qs) :- range(1, N, Ns), queens(Ns, [], Qs).
queens([], Qs, Qs).
queens(Unplaced, Safe, Qs) :- select(Q, Unplaced, Rest), safe(Q, 1, Safe), queens(Rest, [Q|Safe], Qs).
safe(_, _, []).
safe(Q, D, [P|Ps]) :- Q =\\= P + D, Q =\\= P - D, D1 is D + 1, safe(Q, D1, Ps).
select(X, [X|Xs], Xs).
select(X, [Y|Ys], [Y|Zs]) :- select(X, Ys, Zs).
range(N, N, [N]) :- !.
range(M, N, [M|Ns]) :- M < N, M1 is M + 1, range(M1, N, Ns).` },
  deriv: { what: 'a switch on many functors', q: 'ops8(A), divide10(B), log10(C), times10(D).', p: `
ops8(E) :- d((x + 1) * (x * x + 2) * (x * x * x + 3), x, E).
divide10(E) :- d(((((((((x / x) / x) / x) / x) / x) / x) / x) / x) / x, x, E).
log10(E) :- d(log(log(log(log(log(log(log(log(log(log(x)))))))))), x, E).
times10(E) :- d(((((((((x * x) * x) * x) * x) * x) * x) * x) * x) * x, x, E).
d(U + V, X, DU + DV) :- !, d(U, X, DU), d(V, X, DV).
d(U - V, X, DU - DV) :- !, d(U, X, DU), d(V, X, DV).
d(U * V, X, DU * V + U * DV) :- !, d(U, X, DU), d(V, X, DV).
d(U / V, X, (DU * V - U * DV) / (V ** 2)) :- !, d(U, X, DU), d(V, X, DV).
d(U ** N, X, DU * N * U ** N1) :- !, integer(N), N1 is N - 1, d(U, X, DU).
d(-U, X, -DU) :- !, d(U, X, DU).
d(exp(U), X, exp(U) * DU) :- !, d(U, X, DU).
d(log(U), X, DU / U) :- !, d(U, X, DU).
d(X, X, 1) :- !.
d(_, _, 0).` },
  zebra: { what: 'unification of large open terms', q: 'zebra(Owner, Houses).', p: `
zebra(Owner, Houses) :-
  Houses = [house(_, norwegian, _, _, _), _, house(_, _, _, milk, _), _, _],
  member(house(red, english, _, _, _), Houses), member(house(green, _, _, coffee, _), Houses),
  member(house(_, spanish, dog, _, _), Houses), member(house(_, ukrainian, _, tea, _), Houses),
  right(house(green, _, _, _, _), house(ivory, _, _, _, _), Houses), member(house(_, _, snails, _, winston), Houses),
  member(house(yellow, _, _, _, kools), Houses), next(house(_, _, _, _, chesterfield), house(_, _, fox, _, _), Houses),
  next(house(_, _, _, _, kools), house(_, _, horse, _, _), Houses), member(house(_, _, _, juice, luckystrike), Houses),
  member(house(_, japanese, _, _, parliament), Houses), next(house(_, norwegian, _, _, _), house(blue, _, _, _, _), Houses),
  member(house(_, Owner, zebra, _, _), Houses).
member(X, [X|_]).
member(X, [_|T]) :- member(X, T).
right(A, B, [B,A|_]).
right(A, B, [_|T]) :- right(A, B, T).
next(A, B, L) :- right(A, B, L).
next(A, B, L) :- right(B, A, L).` },
  primes: { what: 'arithmetic over a list', q: 'primes(98, P).', p: `
primes(N, Ps) :- integers(2, N, Is), sift(Is, Ps).
integers(L, H, [L|R]) :- L =< H, !, L1 is L + 1, integers(L1, H, R).
integers(_, _, []).
sift([], []).
sift([I|Is], [I|Ps]) :- remove(I, Is, New), sift(New, Ps).
remove(_, [], []).
remove(P, [I|Is], Nis) :- 0 =:= I mod P, !, remove(P, Is, Nis).
remove(P, [I|Is], [I|Nis]) :- remove(P, Is, Nis).` },
};
