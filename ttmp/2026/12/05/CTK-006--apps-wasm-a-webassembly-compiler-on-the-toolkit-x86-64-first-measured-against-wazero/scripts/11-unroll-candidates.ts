// 11-unroll-candidates.ts — the loops of one block that opt/unroll.ts considers, per function of a Wasm module: their
// value count, whether the trip count is exact, the trip count, and the factor unrollFactor would choose.
//   node --conditions=ctk-source ttmp/.../scripts/11-unroll-candidates.ts apps/wasm/bench/out/*.wasm
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { compile } from '../../../../../../apps/wasm/src/runtime.ts';
import { analyzeRanges, unrollFactor } from '../../../../../../apps/wasm/src/opt/index.ts';

for (const f of process.argv.slice(2)) {
  const c = compile(new Uint8Array(readFileSync(f)));
  for (const fn of c.ir.fns as any[]) {
    const R = analyzeRanges(fn);
    for (const L of R.loops.all as any[]) {
      if (L.body.length !== 1) continue;
      const n = [...L.header.values()].length;
      const iv = (L.header.params as any[]).map(p => R.induction(p)).find(x => x);
      console.log(`${basename(f).padEnd(18)} ${fn.name.padEnd(14)} ${L.header.name.padEnd(8)} values ${String(n).padStart(4)}  trips ${iv ? String(iv.trips).padStart(7) : '      ?'} ${iv?.exact ? 'exact' : '     '}  factor ${iv?.exact ? unrollFactor(iv.trips, n) : 0}`);
    }
  }
}
