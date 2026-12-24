// The textbook's conformance table, and the programs of the benchmark, from text to the text of the answers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prolog } from '../src/index.ts';
import type { Term } from '../src/index.ts';
import { PROGRAMS } from '../bench/programs.mjs';
import { ask, TABLE } from './conform.ts';
import type { Outcome, Row } from './conform.ts';
import { load, text } from './reference.ts';

/** the questions that have another outcome so far, with the package that will change it */
const LATER: Record<string, readonly string[]> = {
  'P3, the other part of this ticket': [
    'p(X)', 't(X)', 'q(X), !', 'q(X), call(!)', 'call((q(X), !))', '( q(X), X > 1 -> true ; X = 9 )', '( fail -> X = 1 ; q(X) )', '( q(X), X > 5 -> true )', '( q(X), ! ; X = 9 )', 'once(q(X))', '\\+ q(X), X = 7', '\\+ \\+ q(X)',
    'G = (q(X), X > 1), G', 'call((fail, 1))', 'call((write(a), 1))', 'call(1)', 'call(X)', 'call((fail, call(1)))', '\\+ no_such', 'append(X, [Y], [a, b])', 'append(X, Y, [a])', 'map(size, [7, 50, 300], L)', 'throw(X)', 'no_such(1)',
  ],
  'P4, errors and findall/3': [
    'findall(X-Y, (q(X), X > 1), L)', 'findall(X, r(5), L)', 'findall(X, q(X), [A|B])', 'findall(X, G, L)', 'findall(X, fail, a)', 'total([3, 4], S)', 'total([3, abc, 4], S)', 'total([3, N, 4], S)',
    'catch(throw(oops), X, true)', 'catch((X = 1, throw(bad(X))), bad(Y), true)', 'catch(throw(a), b, true)', 'catch(member(X, [1, 2]), _, true), X > 1, throw(late)', 'catch(( q(X), X > 1, throw(big) ), big, X = 0)',
    'X is Y + 1', 'X is foo + 1', 'X is foo(1)', 'X is 1 // 0',
  ],
  'P5, built-in predicates and functions': [
    'X is 2 ^ 3 ^ 2', 'X is -7 rem 2', 'X is max(2, 3)', "write('Hello'), nl", 'write(a), fail', 'q(X), write(X), fail', 'set_prolog_flag(double_quotes, maybe)', 'set_prolog_flag(max_arity, 3)',
    "atom_length('ab c', N)", 'atom_length(X, N)', 'atom_length(X, foo)', 'atom_length(3, N)', 'atom_length(ab, foo)', 'atom_length(ab, -1)', 'atom_length(ab, 3)',
    "atom_chars(X, [a, '1'])", 'atom_chars(ab, L), atom_codes(ab, C)', 'atom_chars(X, [a, B])', 'atom_chars(X, [a, f(b)])', 'char_code(C, 98)', "number_chars(N, ['3', x])",
    'z @< a(z)', 'b(1) @< a(1, 1)', 'a == b', 'X == X', 'X == Y', 'compare(O, 3, 3)', 'compare(O, f(a, c), f(b, a))', 'compare(1, a, b)', 'compare(less, a, b)', 'sort([c, a|_], L)', 'sort([1, 1], L)',
    'compound(+1)', 'compound([a])', 'compound([])', 'callable((a, 3))', 'callable(3)', 'copy_term(f(X, Y, X), T)', 'f(a, B) =.. L', 'T =.. [f, a]', 'T =.. L', 'T =.. [f|a]', 'T =.. []',
    'functor(f(a, b), N, A)', 'functor(T, f, 2)', 'functor(T, 3, 0)', 'functor([a], N, A)', 'functor(T, N, 3)', 'functor(T, f, a)', 'functor(T, f(a), 1)', 'functor(T, f, -1)',
    'arg(2, f(a, b), X)', 'arg(3, f(a, b), X)', 'arg(N, f(a), X)', 'arg(1, a, X)', 'arg(a, f(a), X)',
  ],
  'no package: floats': [
    'X = 1.5e3', '1.0 @< 1', '2.0 @< 1', '1 @< 2.0', '1 == 1.0', '1 =:= 1.0', 'sort([b, 1, f(a), X, 2.0, a, f(a), g(a), f(b, a)], L)', 'atomic(1.5)', 'integer(1.0)', 'number(1.0)', 'functor(T, 1.5, 1)',
    'X is 7 / 2', 'X is 1 + 2.0', 'X is 7 mod 2.0',
  ],
  'no package: modules': ['foo:no_such(1)', 'route(a, R)', 'start(X)', 'help(X)', 'routes:help(X)', 'edge(X, Y)', 'maplist(help, L)', 'maplist(routes:help, [X])', 'length(L, 2)'],
};
const later = new Set(Object.values(LATER).flat());
type Result = Row & Outcome;
const run = (rows: readonly Row[], options = {}): Result[] => rows.map(r => ({ ...r, ...ask(r.program ?? '', r.goal, options) }));
const show = (r: Result) => `${r.program ?? ''} ?- ${r.goal} | expected ${r.expect} | got ${r.got}`;

test('the outcome of every question that is not left to a later package', () => {
  const results = run(TABLE), right = results.filter(r => r.got === r.expect);
  assert.deepEqual(results.filter(r => r.got !== r.expect && !later.has(r.goal)).map(show), []);
  assert.deepEqual(right.filter(r => later.has(r.goal)).map(r => r.goal), [], 'these are answered now: take them off the list');
  assert.equal(right.length + later.size, TABLE.length);
  const count = (by: Outcome['by']) => right.filter(r => r.by === by).length;
  console.log(`${right.length} of ${TABLE.length} questions: ${count('engine')} on the engine, ${count('host')} by the reader and the writer`);
  const rest = right.filter(r => r.by === 'engine');
  assert.deepEqual(run(rest, { engine: 'mid', plan: false }).filter(r => r.got !== r.expect).map(show), []);
  assert.deepEqual(run(rest.filter(r => r.group === 'control'), { engine: 'native' }).filter(r => r.got !== r.expect).map(show), []);
});

for (const [name, { p, q }] of Object.entries(PROGRAMS)) test(`${name}, from text: the answers of the book's machine`, () => {
  const { vars, machine } = load(p, q), want: string[] = [], program = prolog.open(p);
  while (machine.next()) want.push(text(machine.values(vars)));
  const values = (bindings: ReadonlyMap<string, Term>) => text(vars.map(v => bindings.get(v.name)!));
  assert.deepEqual(program.query(q).all().map(a => values(a.bindings)), want);
});
