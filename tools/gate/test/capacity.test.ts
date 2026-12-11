// capacity.test.ts — CTK-029 phases 4 and 5 in the core: a host's capacity that follows its other work (§6.5), the
// runners' outcomes kept as they are, and the cap beside a timed run (§6.4), with a hand-cranked clock.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Driver, demand } from './sched-helpers.ts';
import type { HostSpec } from '../src/types.ts';

const BLING: HostSpec = { name: 'bling', arch: 'arm64', cores: 4 };
const UU: HostSpec = { name: 'uu', arch: 'x64', cores: 12, timing: { groups: [[15]], firm: 1, holds: 0 }, quietCores: 4 };

test('capacity: a shared host takes only what its other work leaves; running jobs keep their cores', () => {
  const d = new Driver([BLING]);
  d.sched.setCapacity('bling', 1, d.now, 'load 19.2 of 20 CPUs');
  const a = d.submit({ demands: [demand('spec', 10, { arch: 'arm64', cores: 2 })] });
  assert.equal(d.started.length, 1, 'a two-core job runs on the one core there is');
  assert.equal(d.started[0]!.width, 1);
  d.sched.setCapacity('bling', 0, d.now, 'load 20.4 of 20 CPUs');
  const b = d.submit({ requester: 'bo', demands: [demand('bench', 5, { arch: 'arm64', cores: 1, inputs: 'b' })] });
  assert.equal(d.started.length, 1);
  assert.match(d.sched.explain(b, d.now).join('\n'), /bling takes no jobs now: load 20.4 of 20 CPUs/);
  d.sched.setCapacity('bling', null, d.now);
  d.tick();
  assert.equal(d.started.length, 2);
  d.end(d.started[0]!);
  d.end(d.started[1]!);
  assert.deepEqual([d.view(a).verdict, d.view(b).verdict], ['pass', 'pass']);
});

test('outcomes: a runner\'s timeout, error and not-run are kept, and only passes are evidence', () => {
  const d = new Driver([UU]);
  const a = d.submit({ demands: [demand('corpus', ['p1', 'p2', 'p3', 'p4'])] });
  d.end(d.started[0]!, { p1: 'pass', p2: 'timeout', p3: 'error', p4: 'not-run' });
  assert.equal(d.view(a).verdict, 'fail');
  assert.deepEqual(d.view(a).failures.map(f => `${f.item} ${f.outcome}`), ['p2 timeout', 'p3 error', 'p4 not-run']);
  d.submit({ demands: [demand('corpus', ['p1', 'p2', 'p3', 'p4'])] });
  assert.deepEqual(d.started[1]!.items, ['p2', 'p3', 'p4']);
});

test('quiet timing: a timed job waits for work it cannot stop, nothing new starts above the cap, and it records its neighbours', () => {
  const d = new Driver([UU]);
  d.submit({ requester: 'ada', event: 'test', demands: [demand('test/apps/c', ['test/apps/c'], { cores: 4 })] });
  d.submit({ requester: 'bo', event: 'checkpoint', demands: [demand('spec', 50, { cores: 4, inputs: 's' })] });
  assert.equal(d.running().length, 2);
  const t = d.submit({ requester: 'ivy', event: 'timing', demands: [demand('bench/timed', ['timed'], { cores: 0, needs: ['timing'], inputs: 't' })] });
  assert.equal(d.running().length, 2, 'eight cores of work it cannot stop: it waits');
  assert.match(d.sched.explain(t, d.now).join('\n'), /waiting for uu to quiet: 8 cores of other work running, at most 4 beside a timed run/);
  const c = d.submit({ requester: 'cy', event: 'checkpoint', demands: [demand('libc', 5, { cores: 1, inputs: 'l' })] });
  assert.equal(d.running().length, 2, 'nothing new starts above the cap while it waits');
  assert.match(d.sched.explain(c, d.now).join('\n'), /keeps to 4 cores of other work beside the timed/);
  d.tick(60_000);
  d.end(d.running().find(j => j.family === 'spec')!);
  const timed = d.running().find(j => j.family === 'bench/timed')!;
  assert.ok(timed, 'four cores beside it: it starts');
  assert.deepEqual([timed.neighbours!.start.cores, timed.neighbours!.start.jobs.length], [4, 1]);
  assert.ok(!d.running().some(j => j.family === 'libc'), 'the four cores beside it are the cap: libc still waits');
  const heavy = d.submit({ requester: 'dax', event: 'checkpoint', demands: [demand('torture', 5, { cores: 1, inputs: 'h', memoryHeavy: true })] });
  assert.match(d.sched.explain(heavy, d.now).join('\n'), /memory-heavy: it waits while j\d+ times on uu/);
  d.tick(10_000);
  d.end(timed);
  assert.equal(timed.neighbours!.end!.cores, 4);
  assert.ok(d.running().some(j => j.family === 'torture') && d.running().some(j => j.family === 'libc'), 'after the timed run the others start');
});

test('quiet timing: preemptible work above the cap is stopped, memory-heavy first; it keeps what it finished', () => {
  const d = new Driver([UU]);
  d.submit({ requester: 'dax', event: 'pr', demands: [demand('torture', 100, { cores: 4, preemptible: true, memoryHeavy: true }), demand('corpus', 100, { cores: 4, preemptible: true, inputs: 'c' }), demand('ladder', 100, { cores: 2, preemptible: true, inputs: 'l' })] });
  assert.equal(d.running().length, 3);
  d.submit({ requester: 'ivy', event: 'timing', demands: [demand('bench/timed', ['timed'], { cores: 0, needs: ['timing'], inputs: 't' })] });
  d.tick(2_000);
  const stopped = d.killed.map(id => d.sched.jobs.get(id)!.family).sort();
  assert.deepEqual(stopped, ['corpus', 'torture'], 'memory-heavy torture and enough more to leave 2 of 10 cores');
  for (const id of d.killed) d.end(id, { i1: 'pass' }, 'stopped');
  assert.ok(d.running().some(j => j.family === 'bench/timed'));
  assert.equal(d.queued().filter(j => j.family === 'torture' || j.family === 'corpus').length, 2, 'their other 99 items wait');
});
