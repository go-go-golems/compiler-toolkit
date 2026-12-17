// Runtime and negative-control probe. Run only through the ticket suite.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { closeSync, constants as f, fstatSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mid, writeMid } from '@go-go-golems/ctk-mid';

const dir = mkdtempSync(join(tmpdir(), 'ctk-product-probe-'));
const fd = openSync(dir, f.O_RDONLY | f.O_DIRECTORY | f.O_NOFOLLOW);
try {
  const parent = '/proc/self/fd/' + fd;
  assert.equal(fstatSync(fd).uid, process.geteuid());
  const p = mid.program({ mems: [{ limits: { min: 1, max: 1 } }] });
  const fn = p.declare('identity', [], []);
  p.exportFunction('identity', fn);
  p.define(fn, b => b.ret());
  const program = p.finish();
  const key = ir => createHash('sha256').update(writeMid(program.module, ir)).digest();
  const data = key(program.ir);
  assert(data.equals(key(program.ir.clone())));
  const pending = join(parent, '.pending'), product = join(parent, 'published');
  writeFileSync(pending, data, { flag: 'wx', mode: 0o600 });
  assert.throws(() => openSync(pending, 'wx', 0o600), /EEXIST/);
  renameSync(pending, product);
  assert(readFileSync(product).equals(data));
  console.log('directory descriptor, owner, private exclusive write, rename, repeated Mid digest OK');
  if (process.argv[2] === 'control') assert(!data.equals(key(program.ir)), 'deliberately inverted digest comparison');
} finally {
  closeSync(fd);
  rmSync(dir, { recursive: true });
}
