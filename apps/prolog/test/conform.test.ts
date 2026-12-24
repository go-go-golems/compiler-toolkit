// The textbook's conformance table, and the programs of the benchmark, from text to the text of the answers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prolog } from '../src/index.ts';
import type { Term } from '../src/index.ts';
import { PROGRAMS } from '../bench/programs.mjs';
import { ask } from './conform.ts';
import type { Outcome } from './conform.ts';
import { load, Prolog, text } from './reference.ts';
import type { Row } from './reference.ts';

const { TABLE } = Prolog;

/** the questions that have another outcome so far, with the package that will change it */
const LATER: Record<string, readonly string[]> = {
  'P5, output and flags': ["write('Hello'), nl", 'write(a), fail', 'q(X), write(X), fail', 'set_prolog_flag(double_quotes, maybe)', 'set_prolog_flag(max_arity, 3)'],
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
