// Cuts in every position, compared with the textbook's complete system, and what goals that are terms need of the machine.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prolog } from '../src/index.ts';
import type { Options } from '../src/index.ts';
import { agree, ask, CHECKS, MANY, small } from './conform.ts';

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

const steps = { envBytes: 1 << 17, choiceBytes: 1 << 17, heapBytes: 1 << 28 };
test('a million steps through goals that are terms need no stack and leave no choice point', () => {
  const program = ['G = loop0(M), call(G)', 'G = (N > 0 -> true ; fail), call(G), call(loop1, M)', 'G = (N < 0), \\+ G, once((G ; true)), loop2(M)'].map((body, i) => `loop${i}(0) :- !.\nloop${i}(N) :- M is N - 1, ${body}.`).join('\n');
  assert.deepEqual(ask(program, ['loop0(1000000)', 'loop1(1000000)', 'loop2(1000000)'], { plan: CHECKS ? false : undefined, compile: steps }).map(r => r.got), ['yes', 'yes', 'yes']);
});

test('arguments behind the seventh', () => agree(MANY.program, MANY.goals));

test('the symbols need their room only if a goal can be a term, or an error of arithmetic can name one', () => {
  const at = (goal: string, options: Options = {}) => prolog.open('p(1).', { compile: { ...small, ...options } }).compile(goal).at;
  assert.equal(at('p(X)').heap, at('p(X)').symbols);
  for (const goal of ['G = p(X), G', 'X is 1', 'p(X), X < 2']) assert.equal(at(goal).heap - at(goal).symbols, 1 << 20);
  const names = Array.from({ length: 5000 }, (_, i) => `n${i}`);
  assert.throws(() => at(`G = f(${names.slice(0, 200)}, [${names}]), G`, { symbolBytes: 1 << 16 }), /names: more than symbolBytes has room for/);
});

test('a test in front of a cut makes no choice point, although a cut inside ; follows', () => {
  const program = 'g(X, S) :- X < 10, !, ( X = 5, !, S = five ; S = small ).\ng(_, large).';
  const names = (options: Options) => prolog.open(program, { compile: { ...small, ...options } }).compile('g(5, _)').program.ir.fns.map(f => f.name);
  assert.ok(!names({}).some(n => n.startsWith('g/2 or')));
  assert.ok(names({ shallow: false }).some(n => n.startsWith('g/2 or')));
});

test('the areas have to stay below 1 GB, because barriers are 28-bit integers', () => {
  assert.throws(() => prolog.open('', { compile: { heapBytes: 1 << 30 } }).compile('true'), /larger than 1 GB/);
});
