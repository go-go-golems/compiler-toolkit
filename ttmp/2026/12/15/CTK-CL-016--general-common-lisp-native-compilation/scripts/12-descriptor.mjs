// Exercise the private C guard directly. The public Run API rejects these
// shapes before the compiler runs, so its ordinary tests cannot reach it.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { compileMid } from '@go-go-golems/ctk-backend';
import { mid } from '@go-go-golems/ctk-mid';
const { buildNodeAddon, NATIVE_SRC, hostTarget, assembleSo } = await import(resolve('packages/run/src/native/build.ts'));
const dir = mkdtempSync(resolve(tmpdir(), 'cl16-descriptor-'));
const count = () => readFileSync('/proc/self/maps', 'utf8').split('\n')
  .filter(line => line.includes(dir + '/') && line.includes('.so')).length;
function image(name, param = false, exported = true) {
  const p = mid.program({ mems: [{ limits: { min: 1 } }] });
  const f = p.declare('leaf', param ? ['i64'] : [], []);
  p.define(f, b => b.ret());
  if (exported) p.exportFunction('leaf', f);
  const { module, ir } = p.finish();
  const path = resolve(dir, name + '.so');
  const { asm } = compileMid(module, ir, { target: hostTarget(), verify: true });
  assembleSo(asm, path);
  return path;
}
try {
  const addon = buildNodeAddon(resolve(dir, 'window.node'), [resolve(NATIVE_SRC, 'window.c'), '-ldl']);
  const load = createRequire(import.meta.url)(addon);
  const leaf = image('ok'), wrongSignature = image('param', true), privateCode = image('private', false, false);
  const oldAbi = resolve(dir, 'old.so');
  // The first descriptor field is the version. An incompatible version must
  // be rejected without reading any newer descriptor fields.
  assembleSo('  .section .rodata\n  .globl ctkw_module_desc\nctkw_module_desc:\n  .quad 0\n', oldAbi);
  const missing = resolve(dir, 'absent.so');
  assert.throws(() => load(missing, Uint32Array.of(1)), /absent.so/);
  for (const [path, words] of [[oldAbi, [1]], [privateCode, [1]], [wrongSignature, [1]], [leaf, [1, 1]], [leaf, [65536 / 8 + 1]]]) {
    assert.throws(() => load(path, Uint32Array.from(words)), /invalid native window descriptor/);
    assert.equal(count(), 0);
  }
  const widths = Uint32Array.of(1);
  const live = load(leaf, widths);
  try {
    assert.ok(count() > 0);
    widths[0] = 0;
    assert.throws(() => live.invoke(0, new BigInt64Array(0)), /BigInt64Array/);
    live.invoke(0, new BigInt64Array(1));
  } finally { live.close(); }
  assert.equal(count(), 0);
  console.log('bad descriptors unloaded, private width copy held, valid reload released');
} finally { rmSync(dir, { recursive: true, force: true }); }
