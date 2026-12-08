// 05-verify-ssa.ts — translate Wasm modules to the wasm IR and run tk.std.verifySSA on each (the spec runner does
// this for the spec modules; this does it for any module, e.g. the benchmarks).
//   node --conditions=ctk-source ttmp/.../scripts/05-verify-ssa.ts apps/wasm/bench/out/*.wasm
import { readFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile } from '../../../../../../apps/wasm/src/runtime.ts';
import { WASM2 } from '../../../../../../apps/wasm/src/module.ts';

for (const f of process.argv.slice(2)) {
  const c = compile(new Uint8Array(readFileSync(f)), WASM2);
  try {
    c.ir.apply(tk.std.verifySSA);
    console.log(`${f}: ok`);
  } catch (e) {
    console.log(`${f}: ${(e as Error).message.slice(0, 800)}`);
  }
}
