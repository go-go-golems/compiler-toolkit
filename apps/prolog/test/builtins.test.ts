// The built-in predicates: against the textbook's system where it has them, and against outcomes written by hand. Every goal also
// runs with a collection at every call, and what is given up is overwritten then.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Options } from '../src/index.ts';
import { ask, small } from './conform.ts';
import { Prolog } from './reference.ts';

const KB = 1024, MB = 1 << 20, stress: Options = { ...small, collect: 'stress' };
/** three ways to run a goal: machine code, the interpreter, and Wasm with a collection at every call */
const WAYS = [{ engine: 'wasm', compile: stress }, { engine: 'native' }, { engine: 'mid', plan: false, compile: stress }] as const;
/** The goals are taken in turns by the ways, but the first way runs all of them. */
const check = (rows: readonly (readonly [goal: string, want: string])[], program = '') => rows.forEach(([goal, want], i) => {
  for (const how of new Set([WAYS[0], WAYS[i % 3]])) assert.equal(ask(program, goal, how).got, want, `${goal} on ${how.engine}`);
});
const reference = Prolog.runner(), textbook = (goals: readonly string[], program = '') => check(goals.map(goal => [goal, reference(program, goal)]), program);

test('what kind of term it is', () => textbook([
  'X = f(Y), compound(X), callable(X), \\+ ground(X), Y = 1, ground(X)', 'number(1), atomic(a), callable(a), \\+ callable(1), \\+ compound(a), compound([a])', 'float(1)', 'callable(X)', 'ground([a, f(b)|c])',
]));

test('the order of terms, and terms that are the same', () => textbook([
  'compare(O, f(X, 1), f(X, 2))', 'compare(O, f(a, b), g(a))', 'compare(O, [a], f(a, b))', 'compare(O, abc, ab)', "compare(O, '', a)", "compare(O, 'é', z)", 'compare(<, 1, 2)', 'compare(O, -1, 1)', 'compare(O, 5, a)', 'compare(X, X, X)',
  'compare(a, 1, 2)', 'compare(1, 1, 2)', 'f(X, Y) == f(X, Y)', 'f(X) == f(Y)', 'X \\== Y, X = Y, X == Y', '[a, b] == [a, b]', '[a, b] @< [a, c], a @=< a, b @>= a, \\+ a @> a', 'X @< a, X @< 1', 'G = (X @< f(X)), G',
]));

test('sorting', () => {
  textbook(['sort([c-1, b, 3, a-1, "x", 1, b], L)', 'sort([a, a, a], L)', 'sort([], L)', 'sort([X, 1, X], L)', 'sort([b|_], L)', 'sort([b|c], L)', 'sort(X, L)', 'sort([2, 1], [1|T])', 'sort([2, 1], [2|T])']);
  check([
    ['msort([b, a, c, a, 1, f(x)], L)', 'L = [1,a,a,b,c,f(x)]'], ['keysort([b-1, a-2, b-0, a-1, c-9], L)', 'L = [a-2,a-1,b-1,b-0,c-9]'], ['keysort([f(X)-1, f(X)-2], L)', 'L = [f(X)-1,f(X)-2]'],
    ['keysort([b-1|_], L)', 'error instantiation_error'], ['keysort([b-1, a], L)', 'error type_error(pair,a)'], ['keysort([b-1, X], L)', 'error instantiation_error'], ['keysort(a, L)', 'error type_error(list,a)'],
  ]);
});

test('terms and their parts', () => {
  textbook([
    'functor(f(a, b), N, A)', 'functor([a], N, A)', 'functor(a, N, A)', 'functor(1, N, A)', 'functor(T, foo, 3)', "functor(T, '.', 2)", 'functor(T, foo, 0)', 'functor(T, 5, 0)', 'functor(T, foo, 300)', 'functor(T, foo, -1)', 'functor(T, foo(a), 1)', 'functor(T, foo, a)', 'functor(T, 5, 1)', 'functor(T, N, 3)', 'functor(T, foo, N)',
    'functor(T, foo, 255), functor(T, N, A), arg(255, T, x), arg(255, T, Y), T = f(_)', 'arg(1, f(a, b), X)', 'arg(3, f(a, b), X)', 'arg(0, f(a, b), X)', 'arg(2, [a, b], X)', 'arg(-1, f(a), X)', 'arg(a, f(a), X)', 'arg(X, f(a), Y)', 'arg(1, a, X)', 'arg(1, X, a)', 'arg(1, f(X), g(Y)), Y = 1',
    'f(X, b) =.. L', '[a] =.. L', 'a =.. L', '1 =.. L', 'T =.. [f, a, X]', "T =.. ['.', a, []]", 'T =.. [a]', 'T =.. [1]', 'T =.. [f(a)]', 'T =.. []', 'T =.. [1, 2]', 'T =.. [X, 2]', 'T =.. [f|X]', 'T =.. [f|x]', 'T =.. X', 'f(a, X) =.. [N, Y|Z]',
    'copy_term(f(X, [Y|X], a), T)', 'copy_term(X, Y), X = 1', 'copy_term(f(X), f(a)), X = b', 'copy_term(a, b)', 'X \\= a', 'f(X) \\= g(X)', 'f(X, X) \\= f(a, b)', 'unify_with_occurs_check(X, f(X))', 'unify_with_occurs_check(f(X, Y), f(Y, g(X)))', 'unify_with_occurs_check(f(X, a), f(b, Y))', 'unify_with_occurs_check(X, X)',
  ]);
  check([
    ['term_variables(f(X, g(Y, X), Z), L)', 'L = [X,Y,Z]'], ['term_variables(f(a), L)', 'L = []'], ['term_variables(X, [Y|Z])', 'Y = X, Z = []'], ['term_variables(f(X), a)', 'error type_error(list,a)'], ['term_variables(f(X), [_|a])', 'error type_error(list,[_A|a])'], ['X = f(Y), term_variables(X-Z, L), Y = 1', 'X = f(1), Y = 1, L = [1,Z]'],
  ]);
});

test('atoms and numbers as texts', () => {
  textbook([
    "atom_length('😀b', L)", "atom_length('', L)", 'atom_length(X, L)', 'atom_length(1, L)', 'atom_length(abc, a)', 'atom_length(abc, -1)', 'atom_length(abc, 4)', "atom_chars('a b', L)", 'atom_chars([], L)', 'atom_chars(X, [])', "atom_chars(X, ['1', a])", 'atom_chars(X, [a|Y])', 'atom_chars(X, [a, Y])', 'atom_chars(X, [a, bc])', 'atom_chars(X, [a, 1])', 'atom_chars(X, a)', 'atom_chars(1, L)', 'atom_chars(f(x), L)', 'atom_chars(abc, [X|T])',
    "atom_codes('😀b', L)", "atom_codes(X, [0'a, 128512])", "atom_codes(X, [0'a, -1])", "atom_codes(X, [0'a, b])", 'char_code(X, Y)', 'char_code(ab, Y)', 'char_code(X, a)', 'char_code(X, -1)', 'char_code(X, 0x1F600)', 'char_code(a, X)', 'char_code(a, 98)',
    "number_chars(X, [' ', '1'])", "number_chars(X, ['0', b, '1', '0'])", "number_chars(X, ['0', b, '2'])", "number_chars(X, ['4', '2'])", 'number_chars(0, L)', 'number_chars(-120, L)', 'number_chars(a, L)', 'number_chars(X, [a|Y])', 'number_chars(X, [1])', "number_chars(X, ['12'])", 'number_chars(X, [])', "number_chars(12, ['1'|T])",
  ]);
  check([
    ['atom_concat(ab, cd, X)', 'X = abcd'], ['atom_concat(X, cd, abcd)', 'X = ab'], ['atom_concat(ab, X, abcd)', 'X = cd'], ['atom_concat(X, Y, abc)', "X = '', Y = abc ; X = a, Y = bc ; X = ab, Y = c ; X = abc, Y = ''"], ['atom_concat(X, abcde, abc)', 'no'], ['atom_concat(b, X, abc)', 'no'],
    ['atom_concat(X, Y, Z)', 'error instantiation_error'], ['atom_concat(f(X), Y, Z)', 'error type_error(atom,f(_A))'], ['atom_concat(X, Y, 3)', 'error type_error(atom,3)'], ["atom_concat('', '', X)", "X = ''"],
    ['sub_atom(abcab, B, 2, A, ab)', 'B = 0, A = 3 ; B = 3, A = 0'], ['sub_atom(abcab, B, L, A, ab)', 'B = 0, L = 2, A = 3 ; B = 3, L = 2, A = 0'], ['sub_atom(abc, 1, 1, A, S)', 'A = 1, S = b'], ['sub_atom(abc, B, 2, A, S)', 'B = 0, A = 1, S = ab ; B = 1, A = 0, S = bc'], ['sub_atom(abc, B, L, 0, S)', "B = 0, L = 3, S = abc ; B = 1, L = 2, S = bc ; B = 2, L = 1, S = c ; B = 3, L = 0, S = ''"],
    ['sub_atom(ab, B, L, A, S)', "B = 0, L = 0, A = 2, S = '' ; B = 0, L = 1, A = 1, S = a ; B = 0, L = 2, A = 0, S = ab ; B = 1, L = 0, A = 1, S = '' ; B = 1, L = 1, A = 0, S = b ; B = 2, L = 0, A = 0, S = ''"], ['sub_atom(X, B, L, A, S)', 'error instantiation_error'], ['sub_atom(abc, B, L, A, 3)', 'error type_error(atom,3)'], ['sub_atom(abc, -1, L, A, S)', 'error domain_error(not_less_than_zero,-1)'], ['sub_atom(abc, 5, L, A, S)', 'no'], ['sub_atom(abc, 0, a, A, S)', 'error type_error(integer,a)'],
    ["number_codes(X, [10, 0' , 0'-, 0'1, 0'2])", 'X = -12'], ["number_codes(X, [0'0, 0'x, 0'1, 0'F])", 'X = 31'], ["number_codes(X, [0'0, 39, 0'a])", 'X = 97'], ["number_codes(X, [0'0, 39, 39, 39])", 'X = 39'], ["number_codes(X, [0'1, 0' ])", 'error syntax_error'], ["number_codes(X, [0'-, 0' , 0'1])", 'error syntax_error'], ['number_codes(-134217728, L), number_codes(X, L)', 'L = [45,49,51,52,50,49,55,55,50,56], X = -134217728'],
    ["atom_chars('134217728', L), number_chars(X, L)", 'error evaluation_error(int_overflow)'], ["atom_chars('99999999999999999999', L), number_chars(X, L)", 'error evaluation_error(int_overflow)'],
  ]);
});

test('a name that is made while the program runs is the same atom as everywhere else', () => {
  check([
    ['atom_chars(X, [t, e, a]), X = tea, X == tea', 'X = tea'], ['atom_chars(X, [n, e, w]), atom_concat(n, ew, Y), X == Y', 'X = new, Y = new'], ['atom_chars(X, [n, e, w]), \\+ X = tea, X @< tea, new2 @> X', 'X = new'],
    ["( atom_chars(X, [n, e, w]), fail ; atom_chars(Y, [n, e, w]), atom_concat(n, ew, Z), Y == Z )", 'Y = new, Z = new'], ['atom_chars(N, [w, o, r, d]), call(N, X, 2)', 'N = word, X = bob'], ["atom_chars(N, [w, o, r, d]), T =.. [N, X, 1], T", 'N = word, T = word(tea,1), X = tea'],
    ["atom_chars(N, [n, o, n, e]), call(N, 1)", 'error existence_error(procedure,none/1)'], ["atom_chars(N, [w, r, i, t, e]), T =.. [N, a], call(T)", 'writes a ; N = write, T = write(a)'], ['atom_chars(N, [t, e, a]), functor(T, N, 2), functor(T, M, A), M == tea', 'N = tea, T = tea(_A,_B), M = tea, A = 2'],
    ["catch(( atom_chars(X, [n, e, w]), throw(f(X)) ), f(Y), true), atom_length(Y, L)", 'Y = new, L = 3'], ["findall(X, ( word(W, N), atom_concat(W, s, X) ), L)", 'L = [teas,bobs]'], ["atom_chars(X, [n, e, w]), writeq(X-'New')", "writes new-'New' ; X = new"],
  ], 'word(tea, 1). word(bob, 2).');
});

test('arithmetic', () => {
  textbook(['X is abs(-5) + sign(-3) + min(2, 3) + max(2, 3)', 'X is -7 div 2 + -7 // 2', 'X is 7 mod -2 + 7 rem -2', 'X is 5 div 0', 'X is 5 mod 0', 'X is 2 ^ 10 + 3 ** 4', 'X is (-2) ^ 27', 'X is 1 ^ (-1) + (-1) ^ (-3) + 0 ^ 0', 'X is + 3', 'T =.. [max, 1, 2], X is T', 'Y = a, X is abs(Y)', 'X is abs(Y)', 'X is foo(1) + a', 'X = 3, Y is X + X * X - 1']);
  check([
    ['X is 5 /\\ 3, Y is 5 \\/ 3, Z is xor(5, 3), U is \\ 5', 'X = 1, Y = 7, Z = 6, U = -6'], ['X is 1 << 26, Y is -100 >> 3, Z is -100 >> 40', 'X = 67108864, Y = -13, Z = -1'], ['X is 1 << 27', 'error evaluation_error(int_overflow)'], ['X is 1 << 40', 'error evaluation_error(int_overflow)'], ['X is (134217727 << 3) >> 3', 'X = 134217727'],
    ['Y = 3, X is (1 << Y) + (100 >> Y) + (16 << (- Y))', 'Y = 3, X = 22'], ['X is 2 ^ 27', 'error evaluation_error(int_overflow)'], ['X is 2 ^ (-1)', 'error type_error(float,2)'], ['X is 0 ^ (-1)', 'error type_error(float,0)'], ['X is 134217727 + 1', 'error evaluation_error(int_overflow)'],
  ]);
});

test('output comes in the order of the goals, and answers and errors behind it', () => {
  textbook(["write('Hello'), nl", "writeq('Hello'), print('B c'), write_canonical(1 + [a])", 'write(a), throw(b)', 'catch((write(a), throw(b)), X, (write(X), nl))', 'G = write(a), call(G), G', '( write(a) ; write(b) ), write(c), fail', '\\+ write(a)', 'findall(X, ( word(X, _), write(X) ), L)', 'word(X, _), write(X)',
    'set_prolog_flag(double_quotes, maybe)', 'set_prolog_flag(double_quotes, atom)', 'set_prolog_flag(max_arity, 3)', 'set_prolog_flag(X, 3)', 'set_prolog_flag(a, X)', 'set_prolog_flag(1, a)', 'set_prolog_flag(nosuch, a)', 'set_prolog_flag(bounded, true)'], 'word(tea, 1). word(bob, 2).');
  check([['write(f(X, Y, X)), X = 1, write(X)', 'writes f(_A,_B,_A)1 ; X = 1'], ["put_char(a), put_char('\\n')", 'writes a\n ; yes'], ['put_char(ab)', 'error type_error(character,ab)'], ['put_char(X)', 'error instantiation_error'], ['write(a), put_char(1)', 'writes a ; error type_error(character,1)']]);
});

const BUILD = `list(0, []) :- !.  list(N, [N|T]) :- M is N - 1, list(M, T).
  down(0, L, L) :- !.  down(N, L, R) :- M is N - 1, down(M, [N|L], R).
  left(0, X, X) :- !.  left(N, X, f(T, a)) :- M is N - 1, left(M, X, T).
  right(0, X, X) :- !.  right(N, X, f(a, T)) :- M is N - 1, right(M, X, T).
  sum(0, 0) :- !.  sum(N, X + 1) :- M is N - 1, sum(M, X).
  names(0) :- !.  names(N) :- number_codes(N, L), atom_codes(_, [0'x|L]), M is N - 1, names(M).
  functors(0) :- !.  functors(N) :- number_codes(N, L), atom_codes(A, [0'x|L]), functor(_, A, 3), M is N - 1, functors(M).
  long(0, []) :- !.  long(N, [a|T]) :- M is N - 1, long(M, T).
  many(N, N) :- !.  many(I, N) :- I < N, atom_chars(tea, _), sort([b, a], _), J is I + 1, many(J, N).
  full(G) :- catch(G, error(resource_error(memory), _), true).`;
const large: Options = { ...small, collect: true, heapBytes: undefined, envBytes: undefined, choiceBytes: undefined, sideBytes: undefined };
const holds = (goal: string, options: Options, engines: readonly ('wasm' | 'native')[] = ['wasm', 'native']) => {
  for (const engine of engines) assert.equal(ask(`${BUILD}\n  t :- ${goal}.`, 't', { engine, compile: { ...large, ...options } }).got, 'yes', `${goal} on ${engine}`);
};

test('terms nested a million deep: no function calls itself', () => {
  for (const deep of ['left', 'right']) holds(`N = 1000000, ${deep}(N, X, S), ${deep}(N, Y, T), \\+ S == T, compare(O, S, T), O = (<), S = T, S == T, X == Y, \\+ ground(S), X = 1, ground(T), copy_term(S, C), C == S`, {});
  for (const deep of ['left', 'right']) holds(`N = 1000000, ${deep}(N, X, S), ${deep}(N, Y, T), term_variables(S-T, [V, W]), V == X, W == Y, unify_with_occurs_check(S, T), \\+ unify_with_occurs_check(X, S), S \\= a`, {});
  holds('sum(1000000, X), Y is X, Y = 1000000', {});
});

test('room: lists that are longer than a chunk may write, in a heap that is too small for much garbage', () => {
  const heapBytes = 4 * MB;
  holds('list(100000, L), sort(L, [1, 2, 3|_]), msort(L, [1|_]), \\+ msort(L, [_, 1|_])', { heapBytes: 8 * MB });
  holds('long(60000, L), atom_chars(A, L), atom_length(A, 60000), atom_chars(A, M), M == L, atom_concat(A, A, B), atom_length(B, 120000), sub_atom(B, 119999, 1, 0, a)', { heapBytes });
  holds('list(60000, L), down(60000, [], M), \\+ L == M, functor(T, f, 255), T =.. [_|K], term_variables([K, L, K], V), V == K', { heapBytes });
  holds('many(0, 100000)', { heapBytes: 256 * KB });
});

test('a full table of names, texts or terms is an error of the program, and it goes on behind it', () => {
  const names = { symbolBytes: 64 * KB, textBytes: 64 * KB };
  holds('full(names(100000)), atom_codes(tea, L), atom_codes(X, L), X == tea', names);
  holds('full(functors(100000)), functor(T, tea, 1), arg(1, T, x), T = tea(x)', { ...names, textBytes: MB });
  holds('long(20000, L), full(atom_chars(_, L)), atom_codes(tea, M), atom_codes(X, M), X == tea', names);
  holds('list(50000, L), full(( msort(L, M), copy_term(L-M, _), copy_term(L-M, _) )), L = [50000|_]', { heapBytes: MB });
});
