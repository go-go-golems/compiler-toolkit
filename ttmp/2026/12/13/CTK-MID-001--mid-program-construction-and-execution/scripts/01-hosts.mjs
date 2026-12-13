import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compileSource, compileWhole, prepareWhole, translate } from '@go-go-golems/ctk-js';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { runWebAssembly } from '@go-go-golems/ctk-run/web';
import { outputText } from '@go-go-golems/ctk-run/wasi';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';

for (const entry of ['@go-go-golems/ctk-run/wasi', '@go-go-golems/ctk-run/web', '@go-go-golems/ctk-run/interp', 'apps/workbench/src/run-worker.ts']) {
  const result = await build({ entryPoints: [entry], platform: 'browser', target: 'es2022', bundle: true, minify: true, write: false, metafile: true, conditions: ['ctk-source'] });
  const inputs = Object.keys(result.metafile.inputs);
  const bad = inputs.filter(p => p.includes('apps/wasm/') || p.includes('packages/run/src/native/') || p.includes('run/native.ts'));
  assert.deepEqual(bad, []);
  console.log(JSON.stringify({ entry, inputs: inputs.length, bytes: result.outputFiles[0].contents.length, bad }));
}

const { program } = compileSource('function twice(x){return x+x} console.log(twice(21))');
const whole = compileWhole(translate(program).module);
const prepared = prepareWhole(whole);
const dir = mkdtempSync(join(tmpdir(), 'ctk-mid-usage-'));
const usage = stage => {
  global.gc();
  console.log(JSON.stringify({ stage, liveHeapBytes: process.memoryUsage().heapUsed, peakKiB: process.resourceUsage().maxRSS }));
};
try {
  const host = buildWasiHost(dir);
  usage('prepared');
  for (const target of ['wasm', 'native', 'native', 'wasm']) {
    assert.ok(prepareWhole(whole) === prepared);
    const so = join(dir, 'program.so');
    if (target === 'native') compileNative(prepared, so, dir);
    const result = target === 'native' ? runNative(host, so, ['twice']) : runWebAssembly(wasmBinary(prepared));
    assert.equal(result.code, 0);
    assert.equal(outputText(result, 'utf8').stdout, '42\n');
    usage(target);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
