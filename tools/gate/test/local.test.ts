// local.test.ts — the scheduler with a real clock and real processes (test/fixtures/worker.mjs).

import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { Local } from '../src/local.ts';
import { render } from '../src/render.ts';
import { demand, items, until } from './sched-helpers.ts';

const WORKER = fileURLToPath(new URL('./fixtures/worker.mjs', import.meta.url));
const worker = (perMs: number) => () => ({ argv: [process.execPath, WORKER, String(perMs)] });
const host = { name: 'here', arch: 'x64' as const, cores: 4 };
const quick = { fixedMs: 50, perItemMs: 5, cores: 1 };

test('real processes: results come from the results file; evidence and sharing work as in the simulation', async () => {
  const local = new Local({ command: worker(5), host });
  try {
    const a = local.submit({ requester: 'ada', task: 't', event: 'test', tree: 'T', demands: [demand('suite', items(20), quick)] });
    const b = local.submit({ requester: 'bo', task: 'u', event: 'test', tree: 'T', demands: [demand('suite', items(10), quick)] });
    const [va, vb] = await Promise.all([a.report, b.report]);
    assert.deepEqual([va.verdict, va.items.run], ['pass', 20]);
    assert.deepEqual([vb.verdict, vb.items.shared, vb.items.run], ['pass', 10, 0]);
    const c = await local.submit({ requester: 'cy', task: 'v', event: 'test', tree: 'T', demands: [demand('suite', items(25), quick)] }).report;
    assert.deepEqual([c.items.cached, c.items.run], [20, 5]);
    assert.equal(local.sched.stats.jobsStarted, 2);
  } finally {
    await local.close();
  }
});

test('real processes: a failing item fails the request and is reported by cause', async () => {
  const local = new Local({ command: worker(2), host });
  try {
    const v = await local.submit({ requester: 'ada', task: 't', event: 'checkpoint', tree: 'T', demands: [demand('suite', ['a', 'bad-1', 'b', 'bad-2'], quick)] }).report;
    assert.equal(v.verdict, 'fail');
    assert.equal(render(v)[2], '  suite @x64: fail: bad-1, bad-2');
  } finally {
    await local.close();
  }
});

test('real processes: a job that times out is stopped, keeps what it finished, and only the rest runs again', async () => {
  const local = new Local({ command: job => ({ argv: [process.execPath, WORKER, job.attempt === 1 ? '40' : '2'] }), host, graceMs: 200 });
  try {
    const v = await local.submit({ requester: 'ada', task: 't', event: 'checkpoint', tree: 'T', demands: [demand('slow', items(30), { ...quick, timeoutMs: 400 })] }).report;
    assert.equal(v.verdict, 'pass');
    const jobs = [...local.sched.jobs.values()].filter(j => j.family === 'slow');
    assert.equal(jobs.length, 2);
    assert.ok(jobs[1]!.items.length < 30 && jobs[1]!.items.length > 10, `the second job has ${jobs[1]!.items.length} of the 30 items`);
    assert.deepEqual([local.sched.stats.timeouts, local.sched.stats.retries], [1, 1]);
  } finally {
    await local.close();
  }
});

test('real processes: a command that cannot start is an infrastructure failure, not a verdict', async () => {
  const local = new Local({ command: () => ({ argv: ['/nonexistent/runner'] }), host, policy: { maxInfraRetries: 1, suspectAfter: 100 } });
  try {
    const v = await local.submit({ requester: 'ada', task: 't', event: 'test', tree: 'T', demands: [demand('suite', items(3), quick)] }).report;
    assert.equal(v.verdict, 'incomplete');
    assert.match(v.failures[0]!.note!, /could not be run: \/nonexistent\/runner: spawn \/nonexistent\/runner ENOENT \(2 attempts\)/);
  } finally {
    await local.close();
  }
});

test('real processes: a superseded request\'s process is stopped', async () => {
  const local = new Local({ command: worker(50), host, graceMs: 200 });
  try {
    const a = local.submit({ requester: 'ada', task: 't', event: 'test', tree: 'T1', demands: [demand('suite', items(200), { ...quick, inputs: 'one' })] });
    // conditions, not times: its process runs; once superseded, the process ends (SIGTERM, SIGKILL after graceMs)
    const old = () => [...local.sched.jobs.values()].find(j => j.tree === 'T1');
    const jobs = () => [...local.sched.jobs.values()].map(j => `${j.id} ${j.tree} ${j.state}`).join(', ');
    await until("the first request's job to run", () => old()?.state === 'running', jobs);
    const b = local.submit({ requester: 'ada', task: 't', event: 'test', tree: 'T2', demands: [demand('suite', items(3), { ...quick, inputs: 'two' })] });
    const v = await b.report;
    assert.equal(v.verdict, 'pass');
    assert.equal(local.sched.view(a.id).state, 'superseded');
    await until('the superseded job to end', () => !['running', 'stopping'].includes(old()!.state), jobs);
    assert.equal(old()!.state, 'done');
    assert.ok(old()!.endedAt! - old()!.startedAt! < 2_000, 'it did not run its ten seconds');
  } finally {
    await local.close();
  }
});
