// Errors that end a run, and terms that are hard to read back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answers, engines, prolog, solutions, Uncaught } from '../src/index.ts';
import type { Options } from '../src/index.ts';
import { ask, small } from './conform.ts';
import { text } from './reference.ts';

const run = (program: string, goal: string, engine = 'wasm', options: Options = {}) => { const c = prolog.open(program, { compile: { ...small, ...options } }).compile(goal); return { c, e: engines[engine](c.program, c.at.end) }; };

test('throw/1 ends the run with 2 from any depth, and the engine can begin again', () => {
  const program = 'p(1).\np(2).\np(3).\ndeep(0, X) :- throw(found(X, Y, [Y])).\ndeep(N, X) :- N > 0, M is N - 1, deep(M, X), true.';
  for (const engine of ['mid', 'wasm', 'native']) for (const options of [{}, { heapTop: 'global' }] as Options[]) {
    const { c, e } = run(program, 'p(X), ( X > 1 -> deep(1000, X) ; true )', engine, options);
    try {
      assert.deepEqual([e.start(), e.redo(), e.redo(), e.redo(), e.start()], [1, 2, 0, 0, 1], engine);
      assert.throws(() => answers(c, e), (x: unknown) => x instanceof Uncaught && text([x.term]) === 'found(2,_0,[_0])' && x.found.map(text).join() === '1');
      const values = solutions(c, e);
      assert.equal(text(values.next().value!), '1');
      assert.throws(() => values.next(), Uncaught);
      assert.equal(answers(c, e, 1).length, 1);           // nobody asks for the answer behind the first
    } finally { e.close(); }
  }
});

test('the outcomes of throw/1', () => {
  for (const [program, goal, want] of [['', 'X = 1 ; throw(a) ; X = 2', 'X = 1 ; error a'], ['', 'throw(X)', 'error instantiation_error'], ['p :- throw(p), q.\nq.', '( p ; true )', 'error p'], ['p(1).', '\\+ p(2), throw(e(1))', 'error e(1)']])
    assert.equal(ask(program, goal).got, want);
});

test('a long list and a deep term are read back, and a term that contains itself is an error', () => {
  const program = 'list(0, []).\nlist(N, [N|L]) :- N > 0, M is N - 1, list(M, L).\ndeep(0, z).\ndeep(N, s(X, N)) :- N > 0, M is N - 1, deep(M, X).';
  const options = { heapBytes: 1 << 24, envBytes: 1 << 24 }, list = run(program, 'list(200000, L)', 'wasm', options), deep = run(program, 'deep(200000, L)', 'wasm', options);
  let [[t]] = answers(list.c, list.e, 1), n = 0;
  for (; t.type === 'cmp'; t = t.args[1]) n++;
  assert.equal(n, 200000);
  [[t]] = answers(deep.c, deep.e, 1);
  for (n = 0; t.type === 'cmp'; t = t.args[0]) n++;
  assert.equal(n, 200000);
  for (const goal of ['X = f(X)', 'X = [a|X]', 'X = f(1, g(Y, X), Y)', 'X = f(Y), Y = [X]']) {
    const { c, e } = run('', goal);
    assert.throws(() => answers(c, e), /contains itself/, goal);
  }
  const { c, e } = run('', 'X = f(Y, Y), Y = g(Z, Z)');    // the same term twice is no circle
  assert.equal(text(answers(c, e)[0].slice(0, 1)), 'f(g(_0,_0),g(_0,_0))');
});
