// The host queue: slots held by flock, a second agent waits and is told who holds them, a slot frees when its holder
// closes it (or exits).

import assert from 'node:assert/strict';
import { closeSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { acquireSlot, trySlot } from '../lock.ts';

const dir = mkdtempSync(join(tmpdir(), 'ctk-gate-locks-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('slots: one holder each; the next agent waits, is told who holds them, and gets the first one freed', async () => {
  const a = await acquireSlot(dir, ['0-1', '2-3'], 'run A', () => assert.fail('A must not wait'));
  const b = await acquireSlot(dir, ['0-1', '2-3'], 'run B', () => assert.fail('B must not wait'));
  assert.deepEqual([a.index, a.cpus, b.index, b.cpus], [0, '0-1', 1, '2-3']);
  assert.equal(trySlot(dir, 0), null);
  let told: string[] = [];
  const c = acquireSlot(dir, ['0-1', '2-3'], 'run C', h => (told = h), 20);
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
