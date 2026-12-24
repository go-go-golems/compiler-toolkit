import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engines, optimize, prolog, trace } from '../src/index.ts';
import type { Options } from '../src/index.ts';
import { CHECKS, large } from './conform.ts';

const run = (goal: string, options: Options, { optimized = false, engine = 'wasm', steps = 1 } = {}) => {
  const c = prolog.open(':- op(700, xfx, likes).\nann likes tea.\nbob likes milk.\nbob likes tea.\nfirst(G, X) :- ( call(G, X), ! ; X = none ).', { compile: { ...large, ...options } }).compile(goal);
  if (optimized) optimize(c);
  const e = engines[engine](c.program, c.at.end);
  try {
    e.start();
    for (let i = 1; i < steps; i++) e.redo();
    return trace(c, e).map(({ name, e, cp, b, tr, h }) => `${name} | ${e} ${cp} ${b} ${tr} ${h}`);
  } finally { e.close(); }
};
const FIRST = ['$query/1 | 0 $answer 0 0 1', 'first/2 | 0 $answer 0 0 3', '$or1/3 | 0 $answer 0 0 3', 'call/2 | 3 $or1/3 1.1 9 0 3', 'call/1 | 3 $or1/3 1.1 9 0 6',
  '$goal/2 | 3 $or1/3 1.1 9 0 9', 'likes/2 | 3 $or1/3 1.1 9 0 9', '$or1/3 1.1 | 3 $or1/3 1.1 17 1 9'];

test('the calls of the guide, with the registers, on every engine, optimized or not', () => {
  const heapTops = CHECKS ? ['argument', 'global'] as const : ['global', 'argument'] as const;
  for (const [i, engine] of ['mid', 'wasm', 'native'].entries())
    assert.deepEqual(run('first(likes(bob), X)', { trace: 100, heapTop: heapTops[i % 2] }, { engine, optimized: !CHECKS }), FIRST, engine);
});
test('a retry has the heap of its choice point, and the log stops when it is full', () => {
  assert.deepEqual(run('X likes tea', { trace: 100 }, { steps: 2 }), ['$query/1 | 0 $answer 0 0 1', 'likes/2 | 0 $answer 0 0 1', 'likes/2 or 2,3 #0 | 0 $answer 8 1 1', 'likes/2 or 3 #2 | 0 $answer 8 1 1']);
  assert.deepEqual(run('first(likes(bob), X)', { trace: 3 }), FIRST.slice(0, 3));
});
test('without the option there are no notes and no code for them', () => {
  assert.throws(() => run('X likes tea', {}), /compile the program with the option trace/);
  const words = (options: Options) => prolog.open('p(1).', { compile: options }).compile('p(X)').program.ir.fns.reduce((n, f) => n + f.size, 0);
  assert.equal(words({}), words({ trace: 0 }));
  assert.ok(words({}) < words({ trace: 1 }));
});
