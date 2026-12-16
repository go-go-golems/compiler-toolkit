// Does a Mid leaf need the shared guest runtime? Can Node release its code after one call?
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mid } from '@go-go-golems/ctk-mid';
import { compileMid } from '@go-go-golems/ctk-backend';
import { hostTarget, NATIVE_SRC } from '@go-go-golems/ctk-run/native';

const p = mid.program({ mems: [{ limits: { min: 1 } }] });
const index = p.declare('multiplyHigh', [], []);
p.exportFunction('multiplyHigh', index);
p.define(index, b => {
  const base = b['i32.const'](0), a = { offset: 0, align: 3 };
  const word = b['i64.load'](base, a);
  b['i64.store'](base, b['i64.mulh_s'](word, b['i64.const'](2n)), a);
  b.ret();
});
const { module, ir, features } = p.finish();
const { asm } = compileMid(module, ir, { target: hostTarget(), verify: true, features, vectorize: false });
const dir = mkdtempSync(resolve(tmpdir(), 'cl16-image-'));
const include = [resolve(dirname(process.execPath), '../include/node'), '/usr/include/node', '/usr/local/include/node']
  .find(path => existsSync(resolve(path, 'node_api.h')));
try {
  writeFileSync(resolve(dir, 'kernel.s'), asm);
  const image = resolve(dir, 'kernel.so'), addon = resolve(dir, 'probe.node');
  const cc = (...args) => execFileSync('cc', ['-shared', '-fPIC', '-Wall', ...args], { stdio: 'inherit' });
  cc('-Wl,-z,defs', '-Wl,-z,noexecstack', '-nostdlib', resolve(dir, 'kernel.s'), '-o', image);
  cc('-I', include, '-I', NATIVE_SRC, '-DIMAGE="' + image + '"',
    fileURLToPath(new URL('./10-image.c', import.meta.url)), '-ldl', '-o', addon);
  const probe = createRequire(import.meta.url)(addon);
  probe(new BigInt64Array(1));
  assert.throws(() => probe(new BigInt64Array(new SharedArrayBuffer(8))), /shared view/);
  console.log('window image loaded, called and unmapped on', process.arch);
} finally { rmSync(dir, { recursive: true, force: true }); }
