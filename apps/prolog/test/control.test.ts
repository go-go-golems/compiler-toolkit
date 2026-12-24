// Control constructs and goals that are terms, compared with the textbook's complete system on every engine.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../src/index.ts';
import type { Options } from '../src/index.ts';
import { read, small, solve, Prolog } from './solve.ts';

/** the outcome as the textbook writes it: it leaves out the second argument of error/2 and numbers variables in its own way */
const same = (s: string) => s.replace(/error error\((.*),_\w*\)$/, 'error $1').replace(/_\w+/g, '_');
/** the same outcome on every engine, optimized and not, as on the textbook's system */
function agree(program: string, goals: readonly string[]) {
  const reference = Prolog.runner();
  for (const goal of goals) for (const how of [{}, { optimized: true }, { engine: 'mid' }, { options: { heapTop: 'global' } as Options }, { optimized: true, engine: 'native' }])
    assert.equal(same(solve(program, goal, { limit: 6, ...how })), same(reference(program, goal)), `${goal} ${JSON.stringify(how)}`);
}

test('a cut inside ; and -> reaches the clause around it, and one in a condition or in \\+ does not', () => agree(`p(1). p(2). p(3).
  a(X) :- ( p(X), ! ; X = 9 ).  a(10).
  b(X) :- ( ( !, fail ) -> X = 1 ; X = 2 ).  b(3).
  c(X) :- p(X), ( X > 1 -> ! ; true ).  c(7).
  d(X, Y) :- p(X), ( X = 1, fail ; X = 2, ( p(Y), ( Y = 2, ! ; Y = 3 ) ; Y = 4 ) ).  d(8, 8).
  e(X) :- p(X), \\+ ( !, fail ), ( true ; ! ).  e(5).
  f(X) :- p(X), once(( p(Y), ( Y > 1, ! ; fail ) )), call(( true ; ! )), X > 1.
  g(X, S) :- X < 10, !, ( X = 5, !, S = five ; S = small ).  g(_, large).
  h(X) :- p(X), ( p(Y), Y >= X, !, X > 0 ; fail ), p(_).
  i(X) :- ( p(X) ; ! ), ( X = 2, ! ; true ), ( ! ; true ).`,
  ['a(X)', 'b(X)', 'c(X)', 'd(X, Y)', 'e(X)', 'f(X)', 'g(5, S)', 'g(6, S)', 'g(12, S)', 'h(X)', 'i(X)', '( a(X), ! ; X = 4 )', 'a(X), ( X > 1, ! ; true )', 'p(X), \\+ X = 2, ( X = 3 -> ! ; true )']));

test('a test in front of a cut makes no choice point, although a cut inside ; follows', () => {
  const { clauses } = read('g(X, S) :- X < 10, !, ( X = 5, !, S = five ; S = small ).\ng(_, large).'), goal = read('q :- g(5, _).').clauses[0].body;
  const names = (options: Options) => compile(clauses, goal, { ...small, ...options }).program.ir.fns.map(f => f.name);
  assert.ok(!names({}).some(n => n.startsWith('g/2 or')));
  assert.ok(names({ shallow: false }).some(n => n.startsWith('g/2 or')));
});

test('the areas have to stay below 1 GB, because barriers are 28-bit integers', () => {
  assert.throws(() => compile([], read('q :- true.').clauses[0].body, { heapBytes: 1 << 30 }), /larger than 1 GB/);
});
