// overcommit.test.ts — admission by measured use (CTK-040): charges, memory, pressure, the quiet rule, and the model.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { DB_VERSION, openDb, query } from '../src/db.ts';
import { Remote } from '../src/remote.ts';
import { TIMING } from '../src/scheduler.ts';
import type { Demand, HostSpec, RequestSpec } from '../src/types.ts';
import type { Suite } from '../types.ts';
import { UseModel } from '../src/use.ts';
import { lockHolder, p90Threads, parseMeminfo, parsePressure, readLockHolder, windowThreads } from '../src/usage.ts';
import { Driver, demand, until } from './sched-helpers.ts';

const tmp = mkdtempSync(join(tmpdir(), 'gate-overcommit-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const GiB = 1024 * 1024;
/** uu's shape, smaller: 4 cores of 2 hardware threads */
const SMT: HostSpec = { name: 'uu', arch: 'x64', cores: 4, threadsPerCore: 2, timing: { groups: [[15]], firm: 1, holds: 0 }, quietCores: 4 };
const families = (n: number) => Array.from({ length: n }, (_, k) => demand(`rw/p${k}`, 5));

/** a driver whose model says every family bursts to `threads` hardware threads and peaks at `memKb` */
function measured(threads: number | undefined, memKb?: number, hosts: HostSpec[] = [SMT]): Driver {
  const d = new Driver(hosts);
  d.sched.use = () => ({ ...(threads !== undefined ? { threads } : {}), ...(memKb !== undefined ? { memKb } : {}), n: 5 });
  return d;
}

test('overcommit: a job is charged its measured threads at its bursts, as cores of its host; unmeasured ones their width', () => {
  // today's behaviour: two 2-core jobs fill 4 cores
  const plain = new Driver([SMT]);
  plain.submit({ demands: families(5) });
  assert.equal(plain.running().length, 2);
  assert.match(plain.queued()[0]!.blocked!, /waiting for 2 cores on uu/);
  // measured at 1.7 threads: 1.1 × 1.7 / 2 = 0.94 cores each, so four fit in 4 cores and the fifth waits
  const d = measured(1.7);
  d.submit({ demands: families(5) });
  assert.equal(d.running().length, 4);
  assert.deepEqual(
    d.running().map(j => [j.width, j.charge]),
    Array.from({ length: 4 }, () => [2, 0.94]),
  );
  assert.match(d.queued()[0]!.blocked!, /waiting for 0\.94 cores on uu \(charged 0\.94, given 2, as measured\)/);
  // a family the model does not know is charged its width
  const unknown = new Driver([SMT]);
  unknown.sched.use = (family: string) => (family === 'rw/p0' ? { threads: 1.7, n: 5 } : undefined);
  unknown.submit({ demands: families(3) });
  assert.deepEqual(
    unknown.running().map(j => j.charge).sort(),
    [0.94, 2],
  );
  // more than the width when it was measured so (a runner that sizes itself from the CPUs it sees), never more than the
  // host and never less than minCharge
  const wide = measured(5.2);
  wide.submit({ demands: families(1) });
  const busy = measured(80);
  busy.submit({ demands: families(1) });
  const idle = measured(0.01);
  idle.submit({ demands: families(1) });
  assert.deepEqual([wide.running()[0]!.charge, busy.running()[0]!.charge, idle.running()[0]!.charge], [2.86, 4, 0.25]);
});

test('overcommit: CPU pressure pauses it (new jobs are charged their width) until it falls below the low mark', () => {
  const d = measured(1.7);
  d.sched.setSignals('uu', { cpuWait: 0.25 }, d.now);
  assert.equal(d.sched.hosts.get('uu')!.paused, true);
  d.submit({ demands: families(3) });
  assert.deepEqual(
    d.running().map(j => j.charge),
    [2, 2],
  );
  // 15 % is between the marks: still paused
  d.sched.setSignals('uu', { cpuWait: 0.15 }, d.now);
  assert.equal(d.sched.hosts.get('uu')!.paused, true);
  d.sched.setSignals('uu', { cpuWait: 0.05 }, d.now);
  assert.equal(d.sched.hosts.get('uu')!.paused, false);
  // running jobs keep their charges; a job ending lets the next start at its measured charge
  d.end(d.running()[0]!);
  assert.deepEqual(
    d.running().map(j => j.charge).sort(),
    [0.94, 2],
  );
  assert.ok(d.sched.log.some(l => /CPU wait 25 % on the gate's CPUs/.test(l.text)));
  // paused, a job measured above its width is charged what it uses, not less
  const w = measured(5.2);
  w.sched.setSignals('uu', { cpuWait: 0.5 }, w.now);
  w.submit({ demands: families(1) });
  assert.equal(w.running()[0]!.charge, 2.86);
});

test('overcommit: nothing is overcommitted on a host while a timed run is there', () => {
  const d = measured(1.7);
  d.submit({ event: 'timing', demands: [demand('timing/bench', 1, { cores: 1, needs: [TIMING] })] });
  assert.equal(d.running().length, 1);
  d.submit({ demands: families(2) });
  // beside the timed job: charged their width, and at most quietCores (4) of other work by width
  assert.deepEqual(
    d.running().filter(j => !j.needs.includes(TIMING)).map(j => [j.width, j.charge]),
    [[2, 2]],
  );
});

test('overcommit: memory is planned against the budget, and the free memory measured overrides the plan', () => {
  // 10 GiB, so a budget of 8; each job predicted 1.1 × 3 GiB = 3.3 GiB: two fit, the third waits for memory with cores free
  const d = measured(1.7, 3 * GiB);
  d.sched.setSignals('uu', { cpuWait: 0, memTotalKb: 10 * GiB, memAvailKb: 9 * GiB }, d.now);
  d.submit({ demands: families(3) });
  assert.equal(d.running().length, 2);
  const q = d.queued()[0]!;
  assert.equal(q.blockKind, 'memory');
  assert.match(q.blocked!, /waiting for memory on uu: 3\.3 GiB predicted, 6\.6 GiB of 8\.0 GiB planned/);
  assert.equal(d.running()[0]!.memKb, Math.round(1.1 * 3 * GiB));
  // one ends: the third starts
  d.end(d.running()[0]!);
  assert.equal(d.running().length, 2);

  // the plan fits, but the host has only 6 GiB free: 6 − 3.3 is under the 4 GiB kept free
  const e = measured(1.7, 3 * GiB);
  e.sched.setSignals('uu', { cpuWait: 0, memTotalKb: 64 * GiB, memAvailKb: 6 * GiB }, e.now);
  e.submit({ demands: families(2) });
  assert.equal(e.running().length, 1, 'the first starts: nothing else runs there');
  assert.match(e.queued()[0]!.blocked!, /6\.0 GiB free, 3\.3 GiB predicted, 4\.0 GiB kept free/);

  // an unmeasured job is predicted the memory a core of the budget implies, times its width (today's density)
  const u = new Driver([SMT]);
  u.sched.setSignals('uu', { cpuWait: 0, memTotalKb: 10 * GiB }, u.now);
  u.submit({ demands: families(1) });
  assert.equal(u.running()[0]!.memKb, Math.round(((0.8 * 10 * GiB) / 4) * 2));
});

test('overcommit: off in the policy, or under slots, every job is charged its width', () => {
  const d = new Driver([SMT], { overcommit: { enabled: false, margin: 1.1, minCharge: 0.25, memShare: 0.8, memReserveKb: 4 * GiB, pressureHigh: 0.2, pressureLow: 0.1 } });
  d.sched.use = () => ({ threads: 1.7, n: 5 });
  d.submit({ demands: families(3) });
  assert.equal(d.running().length, 2);
});

test('usage: windowed threads and their 90th percentile; PSI and meminfo', () => {
  // one sample a second: 2 threads for 30 s, then 1 thread for 30 s
  const s: [number, number][] = [];
  let cpu = 0;
  for (let t = 0; t <= 60; t++) {
    s.push([t * 1000, cpu]);
    cpu += t < 30 ? 2000 : 1000;
  }
  const w = windowThreads(s);
  assert.equal(w.length, 52, 'windows start once 9 s of samples span one');
  assert.deepEqual([Math.max(...w), Math.min(...w)], [2, 1]);
  assert.equal(p90Threads(s), 2);
  assert.equal(p90Threads(s.slice(0, 12)), null, 'fewer than 5 windows say nothing');
  assert.equal(parsePressure('some avg10=23.50 avg60=1.00 avg300=0.21 total=5869385315\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n'), 0.235);
  assert.equal(parsePressure(''), null);
  assert.deepEqual(parseMeminfo('MemTotal:       65775892 kB\nMemFree:        2000000 kB\nMemAvailable:   61000000 kB\n'), { totalKb: 65775892, availKb: 61000000 });
});

test('use model: the largest of the last five figures per family and host, from a database or from ends', () => {
  const m = new UseModel(5);
  for (let k = 0; k < 7; k++) m.add('rw/zstd', '', 'uu', k, k === 0 ? 9 : 1 + k / 10, 1000 * k);
  // the first (9 threads) fell out of the window of five
  assert.deepEqual(m.get('rw/zstd', '', 'uu'), { threads: 1.6, memKb: 6000, n: 5, workers: 1 });
  assert.equal(m.get('rw/zstd', '', 'bling'), undefined);
  m.add('x', '', 'uu', 1, null, null);
  assert.equal(m.get('x', '', 'uu'), undefined, 'a job with no figures adds nothing');

  const f = join(tmp, 'use.db');
  const db = openDb(f);
  const ins = db.prepare(`INSERT INTO jobs (server, id, family, variant, host, started_at, ended_at, cpu_p90, peak_rss_kb) VALUES ('s', ?, ?, ?, 'uu', ?, ?, ?, ?)`);
  ins.run('j1', 'rw/zstd', 'engine=native', 0, 600_000, 1.7, 3_000_000);
  ins.run('j2', 'rw/zstd', 'engine=native', 700_000, 1_300_000, 1.5, 3_300_000);
  ins.run('j3', 'rw/zstd', 'engine=native', 1_400_000, 1_410_000, 3.9, 9_000_000); // 10 s: too short to count
  ins.run('j4', 'rw/lua', null, 0, 60_000, 1.2, null);
  db.close();
  const fromDb = UseModel.fromDb(f);
  assert.deepEqual(fromDb.get('rw/zstd', 'engine=native', 'uu'), { threads: 1.7, memKb: 3_300_000, n: 2, workers: 1 });
  assert.deepEqual(fromDb.get('rw/lua', '', 'uu'), { threads: 1.2, n: 1, workers: 1 });
});

test('db: a version-1 file gains the new columns and each sampled job its 90th percentile', () => {
  const f = join(tmp, 'v1.db');
  const db = openDb(f);
  db.exec(`INSERT INTO jobs (server, id, family, samples) VALUES ('s', 'j1', 'rw/zstd', 61)`);
  const ins = db.prepare(`INSERT INTO job_samples (server, job, at, cpu_ms) VALUES ('s', 'j1', ?, ?)`);
  for (let t = 0; t <= 60; t++) ins.run(t * 1000, t * 1500);
  db.close();
  // make it the file version 1 wrote
  const raw = new DatabaseSync(f);
  for (const [t, c] of [['jobs', 'cpu_p90'], ['jobs', 'charge'], ['jobs', 'mem_kb'], ['host_samples', 'cpu_some'], ['host_samples', 'mem_avail_kb'], ['host_samples', 'mem_total_kb'], ['host_samples', 'charged']]) raw.exec(`ALTER TABLE ${t} DROP COLUMN ${c}`);
  raw.exec('PRAGMA user_version = 1');
  raw.close();
  const again = openDb(f);
  const r = again.prepare(`SELECT cpu_p90, charge FROM jobs WHERE id = 'j1'`).get() as { cpu_p90: number; charge: number | null };
  assert.deepEqual([r.cpu_p90, r.charge], [1.5, null]);
  assert.equal((again.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, DB_VERSION);
  again.close();
});

const SUITE = { name: 'known', report: 'records', arch: ['x64'], expect: { k: { min: 1 } } } as unknown as Suite;
const run = (family: string): Demand => ({ family, variant: '', arch: 'x64', items: [`${family}-1`], inputs: family, strength: 'required', cores: 2, fixedMs: 1_000, perItemMs: 1_000, timeoutMs: 60_000, run: { tool: 'tools/gate', suite: SUITE }, suite: 'known' });
const req = (demands: Demand[]): RequestSpec => ({ requester: 'ada', task: 't', event: 'checkpoint', tree: 'T', demands, source: { head: 'abc1234', dirty: false, branch: 'b', worktree: '/w/ada' } });

test('remote: the model comes from the database at the start and from ends; jobs float over the gate CPUs, a shared host\'s too; load samples carry pressure and memory', async () => {
  const dbFile = join(tmp, 'remote.db');
  const seed = openDb(dbFile);
  // jobs of two cores (the model keeps figures per worker: 0.5 thread and 500,000 KiB each)
  const ins = seed.prepare(`INSERT INTO jobs (server, id, family, variant, host, started_at, ended_at, cores, cpu_p90, peak_rss_kb) VALUES ('old', ?, ?, '', 'here', 0, 600000, 2, 1.0, 1000000)`);
  for (const f of ['w1', 'w2', 'w3']) ins.run(`j-${f}`, f);
  seed.close();
  const log: string[] = [];
  // two cores of two hardware threads: three jobs measured at 1 thread are charged 0.55 core each
  // a shared host (bling's kind): its jobs float as uu's do (CTK-044 design §5.1)
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 2, threadsPerCore: 2 }, cpus: ['0,2', '1,3'], shared: true }], state: join(tmp, 'remote'), enforce: false, lostAfterMs: 60_000, db: dbFile, log: l => log.push(l) });
  const started: { id: string; cpus: string }[] = [];
  remote.attach('here', { send: o => void ((o as { op: string }).op === 'start' && started.push((o as { job: { id: string; cpus: string } }).job)), close: () => {} });
  remote.event('here', { ev: 'hello', jobs: [], nproc: 4 });
  remote.event('here', { ev: 'load', load: [0, 0, 0], nproc: 4, at: Date.now(), cpuWait: 0, cpuSome: 0, memTotalKb: 64 * GiB, memAvailKb: 60 * GiB });
  try {
    assert.match(log.join('\n'), /db: measured use of 3 families/);
    await remote.submit(req([run('w1'), run('w2'), run('w3')]));
    await until('three starts', () => started.length === 3, () => `${started.length} started`);
    assert.deepEqual(
      started.map(s => s.cpus),
      ['0,2,1,3', '0,2,1,3', '0,2,1,3'],
      'each job may use every gate CPU',
    );
    const jobs = [...remote.sched.jobs.values()];
    assert.deepEqual(
      jobs.map(j => j.charge),
      [0.55, 0.55, 0.55],
    );
    // an end of 60 s at 2 threads joins w1's figures: the next w1 job would be charged 1.1 cores
    const j1 = jobs.find(j => j.family === 'w1')!;
    j1.startedAt = Date.now() - 60_000;
    const samples = Array.from({ length: 61 }, (_, k) => [Date.now() - 60_000 + k * 1000, k * 2000, 500_000, 2]);
    remote.event('here', { ev: 'end', id: started.find(s => s.id.endsWith(j1.id) || s.id === j1.id)!.id, end: { exit: 0, signal: null, timedOut: false, ms: 60_000, usage: { cpuMs: 120_000, peakRssKb: 500_000, peakProcs: 2, samples } } });
    assert.deepEqual(remote.sched.use!('w1', '', 'here'), { threads: 1, memKb: 500_000, n: 2, workers: 1 });
    // the host's PSI alone pauses nothing (CTK-044): it counts tasks waiting anywhere, on CPUs the gate does not use too
    // (each sample a millisecond of its own: the database keeps one per host and time)
    remote.event('here', { ev: 'load', load: [1, 1, 1], nproc: 4, at: Date.now() - 1, cpuWait: 0.05, cpuSome: 0.6, memTotalKb: 64 * GiB, memAvailKb: 59 * GiB });
    assert.equal(remote.sched.hosts.get('here')!.paused, false);
    // the run-queue wait on the gate's CPUs above the high mark pauses the host's overcommit, and the sample is recorded
    remote.event('here', { ev: 'load', load: [3, 2, 1], nproc: 4, at: Date.now(), cpuWait: 0.3, cpuSome: 0.4, memTotalKb: 64 * GiB, memAvailKb: 59 * GiB });
    assert.equal(remote.sched.hosts.get('here')!.paused, true);
    remote.save();
    await until('the sample written', () => query(dbFile, 'SELECT count(*) FROM host_samples WHERE cpu_wait = 0.3').rows[0]![0] === 1);
    assert.deepEqual(query(dbFile, 'SELECT mem_total_kb, charged, cpu_some FROM host_samples WHERE cpu_wait = 0.3').rows[0], [64 * GiB, 1.1, 0.4]);
  } finally {
    await remote.close();
  }
});

test('quiet timing follows the measurement: preemptible memory-heavy work runs while the timed job builds and stops when the lock is taken', () => {
  const d = new Driver([SMT]);
  d.sched.setMeasuring('uu', false, d.now); // the executor reports the lock, free
  d.submit({ event: 'timing', demands: [demand('timing/bench', 1, { cores: 1, needs: [TIMING] })] });
  const timed = d.running()[0]!;
  // a pr's memory-heavy job is preemptible: it runs during the build. A checkpoint's is not: it could not be stopped
  // when the measurement begins, so it waits
  d.submit({ event: 'pr', demands: [demand('torture', 5, { memoryHeavy: true, preemptible: true })] });
  d.submit({ event: 'checkpoint', requester: 'bob', demands: [demand('micropython', 5, { memoryHeavy: true })] });
  const [heavyPr] = d.running().filter(j => j.family === 'torture');
  assert.ok(heavyPr, 'the preemptible memory-heavy job runs beside the build');
  const waiting = d.queued().find(j => j.family === 'micropython')!;
  assert.match(waiting.blocked!, /memory-heavy and not preemptible: it waits while j\d+ builds to time on uu/);
  // the lock is taken: the preemptible one is stopped at once, the other keeps waiting, now for the measurement
  d.sched.setMeasuring('uu', true, d.now);
  d.tick();
  assert.deepEqual(d.killed, [heavyPr.id]);
  assert.match(d.queued().find(j => j.family === 'micropython')!.blocked!, /memory-heavy: it waits while j\d+ times on uu/);
  assert.ok(d.sched.log.some(l => /the timing lock is held \(j\d+ measures\): memory-heavy work stops there/.test(l.text)));
  // the timed job ends: memory-heavy work starts again
  d.sched.setMeasuring('uu', false, d.now);
  d.end(timed);
  assert.ok(d.running().some(j => j.family === 'micropython'));
});

test('quiet timing: a timed job waits only for what could not be stopped later; an executor that does not report the lock keeps the whole job quiet', () => {
  // phased: a preemptible memory-heavy job runs; the timed job starts at once, beside it
  const d = new Driver([SMT]);
  d.sched.setMeasuring('uu', false, d.now);
  d.submit({ event: 'pr', demands: [demand('torture', 5, { memoryHeavy: true, preemptible: true })] });
  d.submit({ event: 'timing', demands: [demand('timing/bench', 1, { cores: 1, needs: [TIMING] })] });
  assert.equal(d.running().length, 2);
  assert.deepEqual(d.killed, []);
  // phased, but the memory-heavy job is not preemptible: the timed job waits for it
  const c = new Driver([SMT]);
  c.sched.setMeasuring('uu', false, c.now);
  c.submit({ event: 'checkpoint', demands: [demand('torture', 5, { memoryHeavy: true })] });
  c.submit({ event: 'timing', demands: [demand('timing/bench', 1, { cores: 1, needs: [TIMING] })] });
  assert.match(c.queued()[0]!.blocked!, /waiting for uu to quiet: .*memory-heavy j\d+ torture/);
  // not reported (an executor from before): today's rule, the timed job's whole run is quiet
  const old = new Driver([SMT]);
  old.submit({ event: 'timing', demands: [demand('timing/bench', 1, { cores: 1, needs: [TIMING] })] });
  old.submit({ event: 'pr', demands: [demand('torture', 5, { memoryHeavy: true, preemptible: true })] });
  assert.match(old.queued()[0]!.blocked!, /memory-heavy: it waits while j\d+ times on uu/);
});

test('the timing lock: its holder from /proc/locks, waiters left out; a real flock is seen and its release too', async () => {
  const locks = '1: FLOCK  ADVISORY  WRITE 4242 08:02:777 0 EOF\n1: -> FLOCK  ADVISORY  WRITE 4343 08:02:777 0 EOF\n2: POSIX  ADVISORY  WRITE 99 08:02:888 0 EOF\n';
  assert.equal(lockHolder(locks, 777), 4242);
  assert.equal(lockHolder(locks, 888), null, 'a POSIX lock is not the flock timed.sh takes');
  assert.equal(lockHolder('1: -> FLOCK  ADVISORY  WRITE 4343 08:02:777 0 EOF\n', 777), null, 'a waiter does not hold it');
  const lock = join(tmp, '.timing.lock');
  writeFileSync(lock, '');
  assert.equal(readLockHolder(lock), null);
  const holder = spawn('flock', ['-x', lock, 'sleep', '30'], { stdio: 'ignore' });
  try {
    await until('the flock seen', () => readLockHolder(lock) !== null);
  } finally {
    holder.kill();
  }
  await until('its release seen', () => readLockHolder(lock) === null);
  assert.equal(readLockHolder(join(tmp, 'no-such-lock')), null);
});

test("CPU wait on the gate's CPUs: /proc/schedstat's run-queue wait per CPU, the mean of each CPU's share of the interval, capped at 1 (CTK-044)", async () => {
  const { parseSchedstat, RunWait } = await import('../src/usage.ts');
  // bling's format (version 17): cpuN then nine numbers; the eighth is the run-queue wait in ns
  const text = (w: number[]) => `version 17\ntimestamp 1\n${w.map((x, c) => `cpu${c} 0 0 0 0 0 0 1000 ${x} 7\ndomain0 MC 003ff 0 0 0`).join('\n')}\n`;
  assert.deepEqual([...parseSchedstat(text([5, 6]))], [[0, 5], [1, 6]]);
  const r = new RunWait();
  assert.equal(r.sample({ at: 0, wait: parseSchedstat(text([0, 0, 0, 0])) }, [0, 1, 2]), null, 'the first reading has nothing to compare');
  // over 10 s: CPU 0 waited 5 s (0.5), CPU 1 30 s of several tasks (capped at 1), CPU 2 nothing; CPU 3 is not the gate's
  const s = r.sample({ at: 10_000, wait: parseSchedstat(text([5e9, 30e9, 0, 40e9])) }, [0, 1, 2]);
  assert.equal(s, 0.5);
  assert.equal(r.sample({ at: 20_000, wait: new Map() }, [0]), null, 'no schedstat');
});
