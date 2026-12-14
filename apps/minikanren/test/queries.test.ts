import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { both, call, compile, either, eq, fail, fresh, list, pair, run, show, succeed, v } from '../src/index.ts';
import type { Goal, Query, Relation } from '../src/index.ts';

const q = v('q'), x = v('x'), y = v('y');
const relations = new Map<string, Relation>([
  ['bit', { params: ['x'], body: either(eq(x, 0n), eq(x, 1n)) }],
  ['choose', { params: ['result'], body: fresh(['x'], call('bit', x), eq(v('result'), pair('bit', x))) }],
]);
const query = (body: Goal): Query => ({ names: ['q'], body, relations });

// Mirror the independently executed Racket queries in ticket CTK-MK-001.
const cases: Record<string, Goal> = {
  red: fresh(['x'], either(eq(x, 'red'), eq(x, 'blue')), eq(q, list(x)), eq(x, 'red')),
  duplicate: either(eq(q, 1n), eq(q, 1n), eq(q, 0n)),
  cycle: eq(q, list(q)),
  'alias-cycle': fresh(['x'], eq(q, x), eq(x, list(q))),
  'join-cycle': both(either(eq(q, 'red'), succeed), eq(q, list(q))),
  'join-safe': fresh(['x'], call('bit', x), eq(q, pair(x, x))),
  alias: fresh(['x', 'y'], eq(q, list(x, y, x))),
  'repeat-fail': eq(pair(q, q), pair('red', 'blue')),
  nested: fresh(['x', 'y'], call('choose', x), call('choose', y), eq(q, list(x, y))),
  shadow: fresh(['x'], eq(x, 7n), fresh(['x'], eq(x, 3n)), eq(q, x)),
  large: eq(q, 9007199254740993n),
  open: eq(q, q),
  tail: fresh(['x'], eq(q, pair('head', x)), eq(x, 'tail')),
  eager: either(both(eq(q, 'red'), eq(q, 'blue')), eq(q, 'green')),
};
const reference: Record<string, string[]> = JSON.parse(readFileSync(new URL('./answers.json', import.meta.url), 'utf8'));

test('the case IDs and the upstream corpus are identical', () => {
  assert.deepEqual(Object.keys(cases).sort(), Object.keys(reference).sort());
});

for (const [id, body] of Object.entries(cases)) {
  test('hosted miniKanren: ' + id, () => {
    const graph = compile(query(body));
    const checked = run(graph.get('checked'));
    const optimized = run(graph.get('specialized'));
    assert.deepEqual(optimized.answers, checked.answers);
    assert.equal(optimized.work.attempts, checked.work.attempts);
    assert.ok(optimized.work.checks <= checked.work.checks);
    // Racket interleaves search. Compare its multiset without discarding duplicate answers.
    assert.deepEqual(optimized.answers.map(tuple => show(tuple[0])).sort(), [...reference[id]].sort());
  });
}

test('a join requires a ground operand on every arm', () => {
  for (const [id, expected] of [['join-cycle', undefined], ['join-safe', 'right']] as const) {
    const plan = compile(query(cases[id])).get('specialized');
    const join = plan.nodes.find(n => n.kind === 'unify' && n.next === 0);
    assert.ok(join?.kind === 'unify');
    assert.equal(join.proof, expected);
  }
});

test('a large ground structure avoids the complete occurs traversal', () => {
  const graph = compile(query(eq(q, list('a', 'b', 'c'))));
  const baseline = graph.get('checked');
  const optimized = graph.get('specialized');
  assert.equal(run(baseline).work.visits, 7); // three pairs, three atoms, one empty list
  assert.equal(run(optimized).work.visits, 0);
  assert.equal(run(baseline).work.checks, 1);
  assert.equal(optimized.visits, 2); // unify and accept
});

test('an unknown variable in the tail must still undergo a cycle check', () => {
  const body = fresh(['x'], eq(pair(x, q), pair(q, list(x))));
  assert.deepEqual(run(compile(query(body)).get('specialized')).answers, []);
});

test('reification preserves aliases across the entire answer tuple and resets per branch', () => {
  const graph = compile({ names: ['x', 'y'], body: either(eq(x, y), succeed) });
  assert.deepEqual(run(graph.get('specialized')).answers, [
    [{ variable: 0 }, { variable: 0 }], [{ variable: 0 }, { variable: 1 }],
  ]);
});

test('disjunction preserves order and isolates failed siblings', () => {
  const body = either(both(eq(q, 1n), fail), eq(q, 3n), eq(q, 2n), eq(q, 3n));
  assert.deepEqual(run(compile(query(body)).get('specialized')).answers, [[3n], [2n], [3n]]);
});

test('a failed prefix does not license unreachable proofs', () => {
  const plan = compile(query(both(fail, eq(q, 0n)))).get('specialized');
  assert.equal(plan.visits, 1);
  assert.ok(plan.nodes.every(n => n.kind !== 'unify' || !n.proof));
  assert.deepEqual(run(plan).answers, []);
});

test('a relation cannot capture a caller variable by spelling', () => {
  const relations = new Map([['bad', { params: [], body: eq(q, 0n) }]]);
  assert.throws(() => compile({ names: ['q'], body: call('bad'), relations }).get('checked'), /unbound variable q/);
});

test('a self-call compiles once and yields even with no base case', () => {
  const relations = new Map([['loop', { params: [], body: call('loop') }]]);
  const graph = compile({ names: [], body: call('loop'), relations });
  for (const stage of ['checked', 'specialized'] as const) {
    const plan = graph.get(stage);
    assert.equal(plan.procedures.size, 1);
    // Two turns cross both the initial and the recursive edge.
    const result = run(plan, { maxSteps: 2 });
    assert.equal(result.stopped, 'steps');
    assert.equal(result.work.calls, 2);
    assert.deepEqual(result.answers, []);
  }
});
