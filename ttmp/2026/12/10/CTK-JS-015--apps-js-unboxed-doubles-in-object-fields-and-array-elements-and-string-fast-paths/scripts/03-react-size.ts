// 03-react-size.ts — the ladder's React rung (design §10.3): its whole program's mid size (values, before and after
// mid's optimizer) and the time of each compile step, then a native run checked against node's output.
//
//   node --conditions=ctk-source --stack-size=4000 $T/scripts/03-react-size.ts [RUNG [SIZES.json]]   (default: react)
// SIZES.json: each function's values before the optimizer, for comparing two trees function by function
//
// Run from apps/js (the third-party directory is found from there). A compile time, not a benchmark: compare runs
// made on the same machine only.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { optimizeMid, WASM3 } from '@go-go-golems/ctk-mid';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-wasm/run/native';
import { bundle } from '../../../../../../apps/js/ladder/ladder.ts';
import { fetchLadder, MANIFEST } from '../../../../../../apps/js/ladder/fetch.ts';
import { capture, compileWhole, importProgram, translate } from '../../../../../../apps/js/src/index.ts';
import { NATIVE_DIR } from '../../../../../../apps/js/src/native.ts';

const name = process.argv[2] ?? 'react';
const rung = MANIFEST.rungs.find(r => r.name === name)!;
const work = mkdtempSync(join(tmpdir(), 'ctk-js-react-'));
const count = (ir: { fns: { blocks: { values(): unknown[] }[] }[] }) =>
  ir.fns.reduce((n, f) => n + f.blocks.reduce((m, b) => m + b.values().length, 0), 0);
const time = <T>(what: string, f: () => T): T => {
  const t = performance.now();
  const r = f();
  console.log(`${what}: ${((performance.now() - t) / 1000).toFixed(1)} s`);
  return r;
};
try {
  const file = bundle(rung, fetchLadder(), work);
  const c = capture(file, { timeout: 120000 });
  const { module } = translate(importProgram(c.listing, readFileSync(file, 'utf8')));
  const p = time('compileWhole', () => compileWhole(module));
  console.log(`mid values: ${count(p.ir)} (functions ${p.ir.fns.length})`);
  if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(Object.fromEntries((p.ir.fns as unknown as { name: string; blocks: { values(): unknown[] }[] }[]).map(f => [f.name, f.blocks.reduce((m, b) => m + b.values().length, 0)]))));
  const ir = p.ir.clone();
  time('optimizeMid', () => optimizeMid(ir));
  console.log(`mid values after the optimizer: ${count(ir)}`);
  time('emit wasm', () => encode(emitModule(p.shell, ir.clone()).module));
  const so = join(work, 'program.so');
  const host = buildWasiHost(NATIVE_DIR);
  time('compileNative', () => compileNative({ module: p.shell, ir, features: WASM3 }, so, NATIVE_DIR));
  const r = runNative(host, so, ['program'], {});
  console.log(`native: exit ${r.code}, ${Buffer.from(r.stdout, 'latin1').toString() === c.stdout ? "node's output" : 'DIFFERENT from node'}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
