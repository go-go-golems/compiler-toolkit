// File locks held by flock (one holder; another waits and gets it when the holder closes it or exits), and the cores
// a host hands its jobs.

import assert from 'node:assert/strict';
import { closeSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { Cores, lockFile, tryLockFile } from '../lock.ts';

const dir = mkdtempSync(join(tmpdir(), 'ctk-gate-locks-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('a lock file: one holder; a waiter gets it once the holder closes it', async () => {
  const f = join(dir, 'prepare.lock');
  const a = tryLockFile(f);
  assert.notEqual(a, null);
  assert.equal(tryLockFile(f), null);
  let got: number | null = null;
  const b = lockFile(f, 20).then(fd => (got = fd));
  await new Promise(r => setTimeout(r, 60));
  assert.equal(got, null, 'it waits while the lock is held');
  closeSync(a!);
  closeSync(await b);
  const again = tryLockFile(f);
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
