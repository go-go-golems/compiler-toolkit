import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { both, call, compile, either, eq, fresh, list, pair, run, show, succeed, v } from '../src/index.ts';
import type { Goal, Relation } from '../src/index.ts';

// Mirror ticket CTK-MK-002's hosted miniKanren programs. All bounded
// cases have a unique answer sequence independent of sibling scheduling.
const q = v('q'), x = v('x'), y = v('y'), z = v('z');
const a = v('a'), d = v('d'), t = v('t');
const relations = new Map<string, Relation>([
  ['append', { params: ['x', 'y', 'z'], body: either(
    both(eq(x, null), eq(y, z)),
    fresh(['a', 'd', 't'], eq(x, pair(a, d)), eq(z, pair(a, t)), call('append', d, y, t))) }],
  ['reverse', { params: ['x', 'y'], body: either(
    both(eq(x, null), eq(y, null)),
    fresh(['a', 'd', 't'], eq(x, pair(a, d)), call('reverse', d, t), call('append', t, list(a), y))) }],
  ['even', { params: ['x'], body: either(eq(x, null),
    fresh(['a', 'd'], eq(x, pair(a, d)), call('odd', d))) }],
  ['odd', { params: ['x'], body: fresh(['a', 'd'], eq(x, pair(a, d)), call('even', d)) }],
  ['loop', { params: [], body: both(succeed, call('loop')) }],
  ['left', { params: ['x'], body: either(call('left', x), eq(x, 'again')) }],
  ['keep', { params: ['x'], body: either(both(eq(x, 'bad'), call('loop')), eq(x, 'ok')) }],
]);

const cases: Record<string, Goal> = {
  split: fresh(['x', 'y'], call('append', x, y, list('a', 'b', 'c')), eq(q, list(x, y))),
  open: fresh(['x', 'y', 'z'], call('append', x, y, z), eq(q, list(x, y, z))),
  reverse: call('reverse', list('a', 'b', 'a', 'c'), q),
  even: call('even', q),
  odd: call('odd', q),
  left: call('left', q),
  sibling: either(call('loop'), eq(q, 'ok')),
  conjunction: both(either(eq(q, 'bad'), eq(q, 'ok')), call('keep', q)),
};
const reference: Record<string, string[]> = JSON.parse(readFileSync(new URL('./recursive.json', import.meta.url), 'utf8'));

test('recursive fixture covers every reference query', () => {
  assert.deepEqual(Object.keys(cases).sort(), Object.keys(reference).sort());
});

for (const [name, body] of Object.entries(cases)) {
  test('recursive hosted miniKanren: ' + name, () => {
    const graph = compile({ names: ['q'], body, relations });
    const expected = reference[name];
    const finite = name === 'split' || name === 'reverse';
    const options = finite ? {} : { limit: expected.length };
    const checked = run(graph.get('checked'), options);
    const optimized = run(graph.get('specialized'), options);
    assert.equal(checked.stopped, finite ? 'exhausted' : 'limit');
    assert.equal(optimized.stopped, checked.stopped);
    assert.deepEqual(optimized.answers, checked.answers);
    assert.deepEqual(checked.answers.map(row => show(row[0])), expected);
  });
}

test('an open recursive argument invalidates an index inferred from a ground initial call', () => {
  const relations = new Map<string, Relation>([
    ['table', { params: ['x', 'y'], rows: [['a', 'first'], ['b', 'second']] }],
    ['pick', { params: ['x', 'y'], body: either(
      call('table', x, y), fresh(['z'], call('pick', z, y))) }],
  ]);
  const graph = compile({ names: ['q'], relations, body: call('pick', 'a', q) });
  const plan = graph.get('specialized');
  const scan = plan.nodes.find(n => n.kind === 'scan');
  assert.ok(scan && !scan.index);
  // One initial answer plus both rows at the next level.
  const actual = run(plan, { limit: 3 });
  assert.deepEqual(actual.answers, [['first'], ['first'], ['second']]);
  assert.deepEqual(actual.answers, run(graph.get('checked'), { limit: 3 }).answers);
});

test('open variables in a recursive structure remain subject to the occurs check', () => {
  const relations = new Map<string, Relation>([
    ['bind', { params: ['x', 'y'], body: either(eq(x, y), call('bind', pair('a', y), y)) }],
  ]);
  const graph = compile({ names: ['q'], relations, body: call('bind', 'a', q) });
  for (const stage of ['checked', 'specialized'] as const) {
    const plan = graph.get(stage);
    // Inspect the first recursive attempt before proceeding to the next call.
    const initial = run(plan, { limit: 1 });
    const result = run(plan, { maxSteps: initial.work.steps + plan.nodes.length });
    assert.equal(result.stopped, 'steps');
    assert.deepEqual(result.answers, [['a']]);
    assert.ok(result.work.checks);
  }
});

test('independent plan demand, duplicate answer prefixes and a fresh query after recursive search', () => {
  const graph = compile({ names: ['q'], relations, body: cases.left });
  const stages = graph.stages();
  assert.deepEqual(stages.filter(s => s.label !== undefined).map(s => s.name), ['checked', 'specialized']);
  assert.ok(stages.every(s => s.help().summary && s.runs === 0));
  const firstPlan = graph.get('checked');
  assert.equal(graph.get('checked'), firstPlan);
  const first = run(firstPlan, { limit: 1 });
  assert.equal(first.stopped, 'limit');
  assert.deepEqual(first.answers, [['again']]);
  const limit = reference.left.length;
  const prefix = run(firstPlan, { limit });
  assert.deepEqual(prefix.answers, [['again'], ['again']]);
  assert.equal(prefix.stopped, 'limit');
  assert.equal(graph.runs('checked'), 1);
  assert.equal(graph.runs('specialized'), 0);
  const specialized = graph.get('specialized');
  const actual = run(specialized, { limit });
  assert.deepEqual(actual.answers, prefix.answers);
  assert.equal(actual.stopped, prefix.stopped);
  for (const plan of [firstPlan, specialized]) {
    const result = run(plan, { maxSteps: 1 });
    assert.equal(result.stopped, 'steps');
    assert.equal(result.work.steps, 1);
  }
  assert.equal(graph.runs('specialized'), 1);
  const replacement = { names: ['q'], relations, body: cases.split };
  const checked = graph.set('query', replacement).get('checked');
  assert.equal(graph.runs('checked'), 2);
  assert.equal(graph.runs('specialized'), 1);
  const fresh = compile(replacement);
  const changed = run(graph.get('specialized'));
  assert.equal(changed.stopped, 'exhausted');
  assert.deepEqual(changed.answers, run(checked).answers);
  assert.deepEqual(changed.answers.map(row => show(row[0])), reference.split);
  assert.deepEqual(changed, run(fresh.get('specialized')));
  assert.equal(graph.runs('specialized'), 2);
});
