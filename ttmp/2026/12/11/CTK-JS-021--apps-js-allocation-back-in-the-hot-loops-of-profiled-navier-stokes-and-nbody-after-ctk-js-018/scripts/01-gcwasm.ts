// 01-gcwasm.ts (node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8000 <this file> …, from any directory of the repository) LISTING JS PROFILE OUT.wasm [OPTS_JSON]: compile as ours-pgo-wasm (tierUpOnEntry) with extra compileWhole
// options; $DUMP=f prints f's tjs (and $DUMP_MID=1 its optimized mid) instead of only writing OUT.wasm
import { readFileSync, writeFileSync } from 'node:fs';
import { buildWasm, compileWhole, importProgram, readProfile, translate } from '@go-go-golems/ctk-js';
import { optimizeMid } from '@go-go-golems/ctk-mid';
const [listing, js, prof, out, opts] = process.argv.slice(2);
const { module } = translate(importProgram(readFileSync(listing!, 'latin1'), readFileSync(js!, 'utf8')));
const p = compileWhole(module, { profile: readProfile(readFileSync(prof!, 'utf8')), tierUpOnEntry: true, ...(opts ? JSON.parse(opts) : {}) });
const dump = process.env['DUMP'];
if (dump) {
  for (const f of p.tjs.fns) if (f.name === dump) f.print();
  if (process.env['DUMP_MID']) { const ir = p.ir.clone(); optimizeMid(ir); for (const f of ir.fns) if (f.name.startsWith(`${dump}#`)) f.print(); }
}
writeFileSync(out!, buildWasm(p).bytes);
