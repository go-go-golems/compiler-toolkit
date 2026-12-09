// timing.test.ts — two timing CPUs on a host (CTK-042): the configuration, the `timing` resource's units, the executor's
// locks, and the scheduler with two timed runs at once.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../load.ts';
import { hostSpec } from '../src/deploy.ts';
import { Hostd, timingLocks } from '../src/hostd.ts';
import { TIMING } from '../src/scheduler.ts';
import type { HostSpec } from '../src/types.ts';
import type { Host } from '../types.ts';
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
  const holder = spawn('flock', ['-x', locks[1]!, 'sleep', '30'], { stdio: 'ignore' });
  try {
    await until('the second lock seen', () => (d.watchLock(), held().at(-1) === true));
  } finally {
    holder.kill();
  }
  await until('its release seen', () => (d.watchLock(), held().at(-1) === false));
  assert.deepEqual(held(), [false, true, false]);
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
