import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const search = [resolve(dirname(process.execPath), '../include/node'), '/usr/include/node', '/usr/local/include/node'];
const include = search.find(path => existsSync(resolve(path, 'node_api.h')));
console.log('target', process.arch, process.version, 'N-API', process.versions.napi, 'headers', include);
assert.ok(include, 'no node_api.h in node prefix or system paths');
const tmp = mkdtempSync(resolve(tmpdir(), 'cl16-window-'));
try {
  const so = resolve(tmp, 'probe.node');
  execFileSync('cc', ['-shared', '-fPIC', '-O2', '-Wall', '-I', include,
    fileURLToPath(new URL('./00-window.c', import.meta.url)), '-o', so], { stdio: 'inherit' });
  const stamp = createRequire(import.meta.url)(so);
  const words = new BigInt64Array([-7n, 0n, 41n, 42n]);
  const part = words.subarray(1, 3);
  assert.equal(stamp(part), part);
  assert.deepEqual([...words], [-7n, 0n, 1n, 42n]);
  part[0] = -2n;
  stamp(part);
  assert.equal(part[1], -1n);
  assert.throws(() => stamp(words), /two signed/);
  console.log('offset window', [...words], 'bounds checked');
} finally { rmSync(tmp, { recursive: true, force: true }); }
