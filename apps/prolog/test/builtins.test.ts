// The built-in predicates: against the textbook's system where it has them, and against outcomes written by hand. In one of the two
// runs of `npm test` each goal has a collection at every call, and what is given up is overwritten then.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prolog } from '../src/index.ts';
import type { Options } from '../src/index.ts';
import { ask, small } from './conform.ts';
import { Prolog } from './reference.ts';

const KB = 1024, MB = 1 << 20, stress: Options = { ...small, collect: 'stress' };
/** three ways to run a goal: machine code, the interpreter, and Wasm with a collection at every call */
const WAYS = [{ engine: 'mid', plan: false, compile: stress }, { engine: 'wasm', compile: stress }, { engine: 'native' }] as const;
/** The ways take the goals in turns. In the second run of `npm test` the first way takes all of them: with its checks, optimizing a program takes three times as long as compiling and running it. */
const check = (rows: readonly (readonly [goal: string, want: string])[], program = '') => rows.forEach(([goal, want], i) => {
  const how = WAYS[process.env['TK_CHECKS'] === '1' ? 0 : i % 3];
  assert.equal(ask(program, goal, how).got, want, `${goal} on ${how.engine}`);
});
const reference = Prolog.runner(), textbook = (goals: readonly string[], program = '') => check(goals.map(goal => [goal, reference(program, goal)]), program);

test('what kind of term it is', () => textbook([
  'X = f(Y), compound(X), callable(X), \\+ ground(X), Y = 1, ground(X)', 'number(1), atomic(a), callable(a), \\+ callable(1), \\+ compound(a), compound([a])', 'float(1)', 'callable(X)', 'ground([a, f(b)|c])',
]));

test('the order of terms, and terms that are the same', () => textbook([
  'compare(O, f(X, 1), f(X, 2))', 'compare(O, f(a, b), g(a))', 'compare(O, [a], f(a, b))', 'compare(O, [a], f(b))', 'compare(O, [a], a - b)', 'compare(O, f(a, b), [a])', 'compare(O, abc, ab)', "compare(O, '', a)", "compare(O, 'é', z)", 'compare(<, 1, 2)', 'compare(O, -1, 1)', 'compare(O, 5, a)', 'compare(X, X, X)',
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
    ["atom_chars(N, [n, o, n, e]), call(N, 1)", 'error existence_error(procedure,none/1)'], ['atom_chars(N, [n, o, n, e]), call(N)', 'error existence_error(procedure,none/0)'], ['atom_chars(N, [n, e, w]), functor(S, N, 2), functor(T, N, 2), arg(1, S, 1), S = T', 'N = new, S = new(1,_A), T = new(1,_A)'], ["atom_chars(N, [w, r, i, t, e]), T =.. [N, a], call(T)", 'writes a ; N = write, T = write(a)'], ['atom_chars(N, [t, e, a]), functor(T, N, 2), functor(T, M, A), M == tea', 'N = tea, T = tea(_A,_B), M = tea, A = 2'],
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

const BAGS = 'b(1, 1). b(2, 1). b(2, 2). b(2, 2).';
// The examples of the standard, 8.10.2.4 and 8.10.3.4, and more. The textbook has neither of the two.
test('bagof/3 and setof/3', () => {
  check([
    ['bagof(X, (X=Y;X=Z), S)', 'S = [Y,Z]'],
    ['bagof(X, (X=1;X=2), S)', 'S = [1,2]'],
    ['bagof(X, (X=1;X=2), X)', 'X = [1,2]'],
    ['bagof(X, fail, S)', 'no'],
    ['bagof(1, (Y=1;Y=2), L)', 'Y = 1, L = [1] ; Y = 2, L = [1]'],
    ['bagof(f(X,Y), (X=a;Y=b), L)', 'L = [f(a,_A),f(_B,b)]'],
    ['bagof(X, Y^((X=1,Y=1);(X=2,Y=2)), S)', 'S = [1,2]'],
    ['bagof(X, Y^((X=1;Y=1);(X=2,Y=2)), S)', 'S = [1,_A,2]'],
    ['bagof(X, (Y^(X=1;Y=1);X=3), S)', 'error existence_error(procedure,(^)/2)'],
    ['bagof(X, (X=Y;X=Z;Y=1), S)', 'S = [Y,Z] ; Y = 1, S = [_A]'],
    ['bagof(X, member(X-Y, [1-f(_), 2-f(_)]), L)', 'Y = f(_A), L = [1] ; Y = f(_A), L = [2]'],
    ['bagof(X, member(X-Y, [1-1, 1-1, 1-2, 2-1, 2-2, 2-2]), L)', 'Y = 1, L = [1,1,2] ; Y = 2, L = [1,2,2]'],
    ['bagof(X, Y^Z, L)', 'error instantiation_error'],
    ['bagof(X, 1, L)', 'error type_error(callable,1)'],
    ['bagof(X, member(X,[a]), [_|a])', 'error type_error(list,[_A|a])'],
    ['setof(X, (X=1;X=2), X)', 'X = [1,2]'],
    ['setof(X, (X=2;X=1), S)', 'S = [1,2]'],
    ['setof(X, (X=2;X=2), S)', 'S = [2]'],
    ['setof(X, (X=Y;X=Z), S)', 'S = [Y,Z]'],
    ['setof(X, fail, S)', 'no'],
    ['setof(1, (Y=2;Y=1), L)', 'Y = 1, L = [1] ; Y = 2, L = [1]'],
    ['setof(f(X,Y), (X=a;Y=b), L)', 'L = [f(_A,b),f(a,_B)]'],
    ['setof(X, Y^((X=1,Y=1);(X=2,Y=2)), S)', 'S = [1,2]'],
    ['setof(X, Y^((X=1;Y=1);(X=2,Y=2)), S)', 'S = [_A,1,2]'],
    ['setof(X, (X=Y;X=Z;Y=1), S)', 'S = [Y,Z] ; Y = 1, S = [_A]'],
    ['setof(X, member(X-Y, [1-f(_), 2-f(_)]), L)', 'Y = f(_A), L = [1] ; Y = f(_A), L = [2]'],
    ['setof(X, member(X-Y, [1-1, 1-1, 1-2, 2-1, 2-2, 2-2]), L)', 'Y = 1, L = [1,2] ; Y = 2, L = [1,2]'],
    ['setof(X, member(X, [f(U,b), f(V,c)]), L)', 'L = [f(U,b),f(V,c)]'],
    ['setof(X, X^(true;4), L)', 'error type_error(callable,(true;4))'],
    ['setof(X, 1, L)', 'error type_error(callable,1)'],
    ['setof(X-Xs, setof(Y, member(X-Y, [b-1, a-2, b-0]), Xs), L)', 'L = [a-[2],b-[0,1]]'],
    ['bagof(X, member(X-Y-Z, [1-A-u, 2-B-v, 3-C-u]), L)', 'Z = u, A = Y, L = [1] ; Z = v, B = Y, L = [2] ; Z = u, C = Y, L = [3]'],
    ['bagof(X, member(X-[P,Q], [1-[A,1], 2-[B,2], 3-[C,1]]), L)', 'Q = 1, A = P, L = [1] ; Q = 2, B = P, L = [2] ; Q = 1, C = P, L = [3]'],
    ['bagof(X, a(X, Y), L)', 'Y = f(_A), L = [1,2]'], ['setof(X, a(X, Y), L)', 'Y = f(_A), L = [1,2]'], ['bagof(X, b(X, Y), L)', 'Y = 1, L = [1,1,2] ; Y = 2, L = [1,2,2]'], ['setof(X, b(X, Y), L)', 'Y = 1, L = [1,2] ; Y = 2, L = [1,2]'], ['setof(Y-L, setof(X, b(X, Y), L), S)', 'S = [1-[1,2],2-[1,2]]'],
    ['bagof(X, c(X, Y, Z), L)', 'Y = f(_A), Z = 1, L = [1,3] ; Y = f(_A), Z = 2, L = [2]'], ['bagof(X, c(X, Y, 2), L), Y = f(a)', 'Y = f(a), L = [2]'], ['bagof(X, Y^c(X, Y, Z), L)', 'Z = 1, L = [1,3] ; Z = 2, L = [2]'], ['setof(Z, X^Y^c(X, Y, Z), L)', 'L = [1,2]'], ['bagof(X, (a(X, _), throw(e)), L)', 'error e'],
  ], 'a(1, f(_)). a(2, f(_)). b(1, 1). b(1, 1). b(1, 2). b(2, 1). b(2, 2). b(2, 2). c(1, f(_), 1). c(2, f(_), 2). c(3, f(_), 1).');
  for (const goal of ['b(X, 1)', 'fail', '( b(X, 2) ; X = f(_) )', '\\+ b(3, _), b(X, 2)']) assert.equal(ask(BAGS, `bagof(X, ( ${goal} ), L)`).got.replace(/^no$/, 'L = []'), ask(BAGS, `findall(X, ( ${goal} ), L)`).got, goal);
});


test('predicates that are not in the standard', () => {
  check([
    ['forall(member(X, [1, 2]), X > 0)', 'yes'],
    ['forall(member(X, [1, 2]), X > 1)', 'no'],
    ['between(1, 3, X)', 'X = 1 ; X = 2 ; X = 3'],
    ['between(3, 1, X)', 'no'],
    ['between(1, 3, 2)', 'yes'],
    ['between(1, inf, 7)', 'yes'],
    ['between(X, 3, 1)', 'error instantiation_error'],
    ['between(1, a, X)', 'error type_error(integer,a)'],
    ['between(1, X, 2)', 'error instantiation_error'],
    ['between(134217726, inf, X)', 'X = 134217726 ; X = 134217727'],
    ['length([a, b], N)', 'N = 2'],
    ['length(L, 2)', 'L = [_A,_B]'],
    ['length([a|T], 3)', 'T = [_A,_B]'],
    ['length([a, b|T], 1)', 'no'],
    ['length([a, b|T], N), N >= 3, !', 'T = [_A], N = 3'],
    ['length(a, N)', 'no'],
    ['length([a|b], N)', 'no'],
    ['length(L, -1)', 'error domain_error(not_less_than_zero,-1)'],
    ['append([a], [b], L)', 'L = [a,b]'],
    ['append(X, Y, [a, b])', 'X = [], Y = [a,b] ; X = [a], Y = [b] ; X = [a,b], Y = []'],
    ['append(X, [b], [a, b])', 'X = [a]'],
    ['append([a|T], [c], [a, b, c])', 'T = [b]'],
    ['member(X, [a, b])', 'X = a ; X = b'],
    ['member(b, [a, b])', 'yes'],
    ['member(X, Y), !', 'Y = [X|_A]'],
    ['member(a, [])', 'no'],
    ['memberchk(X-1, [a-2, b-1, c-1])', 'X = b'],
    ['memberchk(x, [a])', 'no'],
    ['reverse([a, b, c], L)', 'L = [c,b,a]'],
    ['nth0(1, [a, b, c], X)', 'X = b'],
    ['nth1(1, [a, b, c], X)', 'X = a'],
    ['nth1(0, [a, b, c], X)', 'no'],
    ['nth0(N, [a, b], X)', 'N = 0, X = a ; N = 1, X = b'],
    ['nth1(N, [a, b, a], a)', 'N = 1 ; N = 3'],
    ['nth0(-1, [a], X)', 'error domain_error(not_less_than_zero,-1)'],
    ['nth0(a, [a], X)', 'error type_error(integer,a)'],
    ['nth0(5, [a], X)', 'no'],
    ['last([a, b, c], X)', 'X = c'],
    ['last([], X)', 'no'],
    ['select(X, [a, b, c], R)', 'X = a, R = [b,c] ; X = b, R = [a,c] ; X = c, R = [a,b]'],
    ['select(b, [a, b, c, b], R)', 'R = [a,c,b] ; R = [a,b,c]'],
    ['delete([a, b, a, c], a, L)', 'L = [b,c]'],
    ['delete([a, X, f(b)], f(_), L)', 'L = [a]'],
    ['sum_list([1, 2, 3], S)', 'S = 6'],
    ['sum_list([], S)', 'S = 0'],
    ['max_list([1, 5, 3], S)', 'S = 5'],
    ['min_list([4, 1, 3], S)', 'S = 1'],
    ['max_list([], S)', 'no'],
    ['max_list([1, a], S)', 'error type_error(evaluable,a/0)'],
    ['include(atom, [a, 1, b], L)', 'L = [a,b]'],
    ['exclude(atom, [a, 1, b], L)', 'L = [1]'],
    ['include(<(2), [1, 2, 3, 4], L)', 'L = [3,4]'],
    ['maplist(atom, [a, b])', 'yes'],
    ['maplist(atom, [a, 1])', 'no'],
    ['maplist(functor(f(a, b)), [X], [Y])', 'X = f, Y = 2'],
    ['maplist(atom_length, [ab, c], L)', 'L = [2,1]'],
    ['maplist(functor, [f(a), b], N, A)', 'N = [f,b], A = [1,0]'],
    ['maplist(=(X), [a, a])', 'X = a'],
    ['maplist(=(X), L), !', 'L = []'],
    ['maplist(nosuch, [])', 'yes'],
    ['maplist(nosuch, [a])', 'error existence_error(procedure,nosuch/1)'],
    ['maplist(atom_concat, [a, b], [c, d], L), maplist(atom_length, L, N)', 'L = [ac,bd], N = [2,2]'],
    ['foldl(plus, [1, 2, 3], 0, S)', 'S = 6'], ['maplist(plus, [1, 2], [3, 4], L), maplist(plus(1), L, M)', 'L = [4,6], M = [5,7]'], ['maplist(four, [1, 2], [a, b], L, [X|_])', 'L = [f(1),f(2)], X = a'],
  ], 'plus(X, Y, Z) :- Z is X + Y. four(X, Y, f(X), Y).');
  // The textbook has some of them in a library.
  for (const goal of ['append(X, Y, [a, b])', 'append(X, [Y|Z], [a, b, c]), Y == b', 'member(X, [a, b, a])', 'member(a, [X, b|T]), !', 'length([a, b|T], 4)', 'length(L, 2)', 'reverse([a, X, b], [Y|L])', 'select(X, [a, b, c], R)', 'select(b, L, [a, c])', 'maplist(atom, [a, 1])', 'maplist(=(X), [a, Y])', 'maplist(functor, [], L)', 'maplist(atom_length, [ab, c], L)'])
    assert.equal(ask('', goal).got, reference(':- use_module(library(lists)).', goal), goal);
});

test('a program has its own definition of a predicate that is not in the standard, and the others keep working', () => {
  const own = `append(X, Y) :- X = [Y].  append(a, b, c).  length(_, long).  print(X) :- write(<), write(X), write(>).
    member(X, L) :- append(_, X, L).  :- dynamic(last/2).`;
  check([['append(X, b, Y)', 'X = a, Y = c'], ['append(X, 1)', 'X = [1]'], ['length([], N)', 'N = long'], ['member(b, X)', 'X = c'], ['print(a)', 'writes <a> ; yes'], ['last([a], X)', 'no'],
    ['reverse([a, b], L), nth0(0, L, X), memberchk(a, L)', 'L = [b,a], X = b'], ['call(append, X, b, c), maplist(append, [Y], [1])', 'X = a, Y = [1]'], ['setof(X, member(X, c), L)', 'L = [b]'], ['atom_codes(A, "x"), G = print(A), G', 'error type_error(integer,x)']], own);
  for (const [text, message] of [['atom_length(_, _).', /atom_length\/2: is built in and cannot be defined again/], ['bagof(_, _, _).', /bagof\/3: is built in/]] as const) assert.throws(() => prolog.open(text), message);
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
  holds('length(L, 50000), term_variables(L, _), term_variables(L, _), term_variables(L, V), V == L', { heapBytes: MB });
  holds('many(0, 100000)', { heapBytes: 256 * KB });
});

test('a full table of names, texts or terms is an error of the program, and it goes on behind it', () => {
  const names = { symbolBytes: 64 * KB, textBytes: 64 * KB };
  holds('full(names(100000)), atom_codes(tea, L), atom_codes(X, L), X == tea', names, ['wasm']);
  holds('full(functors(100000)), functor(T, tea, 1), arg(1, T, x), T = tea(x)', { ...names, textBytes: MB }, ['wasm']);
  holds('long(20000, L), full(atom_chars(_, L)), atom_codes(tea, M), atom_codes(X, M), X == tea', names, ['wasm']);
  holds('list(50000, L), full(( msort(L, M), copy_term(L-M, _), copy_term(L-M, _) )), L = [50000|_]', { heapBytes: MB });
});
