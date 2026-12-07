// The scheduler's packing: within the budget, longest first, a job wider than the budget alone.

import assert from 'node:assert/strict';
import test from 'node:test';
import { order, runPacked, simulate } from '../schedule.ts';

const J = (name: string, jobs: number, minutes: number) => ({ name, jobs, minutes });

test('order: longest first, then widest, then as given', () => {
  assert.deepEqual(
    order([J('a', 1, 1), J('b', 4, 3), J('c', 2, 3), J('d', 1, 5)]).map(j => j.name),
    ['d', 'b', 'c', 'a'],
  );
});

test('simulate: never over the budget; while the wide job waits, short ones fill the gaps', () => {
  const jobs = [J('torture', 4, 6), J('interp', 4, 6), J('native', 4, 3), J('test-c', 6, 3), J('spec1', 1, 1), J('spec2', 1, 1), J('bench', 2, 2)];
  const s = simulate(jobs, 12);
  for (const t of [0, 0.5, 1, 2, 3, 4, 5, 6, 8])
    assert.ok(s.filter(x => x.start <= t && t < x.end).reduce((n, x) => n + x.job.jobs, 0) <= 12, `over budget at ${t}`);
  const at = (n: string) => s.find(x => x.job.name === n)!;
  assert.deepEqual([at('torture').start, at('interp').start, at('native').start], [0, 0, 0]);
  // test-c needs 6 CPUs: it starts when torture and interp end; native, bench and the specs ran before, beside them
  assert.deepEqual([at('bench').start, at('spec1').start, at('test-c').start], [3, 3, 6]);
  assert.equal(Math.max(...s.map(x => x.end)), 9);
});

test('simulate: a later job never delays the first waiting one (EASY backfilling)', () => {
  // B holds 2 of 4 CPUs until 3; H needs all 4; S (2.5 min) fits before 3, A (1 min, started at 2.5) would not
  const s = simulate([J('B', 2, 3), J('H', 4, 2.9), J('S', 2, 2.5), J('A', 2, 1)], 4);
  const at = (n: string) => s.find(x => x.job.name === n)!.start;
  assert.deepEqual([at('B'), at('S'), at('H'), at('A')], [0, 0, 3, 5.9]);
});

test('simulate: a job wider than the budget runs alone', () => {
  const s = simulate([J('wide', 8, 2), J('small', 1, 1)], 4);
  assert.deepEqual(
    s.map(x => [x.job.name, x.start, x.end]),
    [
      ['wide', 0, 2],
      ['small', 2, 3],
    ],
  );
});

test('runPacked: the CPUs in use never exceed the budget, and every result comes back in order', async () => {
  let busy = 0;
  let peak = 0;
  const jobs = [J('a', 2, 3), J('b', 2, 2), J('c', 3, 1), J('d', 1, 1), J('e', 4, 1)];
  const res = await runPacked(jobs, 4, async j => {
    busy += Math.min(4, j.jobs);
    peak = Math.max(peak, busy);
    await new Promise(r => setTimeout(r, j.minutes * 5));
    busy -= Math.min(4, j.jobs);
    return j.name.toUpperCase();
  });
  assert.deepEqual(res, ['A', 'B', 'C', 'D', 'E']);
  assert.ok(peak <= 4, `peak ${peak}`);
  assert.equal(busy, 0);
});
