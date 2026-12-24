% One row of the book's table in SWI-Prolog: load a program text, read a goal, and collect up to 6 answers, the output
% and the error, in the words of the table's outcomes.
:- module(driver, [row/3]).
:- set_prolog_flag(double_quotes, string).
:- use_module(library(readutil)).
:- use_module(library(terms)).

row(Program, Goal, Outcome) :-
    catch(load_text(Program), E, true),
    ( nonvar(E) -> kind(E, K), format(string(Outcome), "LOAD ~w", [K]) ; run(Goal, Outcome) ).

load_text("") :- !.
load_text(Text) :-
    open_string(Text, S),
    call_cleanup(load_clauses(S), close(S)).
load_clauses(S) :-
    read_term(S, T, [module(user)]),
    ( T == end_of_file -> true ; clause_or_directive(T), load_clauses(S) ).
clause_or_directive((:- D)) :- !, ( user:D -> true ; true ).
clause_or_directive(C) :- user:assertz(C).

run(GoalText, Outcome) :-
    string_concat(GoalText, " .", T1),
    catch(( open_string(T1, S), read_term(S, G, [variable_names(Vs), module(user)]), Err0 = none ), E0, Err0 = E0),
    ( Err0 \== none
    -> kind(Err0, K), format(string(Outcome), "error ~w", [K])
    ;  nb_setval(answers, []), nb_setval(count, 0), nb_setval(end, no),
       with_output_to(string(Out), collect(G, Vs)),
       nb_getval(answers, As0), reverse(As0, As), nb_getval(end, End),
       finish(Out, As, End, Outcome) ).

collect(G, Vs) :-
    catch(call_with_inference_limit(( call(user:G), note(Vs) ; true ), 2000000, R), E, (kind(E, K), nb_setval(end, error(K)))),
    ( R == inference_limit_exceeded -> nb_setval(end, stopped) ; true ).
note(Vs) :-
    text(Vs, T), nb_getval(answers, L), nb_setval(answers, [T|L]),
    nb_getval(count, N), N1 is N + 1, nb_setval(count, N1),
    ( N1 >= 6 -> nb_setval(end, more) ; fail ).

text(Vs0, T) :-
    copy_term(Vs0, Vs1), exclude(unbound(Vs1), Vs1, Vs),
    term_variables(Vs, Free), name_all(Free, 0),
    maplist(one, Vs, Ts), ( Ts == [] -> T = "yes" ; atomic_list_concat(Ts, ', ', T0), atom_string(T0, T) ).
unbound(_, _=V) :- var(V).
name_all([], _).
name_all(['$VAR'(A)|T], N) :- C is 0'A + N, char_code(L, C), atom_concat('_', L, A), N1 is N+1, name_all(T, N1).
one(N=V, T) :- with_output_to(string(S0), write_term(V, [quoted(true), numbervars(true), priority(699), portray(false)])),
    ( atom(V), current_op(_, _, V), V \== [], V \== {} -> format(string(S), "(~w)", [S0]) ; S = S0 ), format(atom(T), "~w = ~w", [N, S]).

finish(Out, As, End, Outcome) :-
    ( Out == "" -> P1 = [] ; string_concat("writes ", Out, W), P1 = [W] ),
    ( As == [] -> P2 = [] ; atomic_list_concat(As, ' ; ', A), P2 = [A] ),
    ( End = error(K) -> format(string(X), "error ~w", [K]), P3 = [X] ; End == more -> P3 = ["..."] ; End == stopped -> P3 = ["does not end"] ; As == [] -> P3 = ["no"] ; P3 = [] ),
    append([P1, P2, P3], L), atomic_list_concat(L, ' ; ', O), atom_string(O, Outcome).

kind(error(syntax_error(_), _), 'syntax_error') :- !.
kind(error(F, _), T) :- !, with_output_to(string(T), write_term(F, [quoted(true), max_depth(0)])).
kind(E, T) :- with_output_to(string(T), write_term(E, [quoted(true)])).
