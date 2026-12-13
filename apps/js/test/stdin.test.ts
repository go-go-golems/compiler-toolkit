import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { compileToSo } from '@go-go-golems/ctk-wasm/native';
import { buildWasiHost, runNative } from '@go-go-golems/ctk-wasm/run/native';
import { compileSource, compileWhole, translate } from '../src/index.ts';

test('readStdin preserves UTF-16 across reads and rejects malformed UTF-8', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-stdin-'));
  try {
    const { program } = compileSource('const s = readStdin(); console.log(s.length, s.codePointAt(65535));');
    const p = compileWhole(translate(program).module, { stdin: true, gc: { interval: 1, verify: true } });
    const host = buildWasiHost(dir);
    const so = join(dir, 'read.so');
    compileToSo({ module: p.module, ir: p.ir }, so, dir, { opt: false, importsThrow: false });
    const run = (stdin: Uint8Array) => runNative(host, so, ['read'], { stdin });
    const r = run(Buffer.from('a'.repeat(65535) + '🚲λ'));
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, '65538 128690\n');
    for (const bytes of [[0xf0], [0xed, 0xa0, 0x80], [0xe0, 0x80, 0x80], [0xc2, 65], [0xf5]]) {
      const bad = run(Uint8Array.from(bytes));
      assert.match(bad.stderr + bad.stdout, /UTF-8/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
