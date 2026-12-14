import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { compile, run } from '../src/index.ts';
import { calendar, roster } from '../examples/roster.ts';

const reference: { days: number; count: number; sha256: string }[] =
  JSON.parse(readFileSync(new URL('./roster.json', import.meta.url), 'utf8'));

for (const { days, count, sha256 } of reference) {
  test('every feasible roster agrees with Racket and direct enumeration over ' + days + ' days', () => {
    const graph = compile(roster(calendar, days));
    const baseline = run(graph.get('checked'));
    const plan = graph.get('specialized');
    const indexed = run(plan);
    assert.deepEqual(indexed.answers, baseline.answers);
    assert.equal(indexed.answers.length, count);
    // All staff IDs are ASCII words. Sort to compare schedules independently of Racket search order.
    const digest = createHash('sha256');
    for (const line of indexed.answers.map(tuple => tuple.join(' ')).sort()) digest.update(line + '\n');
    assert.equal(digest.digest('hex'), sha256);
    const indexes = new Set(plan.nodes.flatMap(n => n.kind === 'scan' && n.index ? [n.index] : []));
    assert.equal(indexes.size, 3); // qualified(service), available(day,person), distinct(person,previous)
    assert.ok(indexed.work.rows < baseline.work.rows);
    assert.equal(indexed.work.checks, 0);
  });
}

test('a duty with no available engineer rules out the entire roster', () => {
  const staff = calendar.staff.map(p => ({ ...p, off: [...p.off, 1] }));
  const graph = compile(roster({ ...calendar, staff }, calendar.week.length));
  for (const stage of ['checked', 'specialized'] as const) assert.deepEqual(run(graph.get(stage)).answers, []);
});
