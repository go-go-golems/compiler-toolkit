% Random programs in SWI-Prolog. Each term t(Number, Clauses, q(Goal, Answer)) of the first file gives, in the second
% file, its number, how it ended, how many answers there are, and the answers in order.
:- module(fuzz, [go/2]).
:- set_prolog_flag(double_quotes, codes).
go(In, Out) :-
    open(In, read, S), open(Out, write, O),
    repeat, read_term(S, T, []), ( T == end_of_file -> ! ; one(T, O), fail ),
    close(S), close(O).
one(t(I, Cs, q(G, A)), O) :-
    atom_concat(m, I, M), add_import_module(M, user, start), set_module(M:base(user)),
    ( member((H :- _), Cs), functor(H, N, Ar), M:discontiguous(N/Ar), M:dynamic(N/Ar), fail ; true ),
    ( member(C, Cs), M:assertz(C), fail ; true ),
    nb_setval(as, []), nb_setval(n, 0), nb_setval(e, finished),
    catch(( call_with_inference_limit(answers(M:G, A), 60000, R), ( R == inference_limit_exceeded -> nb_setval(e, limit(inferences)) ; true ) ), E, err(E)),
    nb_getval(as, L0), reverse(L0, L), nb_getval(e, End),
    format(O, "~w~n~q~n", [I, End]), length(L, Len), format(O, "~w~n", [Len]),
    ( member(X, L), format(O, "~w~n", [X]), fail ; true ).
answers(G, A) :- call(G), text(A, T), nb_getval(as, L), nb_setval(as, [T|L]), nb_getval(n, N), N1 is N + 1, nb_setval(n, N1), N1 >= 25, !, nb_setval(e, more).
answers(_, _).
err(error(syntax_error(_), _)) :- !, nb_setval(e, error(syntax_error)).
err(error(occurs_check(_, _), _)) :- !, nb_setval(e, cycle).
err(error(resource_error(R), _)) :- !, nb_setval(e, limit(R)).
err(error(F, _)) :- !, text(F, T), nb_setval(e, error(T)).
err(E) :- text(E, T), nb_setval(e, ball(T)).
text(T, S) :- copy_term(T, C), term_variables(C, Vs), name(Vs), with_output_to(atom(S), write_term(C, [quoted(true), ignore_ops(true), numbervars(true)])).
name([]). name(['$VAR'('_')|T]) :- name(T).
