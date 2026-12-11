// timing.test.ts — timing slots on a host (CTK-042, CTK-043): the configuration, the executor's locks and a timed
// item's slot, the scheduler's firm and elastic groups, a timing request as a build and items spread over the slots,
// and the repository's timed commands.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../load.ts';
import { catalogueOf } from '../src/catalogue.ts';
import { timingItems } from '../src/cli.ts';
import { hostSpec } from '../src/deploy.ts';
import { Hostd, l3Group, timingLocks, withoutHeld } from '../src/hostd.ts';
import { changeOf, plan } from '../src/plan.ts';
import { TIMING, TIMING_HOST } from '../src/scheduler.ts';
import type { HostSpec, Job } from '../src/types.ts';
import type { Host } from '../types.ts';
import { CONFIG } from './repo.ts';
import { Driver, demand, until } from './sched-helpers.ts';

const tmp = mkdtempSync(join(tmpdir(), 'gate-timing-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const UU: Host = { name: 'uu', arch: 'x64', root: join(tmp, 'uu'), env: {}, cores: Array.from({ length: 8 }, (_, c) => `${c},${c + 16}`), timing: { groups: [[15], [11]] }, quietCores: 8 };

test('timing: a host names its timing CPUs by L3 group, which are firm, and what a group holds; the old { cpus } is refused', async () => {
  assert.deepEqual(hostSpec(UU).timing, { groups: [[15], [11]], firm: 2, holds: 0 });
  assert.equal(hostSpec(UU).exclusive, undefined);
  assert.equal(hostSpec({ ...UU, timing: undefined }).timing, undefined);
  assert.deepEqual(hostSpec({ ...UU, timing: { groups: [[15, 13], [11], [7]], firm: 1, holds: 2 } }).timing, { groups: [[15, 13], [11], [7]], firm: 1, holds: 2 });
  let n = 0;
  const load = (host: string) => {
    const root = join(tmp, `r${n++}`);
    mkdirSync(join(root, '.gate.d'), { recursive: true });
    writeFileSync(join(root, 'package.json'), '{"type":"module"}\n');
    writeFileSync(join(root, '.gate.d', '01-hosts.mjs'), `export default g => { g.host({ name: 'uu', arch: 'x64', root: '/r', env: {}, cores: ['0', '1', '2', '3'], ${host} }); };\n`);
    return loadConfig(root, { workspaces: [] });
  };
  assert.deepEqual((await load('timing: { groups: [[15], [11]], firm: 1, holds: 2 }')).hosts['uu']!.timing, { groups: [[15], [11]], firm: 1, holds: 2 });
  for (const bad of ['timing: true', 'timing: { cpus: [15, 11] }', 'timing: { groups: [] }', 'timing: { groups: [[15], [15]] }', "timing: { groups: [['15']] }", 'timing: { groups: [[]] }'])
    await assert.rejects(load(bad), /timing is \{ groups: \[\[cpu, …\], …\], firm\?, holds\? \}/, bad);
  await assert.rejects(load('timing: { groups: [[15]], firm: 2 }'), /timing\.firm is how many groups/);
  // holds: whole cores, and every group's together within the host's (four cores here)
  for (const bad of ['timing: { groups: [[15]], holds: 0 }', 'timing: { groups: [[15], [11], [7]], holds: 2 }', 'timing: { groups: [[15]], holds: 1.5 }'])
    await assert.rejects(load(bad), /timing\.holds is the cores a group holds/, bad);
});

test("timing: each CPU's lock, the first one's the file every timed run used before", () => {
  assert.deepEqual(timingLocks([15, 11, 7], '/h/ctk-uu'), ['/h/ctk-uu/.timing.lock', '/h/ctk-uu/.timing.11.lock', '/h/ctk-uu/.timing.7.lock']);
});

test('timing: the executor reports the host measuring while any lock is held', async () => {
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

test('timing: a timed item starts with every timing CPU and its own slot in its environment', () => {
  // a tree whose agent does nothing: the job file is what the executor gives the job
  const tree = join(tmp, 'tree');
  mkdirSync(join(tree, 'tools', 'gate'), { recursive: true });
  writeFileSync(join(tree, 'tools', 'gate', 'job.ts'), '');
  writeFileSync(join(tree, 'tools', 'gate', 'agent.ts'), '');
  const d = new Hostd({ ...UU, timing: { groups: [[15], [11], [7]], firm: 2, holds: 1 } }, () => {}, { root: join(tmp, 'hostd'), trees: { T: tree }, timingLocks: [] });
  const env = (id: string) => (JSON.parse(readFileSync(join(tmp, 'hostd', 'gated', 'jobs', id, 'job.json'), 'utf8')) as { env: Record<string, string> }).env;
  d.startJob({ id: 's1', tree: 'T', run: { tool: 'tools/gate' }, argv: ['true'], items: ['kernel/fib'], coarse: true, timeoutMs: 60_000, slot: 11 });
  d.startJob({ id: 's2', tree: 'T', run: { tool: 'tools/gate' }, argv: ['true'], items: ['ok'], coarse: true, timeoutMs: 60_000 });
  assert.equal(env('s1')['CTK_UU_TIMING_CPUS'], '15 11 7');
  assert.equal(env('s1')['CTK_UU_TIMING_CPU'], '11');
  assert.equal(env('s2')['CTK_UU_TIMING_CPU'], undefined);
});

test("timing: a CPU's L3 group from sysfs, and a job's CPUs less the groups timed items hold", () => {
  const sys = join(tmp, 'sys');
  mkdirSync(join(sys, 'cpu15', 'cache', 'index3'), { recursive: true });
  writeFileSync(join(sys, 'cpu15', 'cache', 'index3', 'shared_cpu_list'), '12-15,28-31\n');
  assert.deepEqual(l3Group(15, sys), [12, 13, 14, 15, 28, 29, 30, 31]);
  assert.deepEqual(l3Group(11, sys), [11]); // sysfs does not say: the CPU alone
  assert.equal(withoutHeld('0-31', []), '0-31');
  assert.equal(withoutHeld('0-31', l3Group(15, sys)), '0,1,2,3,4,5,6,7,8,9,10,11,16,17,18,19,20,21,22,23,24,25,26,27');
  assert.equal(withoutHeld('12,28', l3Group(15, sys)), '12,28'); // nothing left: as it was
});

test('timing: the executor names the groups whose lock is held, only on a host whose groups hold cores', async () => {
  const sys = join(tmp, 'sys2');
  for (const [c, g] of [[15, '12-15,28-31'], [11, '8-11,24-27']] as const) {
    mkdirSync(join(sys, `cpu${c}`, 'cache', 'index3'), { recursive: true });
    writeFileSync(join(sys, `cpu${c}`, 'cache', 'index3', 'shared_cpu_list'), `${g}\n`);
  }
  const locks = [join(tmp, 'g.timing.lock'), join(tmp, 'g.timing.11.lock')];
  for (const l of locks) writeFileSync(l, '');
  const held = new Hostd({ ...UU, timing: { groups: [[15], [11]], holds: 4 } }, () => {}, { timingLocks: locks, sys });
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

// ------------------------------------------------------------------ the scheduler's slots

/** uu as configured: 16 cores, the groups of CPUs 15 and 11 firm, the group of CPU 7 elastic, 4 cores a group */
const UU16: HostSpec = { name: 'uu', arch: 'x64', cores: 16, threadsPerCore: 2, timing: { groups: [[15], [11], [7]], firm: 2, holds: 4 }, quietCores: 16 };
const timed = (d: Driver, who: string, n = 1) => d.submit({ event: 'timing', requester: who, task: `timing/${who}`, demands: [demand(`timing/${who}`, n, { cores: 0, needs: [TIMING], maxItems: 1 })] });
const slots = (d: Driver) => d.running().filter(j => j.needs.includes(TIMING)).map(j => j.slot).sort((a, b) => a! - b!);

test('timing: a firm group is held while its item runs: 16 cores, 12 beside one item, 8 beside two', () => {
  const d = new Driver([{ ...UU16, timing: { ...UU16.timing!, groups: [[15], [11]] } }]);
  assert.equal(d.sched.capacity('uu'), 16);
  for (const k of [1, 2, 3]) d.submit({ event: 'pr', requester: `w${k}`, demands: [demand(`work${k}`, 1, { cores: 4 })] });
  assert.equal(d.running().length, 3);
  timed(d, 'a');
  assert.deepEqual(slots(d), [15]);
  assert.equal(d.sched.capacity('uu'), 12);
  assert.equal(d.sched.held('uu'), 4);
  // 12 cores in use: no more beside the item
  d.submit({ event: 'pr', requester: 'w4', demands: [demand('work4', 1, { cores: 4 })] });
  assert.ok(d.queued().some(j => j.family === 'work4'));
  // a second item would leave 8: it waits for the work above that, which cannot be stopped
  timed(d, 'b');
  const b = d.queued().find(j => j.family === 'timing/b')!;
  assert.equal(b.blockKind, 'quiet');
  assert.match(b.blocked!, /waiting for uu to quiet: 12 cores of other work running, at most 8 beside a timed run/);
  d.end(d.running().find(j => j.family === 'work1')!);
  assert.deepEqual(slots(d), [11, 15]);
  assert.equal(d.sched.capacity('uu'), 8);
  assert.ok(d.queued().some(j => j.family === 'work4'));
  // both end: the groups are the gate's again
  d.end(d.running().find(j => j.family === 'timing/a')!);
  d.end(d.running().find(j => j.family === 'timing/b')!);
  assert.equal(d.sched.capacity('uu'), 16);
  assert.equal(d.sched.held('uu'), 0);
  assert.ok(d.running().some(j => j.family === 'work4'));
});

test("timing: a request's items spread over the open slots, the elastic group's too while the gate needs nothing", () => {
  const d = new Driver([UU16]);
  timed(d, 'a', 7);
  // three slots: both firm groups and the elastic one (12 cores held, 4 left, 2 of them kept for tests)
  assert.deepEqual(slots(d), [7, 11, 15]);
  assert.equal(d.sched.capacity('uu'), 4);
  const waiting = d.queued().find(j => j.family === 'timing/a')!;
  assert.equal(waiting.blockKind, 'resource');
  assert.match(waiting.blocked!, /timing on uu: every open slot is in use \(15: j\d+, 11: j\d+, 7: j\d+\)/);
  // each item ends: the next takes its slot, until none is left
  for (let k = 0; k < 7; k++) d.end(d.running().find(j => j.family === 'timing/a')!);
  assert.equal(d.running().length, 0);
  assert.equal(d.sched.capacity('uu'), 16);
});

test('timing: the elastic group closes while gate work waits, and is not taken from running work', () => {
  const d = new Driver([UU16]);
  // gate work charged 6 of 16: two firm groups (8) fit beside it, the elastic one (4 more, 2 kept) does not
  d.submit({ event: 'checkpoint', requester: 'w', demands: [demand('work', 1, { cores: 6 })] });
  timed(d, 'a', 5);
  assert.deepEqual(slots(d), [11, 15]);
  assert.match(d.queued().find(j => j.family === 'timing/a')!.blocked!, /7 is elastic and closed: 6 of 8 cores in use, a group holds 4 and 2 stay free/);
  d.end(d.running().find(j => j.family === 'work')!);
  // the gate is idle: the elastic group opens
  assert.deepEqual(slots(d), [7, 11, 15]);
  // a test arrives and fits in what is left; then a wider one waits: the elastic slot is not refilled when its item ends
  d.submit({ event: 'test', requester: 't', demands: [demand('quick', 1, { cores: 2 })] });
  assert.ok(d.running().some(j => j.family === 'quick'));
  d.submit({ event: 'checkpoint', requester: 'w2', demands: [demand('wide', 1, { cores: 4 })] });
  assert.ok(d.queued().some(j => j.family === 'wide'));
  d.end(d.running().find(j => j.slot === 7)!);
  assert.deepEqual(slots(d), [11, 15]);
  assert.ok(d.running().some(j => j.family === 'wide'));
  assert.equal(d.killed.length, 0); // nothing was stopped for timing
});

test('timing: two requests share the slots; the second does not wait behind every item of the first', () => {
  const d = new Driver([{ ...UU16, timing: { groups: [[15], [11]], firm: 2, holds: 4 } }]);
  timed(d, 'a', 6);
  timed(d, 'b', 2);
  const order: string[] = [];
  for (let k = 0; k < 8; k++) {
    // the item that started first ends first, a second later
    const j = d.running().filter(x => x.needs.includes(TIMING)).sort((x, y) => x.startedAt! - y.startedAt! || Number(x.id.slice(1)) - Number(y.id.slice(1)))[0]!;
    order.push(j.family.slice(-1));
    d.now += 1000;
    d.end(j);
  }
  // fair queueing by slot-time: b, with less work left, takes the next two slots
  assert.equal(order.join(''), 'aabbaaaa');
  assert.deepEqual([...order].sort().join(''), 'aaaaaabb');
});

test('timing: groups with two slots hold their cores once', () => {
  const d = new Driver([{ ...UU16, timing: { groups: [[15, 13], [11, 9]], firm: 2, holds: 4 } }]);
  timed(d, 'a', 3);
  // the second slot of a held group costs nothing: it is taken before another group
  assert.deepEqual(slots(d), [11, 13, 15]);
  assert.equal(d.sched.held('uu'), 8);
  timed(d, 'b', 1);
  assert.deepEqual(slots(d), [9, 11, 13, 15]);
  assert.equal(d.sched.held('uu'), 8);
});

test('timing: a timed item restored without a slot is put on the first free one', () => {
  const d = new Driver([UU16]);
  timed(d, 'a', 1);
  const j = d.running()[0]!;
  delete (j as Partial<Job>).slot; // as a scheduler from before CTK-043 left it
  assert.deepEqual([...d.sched.slotsInUse('uu')], [[15, j.id]]);
  timed(d, 'b', 1);
  assert.deepEqual(d.running().map(x => x.slot), [undefined, 11]);
  assert.equal(d.sched.held('uu'), 8);
});

test('timing: a timing request is its build on a host with slots, then its items after it', () => {
  const d = new Driver([UU16, { name: 'vv', arch: 'x64', cores: 8 }]);
  d.submit({
    event: 'timing',
    requester: 'a',
    task: 'timing/a',
    demands: [demand('timing/a:build', ['build'], { cores: 1, needs: [TIMING_HOST], label: 'build' }), demand('timing/a', 3, { cores: 0, needs: [TIMING], maxItems: 1, after: ['build'] })],
  });
  const build = d.running().find(j => j.family === 'timing/a:build')!;
  assert.equal(build.host, 'uu'); // vv has no timing slots: not the build's host either
  assert.equal(build.slot, undefined);
  assert.equal(d.sched.held('uu'), 0);
  assert.equal(slots(d).length, 0);
  d.end(build);
  assert.deepEqual(slots(d), [7, 11, 15]);
});

// ------------------------------------------------------------------ the planner, the client, the repository's commands

test("timing: the planner makes a timing request its family's build and its items, one job each, after the build", () => {
  const cat = catalogueOf(CONFIG);
  const f = cat.timings()[0]!;
  assert.ok(f.timing!.list && f.timing!.build, "the repository's timing family lists its items and builds once");
  const p = plan({ event: 'timing', change: changeOf(cat, []), inputs: () => 'in', tree: 'T', cat });
  assert.deepEqual(p.requests[0]!.demands.map(dm => [dm.family, dm.label, dm.after, dm.maxItems, dm.needs]), [
    [`${f.name}:build`, 'build', undefined, undefined, [TIMING_HOST]],
    [f.name, undefined, ['build'], 1, [TIMING]],
  ]);
  // each carries the family's run: the server starts no job without one (the first deployment's build failed so)
  assert.ok(cat.tool && p.requests[0]!.demands.every(dm => dm.run?.tool === cat.tool), 'every demand says where the gate is in the tree');
});

test("timing: the client lists a request's items with its family's lister, in the worktree", () => {
  const dir = join(tmp, 'lister');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'list.sh'), 'for a in "$@"; do echo "$a"; done; echo kernel/fib\n');
  assert.deepEqual(timingItems(dir, ['bash', 'list.sh', 'js/a', 'js/b']), ['js/a', 'js/b', 'kernel/fib']);
  assert.throws(() => timingItems(dir, ['bash', '-c', 'echo nope >&2; exit 3']), /the items could not be listed .*: nope/);
  assert.throws(() => timingItems(dir, ['true']), /printed no items/);
});

test("timing: the repository's timed commands build into the request's directory and measure one item there", () => {
  // the build and the measure command, with a stand-in node and timed.sh
  const [t] = CONFIG.timings;
  const dir = join(tmp, 'timed-cmd');
  for (const d of ['bin', 'tools/uu', 'tools/bench']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'tools', 'bench', 'timing.sh'), readFileSync(join(CONFIG.root, 'tools', 'bench', 'timing.sh')));
  writeFileSync(join(dir, 'bin', 'node'), '#!/bin/sh\necho "node $*" | tee -a "$HOME/node.log"\n', { mode: 0o755 });
  writeFileSync(join(dir, 'tools', 'uu', 'timed.sh'), 'shift; "$@"\n');
  const sub = (a: string[], extra: string[]) => a.flatMap(x => (x === '{args}' ? extra : [x.replaceAll('{label}', 'L').replaceAll('{commit}', 'C').replaceAll('{tree}', 'abc').replaceAll('{item}', 'kernel/fib')]));
  const run = (argv: string[]) => spawnSync(argv[0]!, argv.slice(1), { cwd: dir, env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env['PATH']}`, HOME: dir }, encoding: 'utf8' });
  const b = run(sub(t!.build!.argv, ['--rounds', '3']));
  assert.equal(b.status, 0, b.stderr);
  assert.match(b.stdout, /tools\/bench\/bench\.ts build --work .*\/ctk-uu\/timing\/L-abc\/work --rounds 3$/m);
  const m = run(sub(t!.argv, ['--rounds', '3']));
  assert.equal(m.status, 0, m.stderr);
  assert.match(m.stdout, /tools\/bench\/bench\.ts run --no-build --work .*\/ctk-uu\/timing\/L-abc\/work --label L --out .*\/ctk-uu\/results\/L\/kernel-fib\.json --rounds 3 --workloads kernel\/fib$/m);
  assert.match(readFileSync(join(dir, 'node.log'), 'utf8'), /tools\/bench\/bench\.ts report --parts .*\/ctk-uu\/results\/L\/.*\.json --out .*\/ctk-uu\/results\/L\.json --md .*\/L\.md --csv .*\/L\.csv$/m);
});
