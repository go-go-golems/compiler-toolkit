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
  'throw/1': 'End the run with a term as the error.',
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
