import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mid, profileMid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';
import { outputText } from '@go-go-golems/ctk-run/wasi';
import { runWebAssembly } from '@go-go-golems/ctk-run/web';

test('two instances own separate globals and calls preserve instance state', () => {
  const m = mid.program({ globals: [{ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: 0 }] }] });
  const inc = m.declare('inc', [], ['i32']);
  m.define(inc, b => {
    const v = b['i32.add'](b['global.get']({ global: 0, ty: 'i32' }), b['i32.const'](1));
    b['global.set'](v, { global: 0 });
    b.ret(v);
  });
  m.exportFunction('next', inc);
  const p = m.finish();
  const a = instantiate(p), other = instantiate(p);
  assert.deepEqual([a.invoke('next', []), a.invoke('next', []), other.invoke('next', [])], [[1], [2], [1]]);
});

// Two iovecs split a UTF-8 character. The final byte is invalid UTF-8.
// fd_write writes its byte count at 16, after the two 8-byte iovecs.
const data = [0xc3, 0xa9, 0, 0x80];
function command() {
  const m = mid.program({ mems: [{ limits: { min: 1 } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }] });
  const fd = m.importFunction('wasi_snapshot_preview1', 'fd_write', ['i32', 'i32', 'i32', 'i32'], ['i32']);
  const start = m.declare('_start', [], []);
  m.datas.push({ at: 0, bytes: Uint8Array.of(20, 0, 0, 0, 1, 0, 0, 0, 21, 0, 0, 0, 3, 0, 0, 0) }, { at: 20, bytes: Uint8Array.from(data) });
  m.define(start, b => {
    b.call(...[1, 0, 2, 16].map(i => b['i32.const'](i)), { func: fd, ty: 'i32' });
    b.ret();
  });
  m.exportFunction('_start', start);
  return m.finish();
}

test('WASI profiles start fresh and streaming writes leave no collected output', () => {
  const p = command();
  const profile = profileMid(p.ir, p.module, { mode: 'time' });
  const bytes = wasmBinary(p);
  for (const run of [runWasi.bind(null, p), runWebAssembly.bind(null, bytes)]) {
    const r = run({ profile });
    assert.deepEqual([...r.stdout], data);
    assert.equal(r.profile?.functions[0].calls, 1);
    assert.equal(outputText(r, 'utf8').stdout, 'é\0�');
    assert.equal(outputText(r, 'latin1').stdout.charCodeAt(3), 128);
    const stream: number[] = [];
    const next = run({ profile, write: (_fd, bytes) => stream.push(...bytes) });
    assert.deepEqual(stream, data);
    assert.equal(next.stdout.length, 0);
    assert.equal(next.profile?.functions[0].calls, 1);
  }
});

test('both backend request orders preserve the original and write the same bytes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-run-'));
  try {
    const host = buildWasiHost(dir);
    for (const order of [['native', 'wasm'], ['wasm', 'native']]) {
      const p = command();
      for (const target of order) {
        const native = () => {
          const so = join(dir, 'program.so');
          compileNative(p, so, dir);
          return runNative(host, so, ['program']);
        };
        const r = target === 'native' ? native() : runWebAssembly(wasmBinary(p));
        assert.equal(r.code, 0, outputText(r, 'utf8').stderr);
        assert.deepEqual([...r.stdout], data);
      }
      assert.deepEqual([...runWasi(p).stdout], data);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
