// The host queue: slots held by flock, a second agent waits and is told who holds them, a slot frees when its holder
// closes it (or exits). The cores a run hands its jobs.

import assert from 'node:assert/strict';
import { closeSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { acquireSlot, Cores, trySlot } from '../lock.ts';

const dir = mkdtempSync(join(tmpdir(), 'ctk-gate-locks-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('slots: one holder each; the next agent waits, is told who holds them, and gets the first one freed', async () => {
  const a = await acquireSlot(dir, 2, 'run A', () => assert.fail('A must not wait'));
  const b = await acquireSlot(dir, 2, 'run B', () => assert.fail('B must not wait'));
  assert.deepEqual([a.index, b.index], [0, 1]);
  assert.equal(trySlot(dir, 0), null);
  let told: string[] = [];
  const c = acquireSlot(dir, 2, 'run C', h => (told = h), 20);
  await new Promise(r => setTimeout(r, 60));
  assert.deepEqual(told, ['slot 0: run A', 'slot 1: run B']);
  closeSync(b.fd); // B is done
  const got = await c;
  assert.equal(got.index, 1);
  assert.ok(got.waitedMs >= 40);
  closeSync(a.fd);
  closeSync(got.fd);
  const again = trySlot(dir, 0);
  assert.notEqual(again, null);
  closeSync(again!);
});

test('cores: each job its own while the budget holds, from an offset by slot; shared least-loaded beyond it', () => {
  const uu = Array.from({ length: 12 }, (_, c) => `${c},${c + 16}`);
  const first = new Cores(uu, 0);
  const a = first.take(4);
  const b = first.take(4);
  assert.deepEqual([a.cpus, b.cpus], ['0,16,1,17,2,18,3,19', '4,20,5,21,6,22,7,23']);
  first.release(a.ids);
  assert.equal(first.take(2).cpus, '0,16,1,17');
  // the second run on the host starts at the other half
  assert.equal(new Cores(uu, 6).take(1).cpus, '6,22');
  // wrapping, then sharing the least loaded when more is asked than is free (the scheduler never does)
  const small = new Cores(['0', '1', '2'], 2);
  assert.equal(small.take(2).cpus, '0,2');
  const over = small.take(2); // core 1 is free; of the two busy ones, 2 comes first from offset 2
  assert.equal(over.cpus, '1,2');
  small.release(over.ids);
  assert.equal(small.take(1).cpus, '1');
  assert.equal(new Cores(['0', '1'], 0).take(9).ids.length, 2);
  assert.equal(first.all.split(',').length, 24);
});
