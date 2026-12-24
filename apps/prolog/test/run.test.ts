// The host's side: answers one by one, predicates without clauses, and places in the text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answers, compile, engines, solutions, SourceError } from '../src/index.ts';
import { load, text } from './reference.ts';

const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, trailBytes: 1 << 16 };
test('the next answer is searched when it is asked for', () => {
  const { clauses, goals } = load('p(1). p(2). p(N) :- p(N).', 'p(X)'), c = compile(clauses, goals, small), e = engines.wasm(c.program, c.at.end);
  const run = solutions(c, e);
  assert.deepEqual([run.next().value, run.next().value].map(v => text(v as any)), ['1', '2']);
  assert.equal(answers(c, e, 0).length, 0);
  assert.equal(answers(c, e, 3).map(text).join(), '1,2,1');
});
test('a call to a dynamic predicate without clauses fails', () => {
  const { clauses, goals } = load('p(X) :- q(X). p(3).', 'p(X)');
  assert.throws(() => compile(clauses, goals, small), /no clauses for q\/1/);
  const c = compile(clauses, goals, { ...small, dynamic: ['q/1'] });
  for (const engine of ['mid', 'wasm']) assert.equal(answers(c, engines[engine](c.program, c.at.end)).map(text).join(), '3');
});
test('a refused clause is named with its place', () => {
  const { clauses, goals } = load("'$p'(1).", 'true');
  assert.throws(() => compile([{ ...clauses[0], at: { line: 7, column: 3 } }], goals, small), (e: unknown) => e instanceof SourceError && e.at?.line === 7 && /line 7, column 3: \$p\/1/.test(e.message));
});
