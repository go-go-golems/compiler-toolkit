import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, list, run } from '../src/index.ts';
import { circuitAnswers, hubs, network, walks } from '../examples/network.ts';

test('every itinerary through the first circuit agrees with explicit route construction', () => {
  const graph = compile(walks(network, 'Central'));
  const options = { limit: circuitAnswers };
  const checked = run(graph.get('checked'), options);
  const plan = graph.get('specialized');
  const optimized = run(plan, options);
  assert.equal(optimized.stopped, 'limit');
  assert.deepEqual(optimized.answers, checked.answers);

  // Construct routes from service choices directly, without consulting any
  // edges or relation goals. Both endpoints and complete stops must agree.
  let prefixes: string[][] = [[]];
  let index = 0;
  for (const [i, hub] of hubs.entries()) {
    const midway = prefixes.flatMap(p => [[...p, hub + 'East'], [...p, hub + 'West']]);
    prefixes = midway.map(p => [...p, hubs[(i + 1) % hubs.length]]);
    for (const path of [...midway, ...prefixes]) {
      assert.deepEqual(optimized.answers[index++], [path[path.length - 1], list(...path)]);
    }
  }
  assert.equal(index, circuitAnswers);
  const scans = plan.nodes.filter(n => n.kind === 'scan');
  assert.equal(scans.length, 2);
  assert.deepEqual(scans[0].index?.key, [0]);
  assert.equal(scans[0].index, scans[1].index);
  assert.ok(optimized.work.rows < checked.work.rows);
  assert.ok(optimized.work.checks < checked.work.checks);
});
