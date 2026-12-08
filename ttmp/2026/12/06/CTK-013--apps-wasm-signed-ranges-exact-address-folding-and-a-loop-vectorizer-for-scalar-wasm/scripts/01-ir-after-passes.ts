// 01-ir-after-passes.ts — CTK-013: print the wasm IR of one function after IR passes (the spec runner's legalization
// names: unroll, bounds, checks, and any added later), to see what the passes did to a benchmark's loops.
//   node --conditions=ctk-source ttmp/.../scripts/01-ir-after-passes.ts FILE.wasm FUNCTION pass,pass,…
import { readFileSync } from 'node:fs';
import { compile } from '../../../../../../apps/wasm/src/runtime.ts';
import { LEGALIZATIONS } from '../../../../../../apps/wasm/src/backend/legalize.ts';

const [file, fn, passes = ''] = process.argv.slice(2);
const c = compile(new Uint8Array(readFileSync(file)));
for (const p of passes.split(',').filter(Boolean)) {
  const f = LEGALIZATIONS[p];
  if (!f) throw new Error(`no pass ${p}: ${Object.keys(LEGALIZATIONS).join(' ')}`);
  f(c.ir);
}
c.ir.fn(fn).print();
