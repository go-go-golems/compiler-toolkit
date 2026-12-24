// The control predicates: their names for programs and for people, and their clauses. A name with $ is a goal in line of
// compile.ts, or a predicate of this file that no program can name. A clause here calls only those and names of
// SUMMARIES, so a program cannot change what the library does.

/** What a program can call without defining it, with one line about each. None of it can be defined again. */
export const SUMMARIES: Readonly<Record<string, string>> = {
  ',/2': 'Run both goals, one after the other.',
  ';/2': 'Run the first goal, and for more answers the second one. With -> in front: if, then, else.',
  '->/2': 'If the first goal has an answer, take the first one and run the second goal.',
  '!/0': 'Remove the choices that the clause has left open.',
  'call/1': 'Run a term as a goal. A cut in it ends there.',
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(n => [`call/${n + 1}`, `Run a goal with ${n === 1 ? 'one more argument' : n + ' more arguments'}.`])),
  'once/1': 'Run a goal for its first answer only.',
  '\\+/1': 'Succeed if the goal has no answer.',
  'catch/3': 'Run a goal. If it throws a term that can be made equal to the second argument, run the third one instead.',
  'throw/1': 'Leave all goals up to the catch/3 that takes this term. If there is none, the run ends with it as the error.',
  'findall/3': 'Collect copies of a term, one for each answer of a goal.',
  'dynamic/1': 'From now on these predicates, such as p/1, can change.',
  'assertz/1': 'Add a copy of a clause behind the others of its predicate.',
  'asserta/1': 'Add a copy of a clause in front of the others of its predicate.',
  'retract/1': 'Remove the first clause that can be made equal to this one, and on going back the next one.',
  'retractall/1': 'Remove all clauses whose head can be made equal to this one.',
  'abolish/1': 'Remove a predicate such as p/1 with all its clauses.',
  'clause/2': 'Read the clauses of a predicate that can change: head and body.',
  'true/0': 'Succeed.',
  'fail/0': 'Fail.',
  '=/2': 'Make two terms equal by giving values to variables.',
  'is/2': 'Compute the value of an expression.',
  '</2': 'Is the value of the first expression less than that of the second?',
  '>/2': 'Is the value of the first expression greater than that of the second?',
  '=</2': 'Is the value of the first expression at most that of the second?',
  '>=/2': 'Is the value of the first expression at least that of the second?',
  '=:=/2': 'Do two expressions have the same value?',
  '=\\=/2': 'Do two expressions have different values?',
  'var/1': 'Is the term a variable without a value?',
  'nonvar/1': 'Is the term anything but a variable without a value?',
  'atom/1': 'Is the term an atom?',
  'integer/1': 'Is the term an integer?',
  'atomic/1': 'Is the term an atom or a number?',
};

/** predicates of the library whose first argument always has a value, because `$body` has made it */
export const BOUND: ReadonlySet<string> = new Set(['$goal/2', '$or/3']);

export const LIBRARY = String.raw`
call(G) :- nonvar(G), !, '$barrier'(B), '$body'(H, G), '$goal'(H, B).
call(_) :- throw(error(instantiation_error, _)).
call(F, A) :- '$add'(G, F, A), call(G).
call(F, A, B) :- '$add'(G, F, A, B), call(G).
call(F, A, B, C) :- '$add'(G, F, A, B, C), call(G).
call(F, A, B, C, D) :- '$add'(G, F, A, B, C, D), call(G).
call(F, A, B, C, D, E) :- '$add'(G, F, A, B, C, D, E), call(G).
call(F, A, B, C, D, E, H) :- '$add'(G, F, A, B, C, D, E, H), call(G).
call(F, A, B, C, D, E, H, I) :- '$add'(G, F, A, B, C, D, E, H, I), call(G).
once(G) :- call(G), !.
\+ G :- call(G), !, fail.
\+ _.

'$goal'(!, B) :- !, '$cut'(B).
'$goal'((X , Y), B) :- !, '$goal'(X, B), '$goal'(Y, B).
'$goal'((X ; Y), B) :- !, '$or'(X, Y, B).
'$goal'((C -> T), B) :- !, '$once'(C), '$goal'(T, B).
'$goal'('$unknown'(I), _) :- !, throw(error(existence_error(procedure, I), _)).
'$goal'('$wrong'(G), _) :- !, throw(error(type_error(callable, G), _)).
'$goal'(G, _) :- '$run'(G).
'$once'(C) :- '$barrier'(B), '$goal'(C, B), !.
'$or'((C -> T), E, B) :- !, '$ite'(C, T, E, B).
'$or'(X, _, B) :- '$goal'(X, B).
'$or'(_, Y, B) :- '$goal'(Y, B).
'$ite'(C, T, _, B) :- '$once'(C), !, '$goal'(T, B).
'$ite'(_, _, E, B) :- '$goal'(E, B).
'$none'(G) :- '$indicator'(I, G), throw(error(existence_error(procedure, I), _)).

throw(E) :- nonvar(E), !, '$throw'(E).
throw(_) :- '$throw'(error(instantiation_error, _)).

catch(G, C, R) :- '$in_findall'(S), '$catch'(G, C, R, S).
'$catch'(G, _, _, _) :- '$barrier'(Before), '$newest'(Frame), call(G), '$leave'(Frame, Before).
'$catch'(_, C, R, S) :- '$thrown', '$ask', '$caught'(C, R, S).
'$caught'(C, R, S) :- '$ball'(E, S), '$handle'(E, C, R).
'$handle'(E, E, R) :- !, call(R).
'$handle'(E, _, _) :- '$throw'(E).
findall(_, _, L) :- '$no_list'(L), !, throw(error(type_error(list, L), _)).
findall(T, G, L) :- '$side'(S), '$findall'(T, G, L, S).
'$findall'(T, G, _, S) :- call(G), '$push'(T, S), fail.
'$findall'(_, _, L, S) :- '$ask'(S), '$collected'(L, S).
'$collected'(L, S) :- '$answers'(R, S), L = R.

'$stored'(G) :- '$first'(G, R, T), !, '$barrier'(B), '$next'(R, T, G, N), '$run_clause'(N, R, T, G, B).
'$stored'(G) :- '$changes'(G), !, fail.
'$stored'(G) :- '$none'(G).
'$run_clause'(0, R, _, G, B) :- !, '$fetch'(R, G, Body), '$goal'(Body, B).
'$run_clause'(_, R, T, G, B) :- '$open'(T), '$fetch'(R, G, Body), '$goal'(Body, B).
'$run_clause'(R, _, T, G, B) :- '$next'(R, T, G, N), '$run_clause'(N, R, T, G, B).
'$read_clause'(0, R, _, H, B, R) :- !, '$fetch'(R, H, B).
'$read_clause'(_, R, T, H, B, R) :- '$open'(T), '$fetch'(R, H, B).
'$read_clause'(R, _, T, H, B, F) :- '$next'(R, T, H, N), '$read_clause'(N, R, T, H, B, F).

clause(H, B) :- integer(B), !, '$head'(H), throw(error(type_error(callable, B), _)).
clause(H, B) :- '$first'(H, R, T), !, '$next'(R, T, H, N), '$read_clause'(N, R, T, H, B, _).
clause(H, _) :- '$head'(H), '$static'(H), '$fixed'(access, private_procedure, H).
asserta(C) :- '$parts'(C, H, B), '$add_clause'(B, H, 0).
assertz(C) :- '$parts'(C, H, B), '$add_clause'(B, H, 1).
'$add_clause'(B, H, Z) :- '$body'(G, B), '$put_clause'(G, H, Z).
'$put_clause'('$wrong'(G), _, _) :- !, throw(error(type_error(callable, G), _)).
'$put_clause'(_, H, _) :- '$static'(H), !, '$fixed'(modify, static_procedure, H).
'$put_clause'(G, H, Z) :- '$insert'(H, G, Z).
retract(C) :- '$parts'(C, H, B), '$retract'(H, B).
'$retract'(H, B) :- '$first'(H, R, T), !, '$next'(R, T, H, N), '$read_clause'(N, R, T, H, B, F), '$erase'(F).
'$retract'(H, _) :- '$static'(H), '$fixed'(modify, static_procedure, H).
retractall(H) :- '$head'(H), '$retractall'(H).
'$retractall'(H) :- '$retract'(H, _), fail.
'$retractall'(H) :- '$declare'(H).
dynamic(P) :- var(P), !, throw(error(instantiation_error, _)).
dynamic((P , Q)) :- !, dynamic(P), dynamic(Q).
dynamic([P|Q]) :- !, dynamic(P), dynamic(Q).
dynamic([]) :- !.
dynamic(P) :- '$named'(P, N, A), '$dynamic'(N, A).
'$dynamic'(N, A) :- '$skeleton'(H, N, A), !, '$dynamic'(H).
'$dynamic'(_, _).
'$dynamic'(H) :- '$static'(H), !, '$fixed'(modify, static_procedure, H).
'$dynamic'(H) :- '$declare'(H).
abolish(P) :- '$named'(P, N, A), '$abolish'(N, A).
'$abolish'(N, A) :- '$skeleton'(H, N, A), !, '$abolish'(H).
'$abolish'(_, _).
'$abolish'(H) :- '$retract'(H, _), fail.
'$abolish'(H) :- '$forget'(H).

'$parts'(C, _, _) :- var(C), !, throw(error(instantiation_error, _)).
'$parts'((H :- B), H1, B1) :- !, H1 = H, B1 = B, '$head'(H).
'$parts'(H, H, true) :- '$head'(H).
'$head'(H) :- var(H), !, throw(error(instantiation_error, _)).
'$head'(H) :- integer(H), !, throw(error(type_error(callable, H), _)).
'$head'(_).
'$fixed'(Action, Type, H) :- '$indicator'(I, H), throw(error(permission_error(Action, Type, I), _)).
'$named'(P, _, _) :- var(P), !, throw(error(instantiation_error, _)).
'$named'(N1 / A1, N, A) :- !, N = N1, A = A1, '$name'(N, A).
'$named'(P, _, _) :- throw(error(type_error(predicate_indicator, P), _)).
'$name'(N, _) :- var(N), !, throw(error(instantiation_error, _)).
'$name'(_, A) :- var(A), !, throw(error(instantiation_error, _)).
'$name'(N, A) :- integer(A), !, '$atom'(N), '$arity'(A).
'$name'(_, A) :- throw(error(type_error(integer, A), _)).
'$atom'(N) :- atom(N), !.
'$atom'(N) :- throw(error(type_error(atom, N), _)).
'$arity'(A) :- A >= 0, A =< 255, !.
'$arity'(A) :- A < 0, !, throw(error(domain_error(not_less_than_zero, A), _)).
'$arity'(_) :- throw(error(representation_error(max_arity), _)).

X = X.
true.
fail :- fail.
X is E :- X is '$eval'(E).
X < Y :- '$eval'(X) < '$eval'(Y).
X > Y :- '$eval'(X) > '$eval'(Y).
X =< Y :- '$eval'(X) =< '$eval'(Y).
X >= Y :- '$eval'(X) >= '$eval'(Y).
X =:= Y :- '$eval'(X) =:= '$eval'(Y).
X =\= Y :- '$eval'(X) =\= '$eval'(Y).
var(X) :- var(X).
nonvar(X) :- nonvar(X).
atom(X) :- atom(X).
integer(X) :- integer(X).
atomic(X) :- atomic(X).
`;
