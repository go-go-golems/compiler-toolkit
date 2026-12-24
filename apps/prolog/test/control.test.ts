// Cuts in every position, compared with the textbook's complete system, and what goals that are terms need of the machine.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../src/index.ts';
import type { Options } from '../src/index.ts';
import { agree, build, read, small, solve } from './solve.ts';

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

const steps = { envBytes: 1 << 17, choiceBytes: 1 << 17, trailBytes: 1 << 17, heapBytes: 1 << 28 };
test('a million steps through goals that are terms need no stack and leave no choice point', () => {
  for (const body of ['M is N - 1, G = loop(M), call(G)', 'M is N - 1, G = (N > 0 -> true ; fail), call(G), call(loop, M)', 'M is N - 1, G = (N < 0), \\+ G, once((G ; true)), loop(M)'])
    assert.equal(solve(`loop(0) :- !.\nloop(N) :- ${body}.`, 'loop(1000000)', { optimized: true, options: steps }), 'yes', body);
});

test('the symbols need their room only if a goal can be a term', () => {
  const at = (goal: string, options: Options = {}) => build('p(1).', goal, options).c.at;
  assert.equal(at('p(X)').heap, at('p(X)').symbols);
  assert.equal(at('G = p(X), G').heap - at('G = p(X), G').symbols, 1 << 20);
  const names = Array.from({ length: 5000 }, (_, i) => `n${i}`);
  assert.throws(() => at(`G = f(${names.slice(0, 200)}, [${names}]), G`, { symbolBytes: 1 << 16 }), /names: more than symbolBytes has room for/);
});

test('a test in front of a cut makes no choice point, although a cut inside ; follows', () => {
  const { clauses } = read('g(X, S) :- X < 10, !, ( X = 5, !, S = five ; S = small ).\ng(_, large).'), goal = read('q :- g(5, _).').clauses[0].body;
  const names = (options: Options) => compile(clauses, goal, { ...small, ...options }).program.ir.fns.map(f => f.name);
  assert.ok(!names({}).some(n => n.startsWith('g/2 or')));
  assert.ok(names({ shallow: false }).some(n => n.startsWith('g/2 or')));
});

test('the areas have to stay below 1 GB, because barriers are 28-bit integers', () => {
  assert.throws(() => compile([], read('q :- true.').clauses[0].body, { heapBytes: 1 << 30 }), /larger than 1 GB/);
});
