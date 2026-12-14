import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { mid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { streamX64 } from '@go-go-golems/ctk-backend';
import { NATIVE_SRC, buildHost, buildRuntime, compileToSo, hostTarget, linkArgs } from '@go-go-golems/ctk-run/native';

for (const indirect of [false, true]) test(`Mid ${indirect ? 'indirect' : 'direct'} tail call returns to an ordinary caller with a private target`, () => {
  const m = mid.program();
  const target = m.declare('target', ['i32'], ['i32']);
  const forward = m.declare('forward', ['i32'], ['i32']);
  const answer = m.declare('answer', ['i32'], ['i32']);
  m.define(target, (b, x) => b.ret(b['i32.add'](x, b['i32.const'](3))));
  m.define(forward, (b, x) => {
    if (indirect) {
      const sig = m.typeIndex(['i32'], ['i32']);
      b['tail.call_indirect'](x, b['i32.const'](m.tableIndex('target')), { sig, table: 0 });
    } else b['tail.call'](x, { func: target });
    b.ret(b['i32.const'](0));
  });
  m.define(answer, (b, x) => b.ret(b['i32.add'](b.call(x, { func: forward, ty: 'i32' }), b['i32.const'](100))));
  m.exportFunction('answer', answer);
  const p = m.finish();
  const web = instantiateWeb(wasmBinary(p));
  assert.equal((web.exports.answer as (x: number) => number)(1), 104);
  const dir = mkdtempSync(join(tmpdir(), 'ctk-tail-'));
  try {
    buildRuntime(dir);
    const host = buildHost(dir);
    const run = (so: string) => {
      const input = `instantiate 0 ${so}\ninvoke 0 x${Buffer.from('answer').toString('hex')} 1\n`;
      assert.equal(execFileSync(host, { input, encoding: 'utf8' }).trim(), 'ok\nok 68');
    };
    const native = nativeInstance(p, dir);
    try {
      assert.deepEqual(native.invoke('answer', [1], { params: ['i32'], results: ['i32'] }), [104]);
    } finally {
      native.close();
    }
    const so = join(dir, 'normal.so');
    compileToSo({ module: p.module, ir: p.ir.clone() }, so, dir);
    run(so);
    if (hostTarget() === 'x64') {
      const assembly: string[] = [];
      const stream = streamX64(p.module, p.ir, lines => assembly.push(lines));
      stream.emit(p.ir);
      stream.finish(p.module);
      const asm = join(dir, 'stream.s'), streamed = join(dir, 'stream.so');
      writeFileSync(asm, assembly.join('\n'));
      execFileSync('cc', linkArgs(asm, streamed, dir));
      run(streamed);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('nested tail drivers restore suspended requests and preserve exception roots through a trap', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-tail-'));
  try {
    const binary = join(dir, 'driver');
    const source = fileURLToPath(new URL('./tail-driver.c', import.meta.url));
    execFileSync('cc', ['-O2', '-Wall', '-I' + NATIVE_SRC, source, '-o', binary]);
    execFileSync(binary);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
