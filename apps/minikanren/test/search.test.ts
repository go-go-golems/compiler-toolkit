import { test } from 'node:test';
import assert from 'node:assert/strict';
import { both, call, compile, either, eq, fresh, list, pair, run, v } from '../src/index.ts';
import type { Query, Relation, SearchOptions } from '../src/index.ts';

const q = v('q'), x = v('x'), xs = v('xs'), rest = v('rest');
const loop = call('loop');
const rules = new Map<string, Relation>([
  ['loop', { params: [], body: loop }],
  ['repeat', { params: ['x'], body: either(eq(x, 'hit'), call('repeat', x)) }],
  ['drop', { params: ['xs', 'x'], body: either(eq(xs, pair(x, null)), fresh(['rest'],
    eq(xs, pair('skip', rest)), call('drop', rest, x))) }],
]);

function search(query: Query, options: SearchOptions = {}) {
  const graph = compile(query);
  const checked = run(graph.get('checked'), options);
  const result = run(graph.get('specialized'), options);
  assert.deepEqual(result.answers, checked.answers);
  assert.equal(result.stopped, checked.stopped);
  return result;
}

test('divergence cannot starve another recursive branch', () => {
  const result = search({ names: ['q'], relations: rules, body: either(loop, call('repeat', q)) },
    { limit: 2 });
  assert.deepEqual(result.answers, [['hit'], ['hit']]);
  assert.equal(result.stopped, 'limit');
  // Two initial calls, two loop turns and one resumed repeat.
  assert.equal(result.work.calls, 5);
});

test('a divergent second conjunct yields to later solutions of the first', () => {
  const relations = new Map(rules);
  relations.set('continue', { params: ['x'], body: either(both(eq(x, 'bad'), loop), eq(x, 'ok')) });
  const result = search({ names: ['q'], relations, body: both(
    either(eq(q, 'bad'), eq(q, 'ok')), call('continue', q)) }, { limit: 1 });
  assert.deepEqual(result.answers, [['ok']]);
});

test('recursive invocation and return retain caller and callee variables separately', () => {
  const data = list('skip', 'skip', 'left');
  const result = search({ names: ['q'], relations: rules, body: fresh(['x', 'xs'],
    call('drop', data, x), call('drop', list('skip', 'right'), xs), eq(q, list(x, xs))) });
  assert.deepEqual(result.answers, [[list('left', 'right')]]);
  assert.equal(result.stopped, 'exhausted');
});

test('recursive calls cannot bind a variable to a list containing itself', () => {
  const result = search({ names: ['q'], relations: rules, body: call('drop', list('skip', list(q)), q) });
  assert.deepEqual(result.answers, []);
  assert.ok(result.work.checks);
});

test('zero demand consumes no instructions and a bounded prefix stops before the next row', () => {
  const relations = new Map([['t', { params: ['x'], rows: [['a'], ['b']] }]]);
  const query = { names: ['q'], relations, body: call('t', q) };
  assert.equal(search(query, { limit: 0 }).work.steps, 0);
  assert.equal(search(query, { maxSteps: 0 }).work.steps, 0);
  const prefix = search(query, { limit: 1 });
  assert.deepEqual(prefix.answers, [['a']]);
  assert.equal(prefix.work.rows, 1);
  assert.deepEqual(search(query).answers, [['a'], ['b']]);
});

test('a step budget preserves answers already observed', () => {
  const query = { names: ['q'], relations: rules, body: call('repeat', q) };
  const prefix = search(query, { limit: 1 });
  const result = search(query, { maxSteps: prefix.work.steps });
  assert.deepEqual(result.answers, prefix.answers);
  assert.equal(result.stopped, 'steps');
});
