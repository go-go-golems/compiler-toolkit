import { test } from 'node:test';
import assert from 'node:assert/strict';
import { both, call, compile, eq, either, list, run, succeed, v } from '../src/index.ts';
import type { Goal, Row, Table } from '../src/index.ts';

const x = v('x'), y = v('y');
function evaluate(rows: Row[], body: Goal) {
  const table: Table = { params: ['a', 'b'], rows };
  const graph = compile({ names: ['x', 'y'], relations: new Map([['t', table]]), body });
  const plan = graph.get('specialized');
  const result = run(plan);
  assert.deepEqual(result.answers, run(graph.get('checked')).answers);
  return { ...result, plan };
}

test('key components preserve types, nil and duplicate row order', () => {
  const rows: Row[] = [[1n, null], ['1', 'symbol'], [1n, 'number'], [1n, null]];
  const { answers, work } = evaluate(rows, both(eq(x, 1n), call('t', x, y)));
  assert.deepEqual(answers, [[1n, null], [1n, 'number'], [1n, null]]);
  assert.equal(work.rows, 3);
  assert.equal(work.probes, 1);
});

test('full scan tests repeated variables and a mixed join cannot select a key', () => {
  const { answers, work } = evaluate([['a', 'b'], ['a', 'a'], ['b', 'b']],
    both(either(eq(x, 'a'), succeed), call('t', x, x), eq(y, x)));
  assert.deepEqual(answers, [['a', 'a'], ['a', 'a'], ['b', 'b']]);
  assert.equal(work.probes, 0);
  assert.equal(work.rows, 6);
  assert.equal(work.checks, 0);
});

test('different ground columns get separate indexes and identical keys share one', () => {
  const { plan, answers } = evaluate([['a', 'b'], ['b', 'c']],
    either(call('t', 'a', x), call('t', 'b', x), call('t', x, 'b')));
  const scans = plan.nodes.filter(n => n.kind === 'scan');
  assert.ok(scans[0].index);
  assert.equal(scans[0].index, scans[1].index);
  assert.notEqual(scans[0].index, scans[2].index);
  assert.deepEqual(answers.map(a => a[0]), ['b', 'c', 'a']);
});

test('composite key filters matching tuples, including nil and empty relations', () => {
  const goal = both(eq(x, null), eq(y, 'a'), call('t', x, y));
  const { work, answers } = evaluate([[null, 'b'], ['a', null], [null, 'a']], goal);
  assert.deepEqual(answers, [[null, 'a']]);
  assert.equal(work.rows, 1);
  assert.deepEqual(evaluate([], goal).answers, []);
  assert.deepEqual(evaluate([[1n, 2n]], call('t', list(1n), y)).answers, []);
});

test('scan proofs require every argument to have a ground atomic field', () => {
  for (const row of [['a'], ['a','b','c']])
    assert.throws(() => evaluate([row], call('t', 'a', y)), /wrong row arity in t/);
  assert.throws(() => evaluate([new Array(2)], call('t', x, y)), /expected atomic field in t/);
});
