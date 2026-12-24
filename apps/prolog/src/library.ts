// The built-in predicates: their names for programs and for people, and their clauses. A name with $ is a goal in line of
// compile.ts or direct.ts, or a predicate of this file that no program can name. A clause here calls only those and names of
// SUMMARIES, so a program cannot change what the library does.
//
// Many predicates begin with a clause for the common case: different variables in the head, tests, a cut. It needs no choice
// point. The clauses behind it look for errors in the order of the standard: unknown arguments, wrong types, wrong values.

/**
 * Predicates that are not in the standard. Many programs define some of them, so the definition of a program takes the place of the
 * one here. No other clause of this file calls them, but their own clauses do.
 */
export const EXTRAS: Readonly<Record<string, string>> = {
  'append/3': 'Two lists put together to a third one, or all ways to take one apart.',
  'member/2': 'Is the term an element of the list? With a variable: each element.',
  'memberchk/2': 'The first element of a list that can be made equal to the term.',
  'length/2': 'The number of elements of a list, or a list with so many elements.',
  'reverse/2': 'A list with its elements in the opposite order.',
  'nth0/3': 'An element of a list by its number, which begins with 0, or each element with its number.',
  'nth1/3': 'An element of a list by its number, which begins with 1, or each element with its number.',
  'last/2': 'The last element of a list.',
  'select/3': 'Take one element out of a list: the element, the list, and what is left.',
  'delete/3': 'A list without the elements that can be made equal to a term.',
  'include/3': 'The elements for which a goal with one more argument succeeds.',
  'exclude/3': 'The elements for which a goal with one more argument fails.',
  'foldl/4': 'Run a goal with each element, the result so far, and the next result.',
  ...Object.fromEntries(['one list', 'two lists', 'three lists', 'four lists'].map((n, i) => [`maplist/${i + 2}`, `Run a goal with the elements of ${n} as more arguments, one position after the other.`])),
  'sum_list/2': 'The sum of a list of numbers.',
  'max_list/2': 'The greatest number of a list.',
  'min_list/2': 'The least number of a list.',
  'between/3': 'The integers from the first to the second one, which can be inf.',
  'forall/2': 'Has the second goal an answer for every answer of the first one?',
  'msort/2': 'Sort a list in the standard order, and keep all elements.',
  'print/1': 'The same as writeq/1.',
  'reset/3': 'Run a goal. If it calls shift/1 with a term that can be made equal to the second argument, go on here at once. The third one is then what is left of the goal, and 0 if there was no shift/1.',
  'shift/1': 'Go on behind the reset/3 that takes this term. To call its third argument goes on here.',
  'call_continuation/1': 'Go on with what reset/3 has taken out of a goal.',
  'abolish_all_tables/0': 'Forget the answers in all tables that are complete.',
  'freeze/2': 'Run a goal as soon as a variable has a value: before the next goal, and so before the next cut.',
  'dif/2': 'The two terms stay different. What would make them equal fails.',
  'when/2': 'Run a goal as soon as a condition holds: nonvar(X), ground(T), ?=(X, Y), or several of them with , and ;.',
  'frozen/2': 'The goals that wait for variables of a term, as one goal. true if there are none.',
};
/** Predicates that cost all others something: a program gets them only if it has their names. A name that a run makes does not find them. */
export const LATE: ReadonlySet<string> = new Set(['freeze', 'dif', 'when', 'frozen']);
/** What a program can call without defining it, with one line about each. Only the EXTRAS can be defined again. */
export const SUMMARIES: Readonly<Record<string, string>> = {
  ...EXTRAS,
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
  'bagof/3': 'The same, but fail without an answer, and give a list for each value of the variables that occur only in the goal. V^Goal: not of V.',
  'setof/3': 'The same as bagof/3 with sorted lists, in which each element occurs once.',
  'dynamic/1': 'From now on these predicates, such as p/1, can change.',
  'assertz/1': 'Add a copy of a clause behind the others of its predicate.',
  'asserta/1': 'Add a copy of a clause in front of the others of its predicate.',
  'retract/1': 'Remove the first clause that can be made equal to this one, and on going back the next one.',
  'retractall/1': 'Remove all clauses whose head can be made equal to this one.',
  'abolish/1': 'Remove a predicate such as p/1 with all its clauses.',
  'clause/2': 'Read the clauses of a predicate that can change: head and body.',
  'true/0': 'Succeed.',
  'fail/0': 'Fail.',
  'false/0': 'Fail.',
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
  'number/1': 'Is the term a number?',
  'float/1': 'Is the term a floating-point number? There are none here.',
  'compound/1': 'Has the term arguments?',
  'callable/1': 'Is the term an atom, or has it arguments?',
  'ground/1': 'Has the term no variables without a value?',
  '\\=/2': 'Succeed if two terms cannot be made equal.',
  'unify_with_occurs_check/2': 'Make two terms equal, but give no variable a term that contains it.',
  '==/2': 'Are two terms the same already?',
  '\\==/2': 'Are two terms different so far?',
  '@</2': 'Does the first term come before the second one in the standard order?',
  '@>/2': 'Does the first term come after the second one in the standard order?',
  '@=</2': 'Is the first term the same as the second one, or does it come before it?',
  '@>=/2': 'Is the first term the same as the second one, or does it come after it?',
  'compare/3': 'The order of two terms: <, = or >.',
  'sort/2': 'Sort a list in the standard order, and keep one of several equal elements.',
  'keysort/2': 'Sort a list of pairs Key-Value by their keys. Pairs with equal keys keep their order.',
  'functor/3': 'The name of a term and the number of its arguments, or a new term with these.',
  'arg/3': 'An argument of a term by its number.',
  '=../2': 'A term as a list of its name and its arguments, or the other way round.',
  'copy_term/2': 'A copy of a term with new variables.',
  'term_variables/2': 'The list of the variables in a term.',
  'atom_length/2': 'The number of characters of an atom.',
  'atom_chars/2': 'An atom as a list of characters, or the other way round.',
  'atom_codes/2': 'An atom as a list of character codes, or the other way round.',
  'char_code/2': 'The code of a character, or the other way round.',
  'number_chars/2': 'A number as a list of characters, or the other way round.',
  'number_codes/2': 'A number as a list of character codes, or the other way round.',
  'atom_concat/3': 'Two atoms put together to a third one, or all ways to take one apart.',
  'sub_atom/5': 'A part of an atom: the characters before it, its length, those after it, and the part.',
  'write/1': 'Write a term for people: with operators, without quotes.',
  'writeq/1': 'Write a term with operators and quotes, so that it can be read again.',
  'write_canonical/1': 'Write a term with quotes and without operators.',
  'nl/0': 'Begin a new line.',
  'put_char/1': 'Write a character.',
  'set_prolog_flag/2': 'Set double_quotes to codes, chars or atom. As a directive it says what "abc" stands for behind it. A goal only checks it.',
};

/** predicates of the library whose first argument always has a value */
export const BOUND: ReadonlySet<string> = new Set(['$goal/2', '$or/3', '$is/2', '$first/4', '$merge/4', '$with/5', '$rank/4', '$keep/2', '$pick/6', '$fill/3', '$pairs/1',
  '$put_chars/1', '$put_codes/1', '$chars_codes/2', '$codes_chars/2', '$layout/2', '$signed/2', '$numeral/3', '$folded/5', '$allowed/4', '$bag_of/3', '$groups/4', '$group/6', '$alike/4', '$equals/4', '$variants/4', '$numbered/3',
  '$wake/1', '$due/1', '$differ/3', '$until/2', '$when/3', '$wait_for/2', '$held/3', '$held_by/3', '$distinct/2', '$without/3', '$conjunction/2', '$joined/3', '$unconditional/3', '$asked/3']);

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

reset(G, B, R) :- '$reset'(G, B, R).
'$reset'(G, B, R) :- call(G), '$needs'(B), R = 0.
shift(B) :- '$shift'(B).
call_continuation(L) :- '$resume'(L).
'$again'(L) :- '$resume'(L).
'$guarded'(['$catch'(C, R)|L]) :- catch('$again'(L), C, R).

'$asked'(new, T, _) :- '$question'(G, V, T), '$enter'(G), '$settled'(V, T), '$answer'(T, V), fail.
'$asked'(new, T, V) :- '$close'(T, V).
'$asked'(open, T, V) :- '$await'(T, V).
'$asked'(complete, T, V) :- '$rows'(T, V).
'$close'(T, _) :- '$behind'(W, T), '$bring'(W).
'$close'(T, V) :- '$more'(T), !, '$close'(T, V).
'$close'(T, V) :- '$leads'(T), !, '$complete'(T), '$rows'(T, V).
'$close'(T, V) :- '$join'(T), '$await'(T, V).
'$bring'(W) :- '$waiting'(A, F, R, I, W), '$hand'(W, A, F, R, I).
'$hand'(W, A, F, R, I) :- '$go_on'(W, A, F), '$settled'(R, I), '$answer'(I, R), fail.
'$hand'(W, A, F, R, I) :- '$left'(W), !, '$hand'(W, A, F, R, I).
'$go_on'(W, A, F) :- '$give'(W, A), '$resume'(F).
'$await'(T, V) :- '$suspend'(T, V), fail.
'$settled'(V, _) :- ground(V), !.
'$settled'(V, T) :- '$frozen'(V, G), '$unconditional'(G, V, T).
'$unconditional'(true, _, _) :- !.
'$unconditional'(G, V, T) :- '$question'(Q, V, T), throw(error(conditional_answer(Q, G), _)).
'$rows'(T, V) :- '$first_row'(R, T), '$row'(R, V, T).
'$row'(R, V, _) :- '$last_row'(R), !, '$take'(R, V).
'$row'(R, V, _) :- '$take'(R, V).
'$row'(R, V, T) :- '$row_after'(N, R), '$row'(N, V, T).
abolish_all_tables :- '$abolish'.

'$stored'(G) :- '$first'(G, R, T), !, '$barrier'(B), '$next'(R, T, G, N), '$run_clause'(N, R, T, G, B).
'$stored'(G) :- '$changes'(G), !, fail.
'$stored'(G) :- '$none'(G).
'$run_clause'(0, R, _, G, B) :- !, '$fetch'(R, G, Body), '$goal'(Body, B).
'$run_clause'(_, R, T, G, B) :- '$open'(T), '$fetch'(R, G, Body), '$goal'(Body, B).
'$run_clause'(R, _, T, G, B) :- '$next'(R, T, G, N), '$run_clause'(N, R, T, G, B).
'$read_clause'(0, R, _, H, B, R) :- !, '$fetch'(R, H, B).
'$read_clause'(_, R, T, H, B, R) :- '$open'(T), '$fetch'(R, H, B).
'$read_clause'(R, _, T, H, B, F) :- '$next'(R, T, H, N), '$read_clause'(N, R, T, H, B, F).

clause(H, B) :- integer(B), !, '$head'(H), '$may'(callable, B).
clause(H, B) :- '$first'(H, R, T), !, '$next'(R, T, H, N), '$read_clause'(N, R, T, H, B, _).
clause(H, _) :- '$head'(H), '$static'(H), '$fixed'(access, private_procedure, H).
asserta(C) :- '$clause'(C, H, B), '$add_clause'(B, H, 0).
assertz(C) :- '$clause'(C, H, B), '$add_clause'(B, H, 1).
'$add_clause'(B, H, Z) :- '$body'(G, B), '$put_clause'(G, H, Z).
'$put_clause'('$wrong'(G), _, _) :- !, throw(error(type_error(callable, G), _)).
'$put_clause'(_, H, _) :- '$static'(H), !, '$fixed'(modify, static_procedure, H).
'$put_clause'(G, H, Z) :- '$insert'(H, G, Z).
retract(C) :- '$clause'(C, H, B), '$retract'(H, B).
'$retract'(H, B) :- '$first'(H, R, T), !, '$now'(H, W), '$next'(R, T, H, N), '$read_clause'(N, R, T, H, B, F), '$erase'(F, W).
'$retract'(H, _) :- '$static'(H), '$fixed'(modify, static_procedure, H).
retractall(H) :- '$head'(H), '$retractall'(H).
'$retractall'(H) :- '$retract'(H, _), fail.
'$retractall'(H) :- '$declare'(H).
dynamic(P) :- var(P), !, throw(error(instantiation_error, _)).
dynamic((P , Q)) :- !, dynamic(P), dynamic(Q).
dynamic([P|Q]) :- !, dynamic(P), dynamic(Q).
dynamic([]) :- !.
dynamic(P) :- '$named'(P, H), '$dynamic'(H).
'$dynamic'(H) :- '$static'(H), !, '$fixed'(modify, static_procedure, H).
'$dynamic'(H) :- '$declare'(H).
abolish(P) :- '$known'(P), '$named'(P, H), '$abolish'(H).
'$abolish'(H) :- '$retract'(H, _), fail.
'$abolish'(H) :- '$forget'(H).

'$clause'(C, _, _) :- var(C), !, throw(error(instantiation_error, _)).
'$clause'((H :- B), H1, B1) :- !, H1 = H, B1 = B, '$head'(H).
'$clause'(H, H, true) :- '$head'(H).
'$head'(H) :- callable(H), !.
'$head'(H) :- '$must'(callable, H).
'$fixed'(Action, Type, H) :- '$indicator'(I, H), throw(error(permission_error(Action, Type, I), _)).
'$named'(N / A, H) :- !, '$known'(N), '$known'(A), '$may'(integer, A), '$may'(atom, N), functor(H, N, A).
'$named'(P, _) :- throw(error(type_error(predicate_indicator, P), _)).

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
number(X) :- number(X).
float(X) :- float(X).
compound(X) :- compound(X).
callable(X) :- callable(X).
ground(X) :- '$ground'(X).
false :- fail.
X \= Y :- X = Y, !, fail.
_ \= _.
unify_with_occurs_check(X, Y) :- '$unify_checked'(X, Y).

'$known'(X) :- nonvar(X), !.
'$known'(_) :- throw(error(instantiation_error, _)).
'$must'(T, X) :- '$known'(X), '$may'(T, X).
'$may'(_, X) :- var(X), !.
'$may'(T, X) :- '$is'(T, X), !.
'$may'(T, X) :- throw(error(type_error(T, X), _)).
'$is'(atom, X) :- atom(X).
'$is'(atomic, X) :- atomic(X).
'$is'(integer, X) :- integer(X).
'$is'(number, X) :- number(X).
'$is'(compound, X) :- compound(X).
'$is'(callable, X) :- callable(X).
'$natural'(X) :- var(X), !.
'$natural'(X) :- X >= 0, !.
'$natural'(X) :- throw(error(domain_error(not_less_than_zero, X), _)).
'$items'(N, L) :- '$count'(M, L), '$proper'(M, L), N = M.
'$proper'(N, _) :- N >= 0, !.
'$proper'(N, _) :- N =:= -1, !, throw(error(instantiation_error, _)).
'$proper'(_, L) :- throw(error(type_error(list, L), _)).
'$between'(I, N, J) :- I >= N, !, I =:= N, J = I.
'$between'(I, _, I).
'$between'(I, N, J) :- K is I + 1, '$between'(K, N, J).

X == Y :- X == Y.
X \== Y :- X \== Y.
X @< Y :- X @< Y.
X @> Y :- X @> Y.
X @=< Y :- X @=< Y.
X @>= Y :- X @>= Y.
compare(O, X, Y) :- var(O), !, '$order'(P, X, Y), O = P.
compare(O, X, Y) :- '$may'(atom, O), '$relation'(O), '$order'(P, X, Y), O = P.
'$relation'(O) :- O == (<), !.
'$relation'(O) :- O == (=), !.
'$relation'(O) :- O == (>), !.
'$relation'(O) :- throw(error(domain_error(order, O), _)).

sort(L, S) :- '$items'(N, L), '$sorted'(N, one, L, _, R), S = R.
msort(L, S) :- '$items'(N, L), '$sorted'(N, all, L, _, R), S = R.
keysort(L, S) :- '$items'(N, L), '$pairs'(L), '$sorted'(N, key, L, _, R), S = R.
'$pairs'([]).
'$pairs'([P|L]) :- '$pair'(P), '$pairs'(L).
'$pair'(P) :- var(P), !, throw(error(instantiation_error, _)).
'$pair'(_-_) :- !.
'$pair'(P) :- throw(error(type_error(pair, P), _)).
'$sorted'(N, _, L, R, S) :- N < 2, !, '$first'(N, L, R, S).
'$sorted'(N, M, L, R, S) :- A is N >> 1, B is N - A, '$sorted'(A, M, L, K, X), '$sorted'(B, M, K, R, Y), '$merge'(X, Y, M, S).
'$first'(0, L, L, []).
'$first'(1, [X|L], L, [X]).
'$merge'([], Y, _, Y).
'$merge'([A|X], Y, M, S) :- '$with'(Y, A, X, M, S).
'$with'([], A, X, _, [A|X]).
'$with'([B|Y], A, X, M, S) :- '$rank'(M, A, B, O), '$pick'(O, A, X, [B|Y], M, S).
'$rank'(one, A, B, O) :- '$order'(O, A, B).
'$rank'(all, A, B, O) :- '$order'(P, A, B), '$keep'(P, O).
'$rank'(key, A-_, B-_, O) :- '$order'(P, A, B), '$keep'(P, O).
'$keep'(<, <).
'$keep'(=, <).
'$keep'(>, >).
'$pick'(<, A, X, Y, M, [A|S]) :- '$merge'(X, Y, M, S).
'$pick'(=, A, X, [_|Y], M, [A|S]) :- '$merge'(X, Y, M, S).
'$pick'(>, A, X, [B|Y], M, [B|S]) :- '$with'(Y, A, X, M, S).

functor(T, N, A) :- nonvar(T), !, '$name'(M, T), N = M, '$arity'(B, T), A = B.
functor(T, N, A) :- atom(N), integer(A), A > 0, A < 256, !, '$functor'(S, N, A), T = S.
functor(T, N, A) :- '$known'(N), '$known'(A), '$may'(atomic, N), '$may'(integer, A), '$made'(A, N, T).
'$made'(A, N, T) :- A =:= 0, !, T = N.
'$made'(A, N, _) :- '$natural'(A), '$may'(atom, N), throw(error(representation_error(max_arity), _)).
arg(I, T, X) :- integer(I), compound(T), I >= 0, !, '$arg'(Y, I, T), X = Y.
arg(I, T, _) :- '$known'(I), '$known'(T), '$may'(integer, I), '$may'(compound, T), '$natural'(I).
T =.. L :- nonvar(T), !, '$name'(N, T), '$arity'(A, T), '$arguments'(A, T, [], R), L = [N|R].
T =.. L :- '$items'(N, L), '$univ'(N, L, T).
'$arguments'(I, _, L, R) :- I =:= 0, !, R = L.
'$arguments'(I, T, L, R) :- '$arg'(X, I, T), J is I - 1, '$arguments'(J, T, [X|L], R).
'$univ'(N, _, _) :- N =:= 0, !, throw(error(domain_error(non_empty_list, []), _)).
'$univ'(N, L, T) :- N =:= 1, !, L = [F], '$must'(atomic, F), T = F.
'$univ'(N, [F|L], T) :- '$must'(atom, F), '$small'(N), A is N - 1, '$functor'(S, F, A), '$fill'(L, 1, S), T = S.
'$small'(N) :- N =< 256, !.
'$small'(_) :- throw(error(representation_error(max_arity), _)).
'$fill'([], _, _).
'$fill'([X|L], I, T) :- '$arg'(X, I, T), J is I + 1, '$fill'(L, J, T).
copy_term(T, C) :- '$side'(S), '$push'(T, S), '$ask'(S), '$copied'(C, S).
'$copied'(C, S) :- '$answers'([T], S), C = T.
term_variables(_, L) :- '$no_list'(L), !, throw(error(type_error(list, L), _)).
term_variables(T, L) :- '$free'(N, T), '$room'(N), '$listed'(T, L).
'$listed'(T, L) :- '$variables'(R, T), L = R.

write(T) :- '$tell'(write, T).
print(T) :- '$tell'(writeq, T).
writeq(T) :- '$tell'(writeq, T).
write_canonical(T) :- '$tell'(write_canonical, T).
nl :- '$tell'(write, '\n').
put_char(C) :- '$text', '$letter'(C), '$tell'(write, C).
set_prolog_flag(F, V) :- '$must'(atom, F), '$known'(V), '$flag'(F, L), '$allowed'(L, V, F, L).
'$flag'(double_quotes, [codes, chars, atom]) :- !.
'$flag'(unknown, [error]) :- !.
'$flag'(F, []) :- '$constant'(F), !.
'$flag'(F, _) :- throw(error(domain_error(prolog_flag, F), _)).
'$constant'(bounded).
'$constant'(max_integer).
'$constant'(min_integer).
'$constant'(integer_rounding_function).
'$constant'(max_arity).
'$allowed'([V|_], V, _, _) :- !.
'$allowed'([_|L], V, F, _) :- !, '$allowed'(L, V, F, any).
'$allowed'([], _, F, []) :- !, throw(error(permission_error(modify, flag, F), _)).
'$allowed'([], V, F, _) :- throw(error(domain_error(flag_value, F + V), _)).

atom_length(A, N) :- atom(A), var(N), !, '$length'(L, A), N = L.
atom_length(A, N) :- '$must'(atom, A), '$may'(integer, N), '$natural'(N), '$length'(L, A), N = L.
atom_chars(A, L) :- atom(A), !, '$length'(N, A), '$chars'(0, N, A, R), L = R.
atom_chars(A, L) :- '$may'(atom, A), '$items'(_, L), '$text', '$put_chars'(L), '$atom'(B), A = B.
atom_codes(A, L) :- atom(A), !, '$length'(N, A), '$codes'(0, N, A, R), L = R.
atom_codes(A, L) :- '$may'(atom, A), '$items'(_, L), '$text', '$put_codes'(L), '$atom'(B), A = B.
char_code(A, N) :- nonvar(A), !, '$text', '$letter'(A), '$code'(M, A, 0), N = M.
char_code(A, N) :- '$text', '$put_codes'([N]), '$atom'(B), A = B.
'$chars'(I, N, _, L) :- I >= N, !, L = [].
'$chars'(I, N, A, L) :- '$char'(C, A, I), J is I + 1, L = [C|K], '$chars'(J, N, A, K).
'$codes'(I, N, _, L) :- I >= N, !, L = [].
'$codes'(I, N, A, L) :- '$code'(C, A, I), J is I + 1, L = [C|K], '$codes'(J, N, A, K).
'$put_chars'([]).
'$put_chars'([C|L]) :- '$letter'(C), '$put_chars'(L).
'$put_codes'([]).
'$put_codes'([C|L]) :- '$number_of_letter'(C), '$put_codes'(L).
'$letter'(C) :- '$put'(C), !.
'$letter'(C) :- '$known'(C), throw(error(type_error(character, C), _)).
'$number_of_letter'(C) :- '$put_code'(C), !.
'$number_of_letter'(C) :- '$must'(integer, C), throw(error(representation_error(character_code), _)).

number_codes(N, L) :- number(N), !, '$written'(N, R), L = R.
number_codes(N, L) :- '$may'(number, N), '$items'(_, L), '$text', '$put_codes'(L), '$layout'(L, M), N = M.
number_chars(N, L) :- number(N), !, '$written'(N, R), '$codes_chars'(R, S), L = S.
number_chars(N, L) :- '$may'(number, N), '$items'(_, L), '$text', '$put_chars'(L), '$chars_codes'(L, R), '$layout'(R, M), N = M.
'$chars_codes'([], []).
'$chars_codes'([C|L], [N|R]) :- '$code'(N, C, 0), '$chars_codes'(L, R).
'$codes_chars'([], []).
'$codes_chars'([N|L], [C|R]) :- '$text', '$put_code'(N), '$atom'(C), '$codes_chars'(L, R).
'$written'(N, L) :- N < 0, !, L = [0'-|R], '$digits'(N, [], R).
'$written'(N, L) :- M is - N, '$digits'(M, [], L).
'$digits'(N, R, L) :- M is N // 10, C is 0'0 - N rem 10, '$digits_before'(M, [C|R], L).
'$digits_before'(N, R, L) :- N =:= 0, !, L = R.
'$digits_before'(N, R, L) :- '$digits'(N, R, L).
'$layout'([C|L], N) :- C =< 32, !, '$layout'(L, N).
'$layout'(L, N) :- '$signed'(L, N).
'$signed'([0'-|L], N) :- !, '$numeral'(L, -1, N).
'$signed'(L, N) :- '$numeral'(L, 1, N).
'$numeral'([0'0, 0'x|L], S, N) :- !, '$based'(L, 16, S, N).
'$numeral'([0'0, 0'o|L], S, N) :- !, '$based'(L, 8, S, N).
'$numeral'([0'0, 0'b|L], S, N) :- !, '$based'(L, 2, S, N).
'$numeral'([0'0, 0''', C|L], S, N) :- !, '$quoted'(L, C), N is S * C.
'$numeral'(L, S, N) :- '$based'(L, 10, S, N).
'$quoted'([], C) :- C =\= 0''', C =\= 0'\\, !.
'$quoted'([0'''], 0''') :- !.
'$quoted'(_, _) :- '$no_number'.
'$no_number' :- throw(error(syntax_error(illegal_number), _)).
'$based'(L, B, S, N) :- L == [], !, '$no_number'.
'$based'(L, B, S, N) :- '$folded'(L, B, S, 0, N).
'$folded'([], _, _, N, N).
'$folded'([C|L], B, S, M, N) :- '$digit'(C, D), '$below'(D, B), K is M * B + S * D, '$folded'(L, B, S, K, N).
'$digit'(C, D) :- C >= 0'0, C =< 0'9, !, D is C - 0'0.
'$digit'(C, D) :- C >= 0'a, C =< 0'f, !, D is C - 0'a + 10.
'$digit'(C, D) :- C >= 0'A, C =< 0'F, !, D is C - 0'A + 10.
'$digit'(_, _) :- '$no_number'.
'$below'(D, B) :- D < B, !.
'$below'(_, _) :- '$no_number'.

atom_concat(A, B, C) :- atom(A), atom(B), !, '$length'(N, A), '$length'(M, B), '$text', '$put_atom'(A, 0, N), '$put_atom'(B, 0, M), '$atom'(D), C = D.
atom_concat(A, B, C) :- '$known_part'(A, B, C), '$may'(atom, A), '$may'(atom, B), '$may'(atom, C), '$length'(N, C), '$parts'(A, B, C, N).
'$known_part'(_, _, C) :- nonvar(C), !.
'$known_part'(A, B, _) :- '$may'(atom, A), '$may'(atom, B), throw(error(instantiation_error, _)).
'$parts'(A, B, C, N) :- atom(A), !, '$length'(M, A), M =< N, '$part'(A, C, 0, M), '$part'(B, C, M, N).
'$parts'(A, B, C, N) :- atom(B), !, '$length'(M, B), I is N - M, I >= 0, '$part'(B, C, I, N), '$part'(A, C, 0, I).
'$parts'(A, B, C, N) :- '$between'(0, N, I), '$part'(A, C, 0, I), '$part'(B, C, I, N).
'$part'(A, B, I, J) :- '$text', '$put_atom'(B, I, J), '$atom'(C), A = C.
sub_atom(A, B, L, R, S) :- '$must'(atom, A), '$may'(atom, S), '$amount'(B), '$amount'(L), '$amount'(R), '$length'(N, A), '$sub_atom'(S, A, N, B, L, R).
'$amount'(N) :- '$may'(integer, N), '$natural'(N).
'$sub_atom'(S, A, N, B, L, R) :- atom(S), !, '$length'(L, S), K is N - L, K >= 0, '$sum'(B, R, K), '$found'(S, A, B).
'$sub_atom'(S, A, N, B, L, R) :- nonvar(B), !, K is N - B, K >= 0, '$sum'(L, R, K), J is B + L, '$part'(S, A, B, J).
'$sub_atom'(S, A, N, B, L, R) :- nonvar(L), !, K is N - L, K >= 0, '$sum'(B, R, K), J is B + L, '$part'(S, A, B, J).
'$sub_atom'(S, A, N, B, L, R) :- nonvar(R), !, K is N - R, K >= 0, '$sum'(B, L, K), '$part'(S, A, B, K).
'$sub_atom'(S, A, N, B, L, R) :- '$between'(0, N, B), K is N - B, '$sum'(L, R, K), J is B + L, '$part'(S, A, B, J).
'$sum'(X, Y, N) :- nonvar(X), !, X =< N, Y is N - X.
'$sum'(X, Y, N) :- nonvar(Y), !, Y =< N, X is N - Y.
'$sum'(X, Y, N) :- '$between'(0, N, X), Y is N - X.

bagof(T, G, L) :- '$bag'(T, G, bag, L).
setof(T, G, L) :- '$bag'(T, G, set, L).
'$bag'(_, _, _, L) :- '$no_list'(L), !, throw(error(type_error(list, L), _)).
'$bag'(T, G, M, L) :- '$inner'(G, T, H, B), '$others'(B, H, W), '$bags'(W, T, H, M, L).
'$inner'(G, B, H, C) :- nonvar(G), G = V^F, !, '$inner'(F, B-V, H, C).
'$inner'(G, B, G, B).
'$others'(B, H, W) :- term_variables(B, K), '$count'(N, K), term_variables(B-H, L), '$behind'(N, L, W).
'$behind'(N, L, W) :- N =:= 0, !, W = L.
'$behind'(N, [_|L], W) :- M is N - 1, '$behind'(M, L, W).
'$bags'([], T, H, M, L) :- !, findall(T, H, S), S = [_|_], '$bag_of'(M, S, L).
'$bags'(W, T, H, M, L) :- findall(W-T, H, S), keysort(S, P), '$groups'(P, M, W, L).
'$groups'([V-T|P], M, W, L) :- '$alike'(P, V, K, R), '$group'(R, V, [T|K], M, W, L).
'$group'([], V, K, M, W, L) :- !, W = V, '$bag_of'(M, K, L).
'$group'(_, V, K, M, V, L) :- '$bag_of'(M, K, L).
'$group'(R, _, _, M, W, L) :- '$groups'(R, M, W, L).
'$bag_of'(bag, S, S).
'$bag_of'(set, S, L) :- sort(S, L).
'$alike'(P, V, K, R) :- '$ground'(V), !, '$equals'(P, V, K, R).
'$alike'(P, V, K, R) :- '$variants'(P, V, K, R).
'$equals'([U-T|P], V, K, R) :- U == V, !, K = [T|J], '$equals'(P, V, J, R).
'$equals'(P, _, [], P).
'$variants'([], _, [], []).
'$variants'([U-T|P], V, K, R) :- '$variant'(U, V), !, U = V, K = [T|J], '$variants'(P, V, J, R).
'$variants'([X|P], V, K, [X|R]) :- '$variants'(P, V, K, R).
'$variant'(U, V) :- \+ \+ '$renamed'(U, V).
'$renamed'(U, V) :- term_variables(U, X), term_variables(V, Y), '$numbered'(X, Y, 0), U == V.
'$numbered'([], [], _).
'$numbered'(['$v'(N)|X], ['$v'(N)|Y], N) :- M is N + 1, '$numbered'(X, Y, M).

forall(C, A) :- \+ ( call(C), \+ call(A) ).
between(L, H, X) :- '$must'(integer, L), '$known'(H), '$may'(integer, X), '$last_of'(H, N), '$in'(X, L, N).
'$last_of'(inf, N) :- !, N = 134217727.
'$last_of'(infinite, N) :- !, N = 134217727.
'$last_of'(H, H) :- '$may'(integer, H).
'$in'(X, L, H) :- integer(X), !, X >= L, X =< H.
'$in'(X, L, H) :- '$between'(L, H, X).
length(L, N) :- '$amount'(N), '$count'(M, L), '$length'(M, L, N).
'$length'(M, _, N) :- M >= 0, !, N = M.
'$length'(M, L, N) :- M =:= -1, '$of_length'(N, L).
'$of_length'(N, L) :- integer(N), !, '$new'(N, L).
'$of_length'(N, L) :- '$any_length'(L, 0, N).
'$new'(N, L) :- N =:= 0, !, L = [].
'$new'(N, [_|L]) :- M is N - 1, '$new'(M, L).
'$any_length'([], N, N).
'$any_length'([_|L], I, N) :- J is I + 1, '$any_length'(L, J, N).
append([], L, L).
append([X|K], L, [X|M]) :- append(K, L, M).
member(X, [Y|L]) :- '$member'(L, X, Y).
memberchk(X, [Y|L]) :- '$member'(L, X, Y), !.
'$member'(_, X, X).
'$member'([Y|L], X, _) :- '$member'(L, X, Y).
reverse(L, R) :- '$reverse'(L, [], R).
'$reverse'([], R, R).
'$reverse'([X|L], K, R) :- '$reverse'(L, [X|K], R).
nth0(N, L, X) :- '$nth'(N, 0, L, X).
nth1(N, L, X) :- '$nth'(N, 1, L, X).
'$nth'(N, B, L, X) :- integer(N), !, '$natural'(N), I is N - B, I >= 0, '$number'(I, L, X).
'$nth'(N, B, [Y|L], X) :- '$may'(integer, N), '$numbers'(L, Y, B, N, X).
'$number'(I, [Y|_], X) :- I =:= 0, !, X = Y.
'$number'(I, [_|L], X) :- J is I - 1, '$number'(J, L, X).
'$numbers'(_, X, N, N, X).
'$numbers'([Y|L], _, I, N, X) :- J is I + 1, '$numbers'(L, Y, J, N, X).
last([X|L], Y) :- '$last'(L, X, Y).
'$last'([], X, X).
'$last'([X|L], _, Y) :- '$last'(L, X, Y).
select(X, [Y|L], R) :- '$select'(L, Y, X, R).
'$select'(L, X, X, L).
'$select'([Z|L], Y, X, [Y|R]) :- '$select'(L, Z, X, R).
delete([], _, []).
delete([Y|L], X, R) :- Y \= X, !, R = [Y|S], delete(L, X, S).
delete([_|L], X, R) :- delete(L, X, R).
sum_list(L, S) :- '$sum_list'(L, 0, S).
'$sum_list'([], S, S).
'$sum_list'([X|L], S, T) :- R is S + X, '$sum_list'(L, R, T).
max_list([X|L], M) :- Y is X, '$max_list'(L, Y, M).
'$max_list'([], M, M).
'$max_list'([X|L], N, M) :- K is max(N, X), '$max_list'(L, K, M).
min_list([X|L], M) :- Y is X, '$min_list'(L, Y, M).
'$min_list'([], M, M).
'$min_list'([X|L], N, M) :- K is min(N, X), '$min_list'(L, K, M).
include(G, L, R) :- '$include'(L, G, R).
'$include'([], _, []).
'$include'([X|L], G, R) :- ( call(G, X) -> R = [X|S] ; R = S ), '$include'(L, G, S).
exclude(G, L, R) :- '$exclude'(L, G, R).
'$exclude'([], _, []).
'$exclude'([X|L], G, R) :- ( call(G, X) -> R = S ; R = [X|S] ), '$exclude'(L, G, S).
foldl(G, L, A, B) :- '$foldl'(L, G, A, B).
'$foldl'([], _, A, A).
'$foldl'([X|L], G, A, C) :- call(G, X, A, B), '$foldl'(L, G, B, C).
maplist(G, L) :- '$maplist'(L, G).
'$maplist'([], _).
'$maplist'([X|L], G) :- call(G, X), '$maplist'(L, G).
maplist(G, K, L) :- '$maplist'(K, L, G).
'$maplist'([], [], _).
'$maplist'([X|K], [Y|L], G) :- call(G, X, Y), '$maplist'(K, L, G).
maplist(G, K, L, M) :- '$maplist'(K, L, M, G).
'$maplist'([], [], [], _).
'$maplist'([X|K], [Y|L], [Z|M], G) :- call(G, X, Y, Z), '$maplist'(K, L, M, G).
maplist(G, K, L, M, N) :- '$maplist'(K, L, M, N, G).
'$maplist'([], [], [], [], _).
'$maplist'([X|K], [Y|L], [Z|M], [U|N], G) :- call(G, X, Y, Z, U), '$maplist'(K, L, M, N, G).

'$wake'([]).
'$wake'('$woken'(_, G, R)) :- '$due'(G), '$wake'(R).
'$due'('$and'(F, G)) :- '$due'(F), '$due'(G).
'$due'('$freeze'(X, G)) :- '$freeze'(X, G).
'$due'('$dif'(D, _, _)) :- nonvar(D), !.
'$due'('$dif'(D, X, Y)) :- D = done, '$dif'(X, Y).
'$due'('$when'(D, _, _)) :- nonvar(D), !.
'$due'('$when'(D, C, G)) :- D = done, '$when'(C, G).

freeze(X, G) :- '$freeze'(X, G).
'$freeze'(X, G) :- var(X), !, '$wait'(X, '$freeze'(X, G)).
'$freeze'(_, G) :- call(G).

dif(X, Y) :- '$dif'(X, Y).
'$dif'(X, Y) :- '$unifier'(E, X, Y), '$differ'(E, X, Y).
'$differ'(different, _, _).
'$differ'([V|T], X, Y) :- G = '$dif'(_, X, Y), '$wait'(V, G), '$also'(T, G).
'$also'(T, G) :- var(T), !, '$wait'(T, G).
'$also'(_, _).

when(C, G) :- '$condition'(C), '$when'(C, G).
'$condition'(C) :- var(C), !, throw(error(instantiation_error, _)).
'$condition'(nonvar(_)) :- !.
'$condition'(ground(_)) :- !.
'$condition'(?=(_, _)) :- !.
'$condition'((A , B)) :- !, '$condition'(A), '$condition'(B).
'$condition'((A ; B)) :- !, '$condition'(A), '$condition'(B).
'$condition'(C) :- throw(error(domain_error(when_condition, C), _)).
'$when'(C, G) :- '$until'(C, V), '$when'(V, C, G).
'$when'([], _, G) :- call(G).
'$when'([X|V], C, G) :- '$wait_for'([X|V], '$when'(_, C, G)).
'$wait_for'([], _).
'$wait_for'([X|V], G) :- '$wait'(X, G), '$wait_for'(V, G).
'$until'(nonvar(X), V) :- ( var(X) -> V = [X] ; V = [] ).
'$until'(ground(T), V) :- term_variables(T, W), ( W = [X|_] -> V = [X] ; V = [] ).
'$until'(?=(X, Y), V) :- '$unifier'(E, X, Y), ( E = [_|_] -> term_variables(X-Y, V) ; V = [] ).
'$until'((A , B), V) :- '$until'(A, W), ( W = [] -> '$until'(B, V) ; V = W ).
'$until'((A ; B), V) :- '$until'(A, W), ( W = [] -> V = [] ; '$until'(B, U), '$either'(U, W, V) ).
'$either'([], _, []) :- !.
'$either'(U, W, V) :- '$append'(W, U, V).
'$append'([], L, L).
'$append'([X|K], L, [X|M]) :- '$append'(K, L, M).

frozen(T, G) :- '$frozen'(T, H), G = H.
'$frozen'(T, G) :- term_variables(T, V), '$held'(V, L, []), '$distinct'(L, K), '$conjunction'(K, G).
'$held'([], L, L).
'$held'([X|V], L, R) :- '$waiting'(G, X), '$held_by'(G, L, K), '$held'(V, K, R).
'$held_by'([], L, L).
'$held_by'('$and'(F, G), L, R) :- '$held_by'(F, L, K), '$held_by'(G, K, R).
'$held_by'('$freeze'(X, G), [_-freeze(X, G)|L], L).
'$held_by'('$dif'(D, X, Y), L, R) :- var(D), '$unifier'(E, X, Y), E = [_|_], !, L = [D-dif(X, Y)|R].
'$held_by'('$dif'(_, _, _), L, L).
'$held_by'('$when'(D, C, G), L, R) :- var(D), !, L = [D-when(C, G)|R].
'$held_by'('$when'(_, _, _), L, L).
'$distinct'([], []).
'$distinct'([D-G|L], [G|M]) :- '$without'(L, D, K), '$distinct'(K, M).
'$without'([], _, []).
'$without'([E-_|L], D, M) :- E == D, !, '$without'(L, D, M).
'$without'([P|L], D, [P|M]) :- '$without'(L, D, M).
'$conjunction'([], true).
'$conjunction'([G|L], C) :- '$joined'(L, G, C).
'$joined'([], G, G).
'$joined'([F|L], G, (G , C)) :- '$joined'(L, F, C).
`;
