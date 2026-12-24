// The built-in predicates: their names for programs and for people, and their clauses. A name with $ is a goal in line of
// compile.ts or direct.ts, or a predicate of this file that no program can name. A clause here calls only those and names of
// SUMMARIES, so a program cannot change what the library does.
//
// Many predicates begin with a clause for the common case: different variables in the head, tests, a cut. It needs no choice
// point. The clauses behind it look for errors in the order of the standard: unknown arguments, wrong types, wrong values.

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
  'msort/2': 'Sort a list in the standard order, and keep all elements.',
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
  'print/1': 'The same as writeq/1.',
  'writeq/1': 'Write a term with operators and quotes, so that it can be read again.',
  'write_canonical/1': 'Write a term with quotes and without operators.',
  'nl/0': 'Begin a new line.',
  'put_char/1': 'Write a character.',
  'set_prolog_flag/2': 'Set double_quotes to codes, chars or atom. As a directive it says what "abc" stands for behind it. A goal only checks it.',
};

/** predicates of the library whose first argument always has a value */
export const BOUND: ReadonlySet<string> = new Set(['$goal/2', '$or/3', '$is/2', '$first/4', '$merge/4', '$with/5', '$rank/4', '$keep/2', '$pick/6', '$fill/3', '$pairs/1',
  '$put_chars/1', '$put_codes/1', '$chars_codes/2', '$codes_chars/2', '$layout/2', '$signed/2', '$numeral/3', '$folded/5', '$allowed/4']);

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
`;
