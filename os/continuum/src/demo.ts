import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const dir = mkdtempSync(join(tmpdir(), 'continuum-'));
function command(...args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [
    '--conditions=ctk-source', fileURLToPath(new URL('cli.ts', import.meta.url)), join(dir, 'account.db'), ...args,
  ], { encoding: 'utf8' });
  if (args[0] === 'crash') {
    assert.equal(status, 1);
    assert.equal(stdout, 'uncommitted', stderr);
    console.log('exit inside transaction');
    return;
  }
  assert.equal(status, 0, stderr);
  console.log(args.join(' '), stdout.trim());
  return JSON.parse(stdout);
}
try {
  command('start');
  command('post', 'A', '7');
  command('post', 'B', '5');
  const waiting = command('step');
  assert.equal(waiting.waiting, 2);
  command('crash');
  assert.deepEqual(command('inspect'), waiting);
  const done = command('step');
  assert.equal(done.result, 12);
  assert.deepEqual(command('post', 'B', '5'), done);
} finally { rmSync(dir, { recursive: true, force: true }); }
