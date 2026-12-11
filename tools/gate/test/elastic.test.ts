// elastic.test.ts — elastic jobs (CTK-041): a range of workers granted from spare capacity, batches that grow and
// shrink while a job runs, and the job harness that runs them.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cpuCount, readAllowance, runBatches, writeAllowance } from '../batches.ts';
import type { BatchOptions } from '../batches.ts';
import { TIMING } from '../src/scheduler.ts';
import type { HostSpec } from '../src/types.ts';
import { UseModel } from '../src/use.ts';
import { Driver, demand } from './sched-helpers.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = join(HERE, 'fixtures/items-runner.mjs');
const tmp = mkdtempSync(join(tmpdir(), 'gate-elastic-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

/** uu's shape, smaller: 4 cores of 2 hardware threads */
const SMT: HostSpec = { name: 'uu', arch: 'x64', cores: 4, threadsPerCore: 2, timing: { groups: [[15]], firm: 1, holds: 0 }, quietCores: 4 };

/** a driver whose model says each worker bursts to `threads` hardware threads */
function measured(threads: number | undefined): Driver {
  const d = new Driver([SMT]);
  d.sched.use = () => (threads === undefined ? undefined : { threads, n: 5, workers: 1 });
  return d;
}

test('elastic: a ranged job is granted extras at its start from what nobody waits for, charged per worker', () => {
  // one worker bursts to 1 thread: 0.55 core. Alone on 4 cores, its least (2 workers) is 1.1 cores, and a job sized at
  // its start takes at most half of the 2.9 spare beside it: 2 extras (1.1 cores), so 4 workers, 2.2 cores
  const d = measured(1);
  d.submit({ demands: [demand('torture', 40, { upTo: 6 })] });
  const [j] = d.running();
  assert.equal(j!.workers, 4);
  assert.equal(j!.charge, 2.2);
  assert.equal(j!.width, 4);
  // with other work ready on the host, it gets its least
  const busy = measured(1);
  busy.submit({ demands: [demand('torture', 40, { upTo: 6 }), demand('other', 5), demand('third', 5)] });
  assert.equal(busy.running().find(x => x.family === 'torture')!.workers, 2);
  // a family never measured is not granted extras unless its batches can give them back
  const unknown = measured(undefined);
  unknown.submit({ demands: [demand('torture', 40, { upTo: 6 })] });
  assert.equal(unknown.running()[0]!.workers, 2);
  // a batched one takes what is spare, up to the host's cores (CTK-JS-010): not its upTo of 6 on 4 cores
  const batched = measured(undefined);
  batched.submit({ demands: [demand('torture', 40, { upTo: 6, batch: 10 })] });
  assert.equal(batched.running()[0]!.workers, 4);
  assert.equal(batched.running()[0]!.charge, 4, 'unmeasured: charged its width, the whole host');
});

test("elastic: a grant is at most the host's cores it may use now and the job's batches (CTK-JS-010)", () => {
  const GiB = 1024 * 1024;
  // measured at a quarter of a core a worker, a job of 40 items with upTo 16 would fit 16 workers in 4 cores' charge:
  // it is granted the host's 4
  const many = new Driver([SMT]);
  many.sched.use = () => ({ threads: 0.4, memKb: GiB / 4, n: 5, workers: 1 });
  many.sched.setSignals('uu', { cpuWait: 0.05, memAvailKb: 50 * GiB, memTotalKb: 64 * GiB }, 0);
  many.submit({ demands: [demand('tests', 40, { upTo: 16, batch: 1, cores: 1 })] });
  many.tick();
  assert.equal(many.running()[0]!.workers, 4);
  // three files in batches of one: three workers, however much is spare
  const few = new Driver([{ ...SMT, cores: 16 }]);
  few.submit({ demands: [demand('tests', 3, { upTo: 16, batch: 1, cores: 1 })] });
  few.tick();
  assert.equal(few.running()[0]!.workers, 3);
  // seven items in batches of two: four
  const pairs = new Driver([{ ...SMT, cores: 16 }]);
  pairs.submit({ demands: [demand('tests', 7, { upTo: 16, batch: 2, cores: 1 })] });
  pairs.tick();
  assert.equal(pairs.running()[0]!.workers, 4);
});

test('elastic: batches grow into what frees up and give extras back to a job that waits, before any preemption', () => {
  const GiB = 1024 * 1024;
  const d = new Driver([SMT]);
  d.sched.use = () => ({ threads: 1, memKb: GiB, n: 5, workers: 1 });
  // under CPU pressure it starts with its least
  d.sched.setSignals('uu', { cpuWait: 0.3, memAvailKb: 50 * GiB, memTotalKb: 64 * GiB }, 0);
  d.submit({ demands: [demand('torture', 40, { upTo: 6, batch: 5, cores: 1 })] });
  const tort = d.running()[0]!;
  assert.equal(tort.workers, 1);
  // the pressure passes: nobody waits, so it grows one worker at a time to its most: the host's 4 cores, not its upTo
  d.sched.setSignals('uu', { cpuWait: 0.05, memAvailKb: 50 * GiB, memTotalKb: 64 * GiB }, 500);
  d.tick();
  assert.equal(tort.workers, 4);
  assert.equal(tort.charge, 2.2);
  assert.deepEqual(d.resized.map(r => r.workers), [2, 3, 4]);
  // a job of 4 workers (2.2 cores) arrives: 1.8 cores are free, so one worker (0.55) goes back and it starts
  d.submit({ requester: 'bob', demands: [demand('late', 5, { cores: 4 })] });
  assert.equal(tort.workers, 3);
  assert.ok(d.running().some(x => x.family === 'late'), 'the late job runs');
  assert.deepEqual(d.killed, [], 'nothing was stopped');
  // CPU pressure takes every extra back
  d.sched.setSignals('uu', { cpuWait: 0.3, memAvailKb: 50 * GiB, memTotalKb: 64 * GiB }, 1_000);
  d.tick();
  assert.equal(tort.workers, 1);
});

test('elastic: a grant under which the host came to CPU pressure is not granted again; the job grows to one worker less (CTK-044)', () => {
  // bling, 2026-12-11: test/apps/js grew to 10 workers as soon as the pause lifted, brought the gate's CPUs to 55-59 %
  // run-queue wait, was taken back to 4, and grew to 10 again about a minute later
  const d = new Driver([SMT]);
  const GiB = 1024 * 1024;
  d.sched.setSignals('uu', { cpuWait: 0.05, memAvailKb: 50 * GiB, memTotalKb: 64 * GiB }, 0);
  d.submit({ demands: [demand('tests', 40, { upTo: 8, batch: 1, cores: 1 })] });
  const j = d.running()[0]!;
  assert.equal(j.workers, 4, "the host's 4 cores");
  const cycle = (t: number) => {
    d.sched.setSignals('uu', { cpuWait: 0.5, memAvailKb: 50 * GiB, memTotalKb: 64 * GiB }, t);
    d.tick();
    assert.equal(j.workers, 1, 'pressure takes every extra back');
    d.sched.setSignals('uu', { cpuWait: 0.05, memAvailKb: 50 * GiB, memTotalKb: 64 * GiB }, t + 10_000);
    d.tick();
    return j.workers;
  };
  assert.deepEqual([cycle(10_000), cycle(30_000), cycle(50_000), cycle(70_000)], [3, 2, 1, 1]);
});

test("elastic: a continuation's most workers are its own, not those of the job it replaces", () => {
  const d = new Driver([SMT]);
  const GiB = 1024 * 1024;
  d.sched.use = () => ({ threads: 1, memKb: GiB, n: 5, workers: 1 });
  d.sched.setSignals('uu', { cpuWait: 0.05, memAvailKb: 50 * GiB, memTotalKb: 64 * GiB }, 0);
  d.submit({ demands: [demand('torture', 40, { upTo: 6, batch: 5, cores: 1 })] });
  d.tick();
  const first = d.running()[0]!;
  assert.equal(first.workersMost, 4);
  // under pressure it is preempted with one item reported: the rest continue, and start with the least
  d.sched.setSignals('uu', { cpuWait: 0.3, memAvailKb: 50 * GiB, memTotalKb: 64 * GiB }, 500);
  first.state = 'stopping'; // as the scheduler leaves a job it preempts
  first.stopReason = 'preempted';
  d.end(first, { [first.items[0]!]: 'pass' }, 'stopped');
  const next = d.running().find(x => x.family === 'torture')!;
  assert.notEqual(next.id, first.id);
  assert.equal(next.workers, 1);
  assert.equal(next.workersMost, 1, 'its usage is divided by its own grant');
});

test('elastic: the model keeps figures per worker; a fixed job is predicted as before', () => {
  const m = new UseModel(5);
  m.add('torture', '', 'uu', 1, 4.4, 8_000_000, 4);
  m.add('torture', '', 'uu', 2, 1.0, 1_000_000, 2);
  assert.deepEqual(m.get('torture', '', 'uu'), { threads: 1.1, memKb: 2_000_000, n: 2, workers: 1 });
  // a fixed job of 2 cores measured at 1.7 threads, as CTK-040 charged it: 0.94 core
  const d = new Driver([SMT]);
  const fixed = new UseModel(5);
  fixed.add('rw/p0', '', 'uu', 1, 1.7, null, 2);
  d.sched.use = (f, v, h) => fixed.get(f, v, h);
  d.submit({ demands: [demand('rw/p0', 5)] });
  assert.equal(d.running()[0]!.charge, 0.94);
});

/** runBatches on the fixture runner (40 ms an item unless `ms`), in a directory of its own */
function batches(name: string, items: string[], o: Partial<BatchOptions> & { ms?: number } = {}) {
  const dir = join(tmp, name);
  mkdirSync(dir, { recursive: true });
  const works: string[] = [];
  const log: string[] = [];
  const opts: BatchOptions = {
    items,
    batch: 3,
    workers: 2,
    allowance: join(dir, 'workers'),
    argv: w => (works.push(w), ['node', RUNNER, 'run', String(o.ms ?? 40)]),
    cwd: dir,
    env: { ...process.env },
    dir: join(dir, 'batches'),
    work: join(dir, 'work'),
    results: join(dir, 'results.jsonl'),
    log: join(dir, 'log'),
    deadline: Date.now() + 60_000,
    stopped: () => false,
    say: m => log.push(m),
    tickMs: 50,
    ...o,
  };
  writeFileSync(opts.results, '');
  const reported = () =>
    readFileSync(opts.results, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(l => (JSON.parse(l) as { item: string }).item);
  return { opts, works, log, reported, run: () => runBatches(opts) };
}

const names = (n: number, p = 'i') => Array.from({ length: n }, (_, k) => `${p}${k + 1}`);

test('batches: items split into runner processes, each with a work directory of its own, every item reported once', async () => {
  const b = batches('split', names(10));
  const e = await b.run();
  assert.equal(e.code, 0);
  // 3, 3, then smaller near the end so the last ones finish together: 2, 1, 1
  assert.equal(e.batches, 5);
  assert.equal(e.most, 2);
  assert.deepEqual(b.reported().sort(), names(10).sort());
  assert.equal(new Set(b.works).size, 5, 'a work directory per batch');
  assert.ok(b.works.every(w => !existsSync(w)), 'each removed when its batch ends');
  assert.match(b.log.join('\n'), /batch 1: 3 of 3 items reported, exit 0/);
});

test('batches: a raised allowance starts more at once; a lowered one winds down, then stops the youngest and runs its items again', async () => {
  const up = batches('up', names(16), { batch: 2, workers: 1, ms: 150 });
  setTimeout(() => writeAllowance(up.opts.allowance, 4), 200);
  const e = await up.run();
  assert.equal(e.most, 4);
  assert.deepEqual(up.reported().sort(), names(16).sort());
  // three batches of one long item; the allowance drops to 1: after the grace the youngest two are stopped in turn,
  // and their items run again, so each item is reported once
  const down = batches('down', names(3), { batch: 1, workers: 3, ms: 1500, graceMs: 200 });
  setTimeout(() => writeAllowance(down.opts.allowance, 1), 300);
  const d = await down.run();
  assert.equal(d.code, 0);
  assert.ok(d.requeued >= 1, `items run again: ${d.requeued}`);
  assert.deepEqual(down.reported().sort(), names(3).sort());
  assert.match(down.log.join('\n'), /stopped for the allowance after 0 of 1 items; 1 back in the queue/);
});

test('batches: a batch that crashes leaves its unreported items unreported and fails the job; a stop starts nothing more', async () => {
  const b = batches('crash', ['i1', 'i2', 'die3', 'i4', 'i5', 'i6'], { batch: 3, workers: 1 });
  const e = await b.run();
  assert.equal(e.code, 3);
  assert.deepEqual(b.reported().sort(), ['i1', 'i2', 'i4', 'i5', 'i6']);
  let stop = false;
  const s = batches('stop', names(12), { batch: 2, workers: 2, ms: 200, stopped: () => stop });
  setTimeout(() => (stop = true), 300);
  const st = await s.run();
  assert.ok(st.batches <= 3, `${st.batches} batches started`);
  assert.ok(s.reported().length < 12);
});

test("batches: no more at once than the job's CPUs, whatever the allowance (a shared host pins a job to its cores)", async () => {
  const b = batches('cpus', names(8), { batch: 1, workers: 2, most: 3, ms: 150 });
  setTimeout(() => writeAllowance(b.opts.allowance, 8), 100);
  const e = await b.run();
  assert.equal(e.code, 0);
  assert.equal(e.most, 3);
  assert.deepEqual(b.reported().sort(), names(8).sort());
  assert.equal(cpuCount('0,16,1,17'), 4);
  assert.equal(cpuCount('0-4,10-14'), 10);
  assert.equal(cpuCount('7'), 1);
});

test('batches: the allowance file is read whole, and a missing or bad one leaves the grant at start', () => {
  const f = join(tmp, 'allowance');
  assert.equal(readAllowance(f, 3), 3);
  writeAllowance(f, 7);
  assert.equal(readAllowance(f, 3), 7);
  writeFileSync(f, 'zero\n');
  assert.equal(readAllowance(f, 3), 3);
  assert.deepEqual(readdirSync(tmp).filter(x => x.startsWith('allowance')), ['allowance']);
});
