// timing.test.ts — two timing CPUs on a host (CTK-042): the configuration, the `timing` resource's units, the executor's
// locks, the scheduler with two timed runs at once, and a timing group held only while its run runs.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../load.ts';
import { hostSpec } from '../src/deploy.ts';
import { Hostd, l3Group, timingLocks, withoutHeld } from '../src/hostd.ts';
import { TIMING } from '../src/scheduler.ts';
import type { HostSpec } from '../src/types.ts';
import type { Host } from '../types.ts';
import { CONFIG } from './repo.ts';
import { Driver, demand, until } from './sched-helpers.ts';

const tmp = mkdtempSync(join(tmpdir(), 'gate-timing-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const UU: Host = { name: 'uu', arch: 'x64', root: join(tmp, 'uu'), env: {}, cores: Array.from({ length: 8 }, (_, c) => `${c},${c + 16}`), timing: { cpus: [15, 11] }, quietCores: 8 };

test('timing: a host with two timing CPUs has two units of `timing`; the configuration takes { cpus } and nothing else', async () => {
  assert.deepEqual(hostSpec(UU).exclusive, { [TIMING]: 2 });
  assert.equal(hostSpec(UU).cores, 8);
  assert.equal(hostSpec({ ...UU, timing: undefined }).exclusive, undefined);
  let n = 0;
  const load = (host: string) => {
    const root = join(tmp, `r${n++}`);
    mkdirSync(join(root, '.gate.d'), { recursive: true });
    writeFileSync(join(root, 'package.json'), '{"type":"module"}\n');
    writeFileSync(join(root, '.gate.d', '01-hosts.mjs'), `export default g => { g.host({ name: 'uu', arch: 'x64', root: '/r', env: {}, cores: ['0'], ${host} }); };\n`);
    return loadConfig(root, { workspaces: [] });
  };
  assert.deepEqual((await load('timing: { cpus: [15, 11] }')).hosts['uu']!.timing, { cpus: [15, 11] });
  for (const bad of ['timing: true', 'timing: { cpus: [] }', 'timing: { cpus: [15, 15] }', "timing: { cpus: ['15'] }"])
    await assert.rejects(load(bad), /timing is \{ cpus: \[\.\.\.\] \}/, bad);
  // holds: whole cores, and every timing CPU's together within the host's (one core here)
  assert.deepEqual((await load('timing: { cpus: [15], holds: 1 }')).hosts['uu']!.timing, { cpus: [15], holds: 1 });
  for (const bad of ['timing: { cpus: [15], holds: 0 }', 'timing: { cpus: [15, 11], holds: 1 }', 'timing: { cpus: [15], holds: 1.5 }'])
    await assert.rejects(load(bad), /timing\.holds is the cores each timed run holds/, bad);
  assert.equal(hostSpec({ ...UU, timing: { cpus: [15, 11], holds: 4 } }).timingHolds, 4);
  assert.equal(hostSpec(UU).timingHolds, undefined);
});

test("timing: each CPU's lock, the first one's the file every timed run used before", () => {
  assert.deepEqual(timingLocks([15, 11], '/h/ctk-uu'), ['/h/ctk-uu/.timing.lock', '/h/ctk-uu/.timing.11.lock']);
});

test('timing: the executor reports the host measuring while either lock is held, and tells its jobs the CPUs', async () => {
  const locks = [join(tmp, '.timing.lock'), join(tmp, '.timing.11.lock')];
  for (const l of locks) writeFileSync(l, '');
  const events: Record<string, unknown>[] = [];
  const d = new Hostd(UU, o => events.push(o as Record<string, unknown>), { timingLocks: locks });
  const held = () => events.filter(e => e['ev'] === 'timing').map(e => e['held']);
  d.watchLock();
  assert.deepEqual(held(), [false]);
  // the second CPU's lock alone: the host measures
  const holder = spawn('flock', ['-x', locks[1]!, 'sleep', '30'], { stdio: 'ignore', detached: true });
  try {
    await until('the second lock seen', () => (d.watchLock(), held().at(-1) === true));
  } finally {
    process.kill(-holder.pid!); // flock and its sleep, which holds the lock
  }
  await until('its release seen', () => (d.watchLock(), held().at(-1) === false));
  assert.deepEqual(held(), [false, true, false]);
});

test("timing: a CPU's L3 group from sysfs, and a job's CPUs less the groups timed runs hold", () => {
  const sys = join(tmp, 'sys');
  mkdirSync(join(sys, 'cpu15', 'cache', 'index3'), { recursive: true });
  writeFileSync(join(sys, 'cpu15', 'cache', 'index3', 'shared_cpu_list'), '12-15,28-31\n');
  assert.deepEqual(l3Group(15, sys), [12, 13, 14, 15, 28, 29, 30, 31]);
  assert.deepEqual(l3Group(11, sys), [11]); // sysfs does not say: the CPU alone
  assert.equal(withoutHeld('0-31', []), '0-31');
  assert.equal(withoutHeld('0-31', l3Group(15, sys)), '0,1,2,3,4,5,6,7,8,9,10,11,16,17,18,19,20,21,22,23,24,25,26,27');
  assert.equal(withoutHeld('12,28', l3Group(15, sys)), '12,28'); // nothing left: as it was
});

test('timing: the executor names the groups whose lock is held, only on a host whose runs hold them', async () => {
  const sys = join(tmp, 'sys2');
  for (const [c, g] of [[15, '12-15,28-31'], [11, '8-11,24-27']] as const) {
    mkdirSync(join(sys, `cpu${c}`, 'cache', 'index3'), { recursive: true });
    writeFileSync(join(sys, `cpu${c}`, 'cache', 'index3', 'shared_cpu_list'), `${g}\n`);
  }
  const locks = [join(tmp, 'g.timing.lock'), join(tmp, 'g.timing.11.lock')];
  for (const l of locks) writeFileSync(l, '');
  const held = new Hostd({ ...UU, timing: { cpus: [15, 11], holds: 4 } }, () => {}, { timingLocks: locks, sys });
  const fixed = new Hostd(UU, () => {}, { timingLocks: locks, sys });
  assert.deepEqual(held.heldGroups(), []);
  const holder = spawn('flock', ['-x', locks[1]!, 'sleep', '30'], { stdio: 'ignore', detached: true });
  try {
    await until('the second lock held', () => held.heldGroups().length > 0);
    assert.deepEqual(held.heldGroups(), [8, 9, 10, 11, 24, 25, 26, 27]);
    assert.deepEqual(fixed.heldGroups(), []); // its groups are outside its cores
  } finally {
    process.kill(-holder.pid!); // flock and its sleep, which holds the lock
  }
});

test('timing: a timed run holds its group while it runs: 16 cores, 12 beside one run, 8 beside two', () => {
  const UU16: HostSpec = { name: 'uu', arch: 'x64', cores: 16, threadsPerCore: 2, exclusive: { [TIMING]: 2 }, quietCores: 16, timingHolds: 4 };
  const d = new Driver([UU16]);
  const timed = (who: string) => d.submit({ event: 'timing', requester: who, demands: [demand(`timing/${who}`, 1, { cores: 0, needs: [TIMING] })] });
  assert.equal(d.sched.capacity('uu'), 16);
  for (const k of [1, 2, 3]) d.submit({ event: 'pr', requester: `w${k}`, demands: [demand(`work${k}`, 1, { cores: 4 })] });
  assert.equal(d.running().length, 3);
  timed('a');
  assert.equal(d.sched.capacity('uu'), 12);
  assert.equal(d.sched.held('uu'), 4);
  // 12 cores in use: no more beside the run
  d.submit({ event: 'pr', requester: 'w4', demands: [demand('work4', 1, { cores: 4 })] });
  assert.ok(d.queued().some(j => j.family === 'work4'));
  // a second run would leave 8: it waits for the work above that, which cannot be stopped
  timed('b');
  const b = d.queued().find(j => j.family === 'timing/b')!;
  assert.equal(b.blockKind, 'quiet');
  assert.match(b.blocked!, /waiting for uu to quiet: 12 cores of other work running, at most 8 beside a timed run/);
  d.end(d.running().find(j => j.family === 'work1')!);
  assert.ok(d.running().some(j => j.family === 'timing/b'));
  assert.equal(d.sched.capacity('uu'), 8);
  assert.ok(d.queued().some(j => j.family === 'work4'));
  // both runs end: the groups are the gate's again
  d.end(d.running().find(j => j.family === 'timing/a')!);
  d.end(d.running().find(j => j.family === 'timing/b')!);
  assert.equal(d.sched.capacity('uu'), 16);
  assert.equal(d.sched.held('uu'), 0);
  assert.ok(d.running().some(j => j.family === 'work4'));
});

test('timing: two timed runs at once on a host with two units, a third waits for one; memory-heavy work waits while either measures', () => {
  const SMT: HostSpec = { name: 'uu', arch: 'x64', cores: 8, threadsPerCore: 2, exclusive: { [TIMING]: 2 }, quietCores: 8 };
  const d = new Driver([SMT]);
  const timed = (who: string) => d.submit({ event: 'timing', requester: who, demands: [demand(`timing/${who}`, 1, { cores: 0, needs: [TIMING] })] });
  timed('a');
  timed('b');
  timed('c');
  assert.equal(d.running().filter(j => j.needs.includes(TIMING)).length, 2);
  const waiting = d.queued().find(j => j.needs.includes(TIMING))!;
  assert.equal(waiting.blockKind, 'resource');
  assert.match(waiting.blocked!, /timing on uu is held by j\d+, j\d+/);
  d.sched.setMeasuring('uu', true, 0);
  d.submit({ event: 'pr', requester: 'd', demands: [demand('torture', 5, { memoryHeavy: true, preemptible: true })] });
  assert.match(d.queued().find(j => j.family === 'torture')!.blocked!, /memory-heavy: it waits while j\d+ times on uu/);
  // the first ends: the third takes its unit
  d.end(d.running().find(j => j.family === 'timing/a')!);
  assert.ok(d.running().some(j => j.family === 'timing/c'));
});

test("timing: the repository's timed command builds and runs in the job's own {work}, not the tree's tools/bench/out", () => {
  // two timed runs of one tree may run at once (PR #42 review): run the command with a stand-in node and timed.sh
  const [t] = CONFIG.timings;
  const dir = join(tmp, 'timed-cmd');
  mkdirSync(join(dir, 'bin'), { recursive: true });
  mkdirSync(join(dir, 'tools', 'uu'), { recursive: true });
  writeFileSync(join(dir, 'bin', 'node'), '#!/bin/sh\necho "node $*"\n', { mode: 0o755 });
  writeFileSync(join(dir, 'tools', 'uu', 'timed.sh'), 'shift; "$@"\n');
  const argv = t!.argv.flatMap(a => (a === '{args}' ? ['--workloads', 'fib'] : [a.replaceAll('{label}', 'L').replaceAll('{commit}', 'C').replaceAll('{work}', '/jobs/j1/work')]));
  const r = spawnSync(argv[0]!, argv.slice(1), { cwd: dir, env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env['PATH']}`, HOME: dir }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.match(lines[0]!, / tools\/bench\/bench\.ts build --work \/jobs\/j1\/work\/bench --workloads fib$/);
  assert.match(lines[1]!, / tools\/bench\/bench\.ts run --no-build --work \/jobs\/j1\/work\/bench --label L --out .*\/ctk-uu\/results\/L\.json --workloads fib$/);
});
