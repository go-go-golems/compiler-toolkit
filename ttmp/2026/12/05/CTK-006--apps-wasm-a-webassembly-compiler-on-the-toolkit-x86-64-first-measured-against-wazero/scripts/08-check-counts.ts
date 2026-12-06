// 08-check-counts.ts — the bounds checks of Wasm modules before and after the check optimization (opt/checks.ts):
// mem.check, mem.checks and mem.inbounds values after the bounds legalization, then after checkOpt, verified with
// tk.std.verifySSA. --print prints the optimized IR.
//   node --conditions=ctk-source ttmp/.../scripts/08-check-counts.ts apps/wasm/bench/out/*.wasm [--print]
import { readFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile } from '../../../../../../apps/wasm/src/runtime.ts';
import { boundsChecks } from '../../../../../../apps/wasm/src/backend/legalize.ts';
import { checkOpt } from '../../../../../../apps/wasm/src/opt/index.ts';

const print = process.argv.includes('--print');
for (const f of process.argv.slice(2).filter(a => !a.startsWith('--'))) {
  const c = compile(new Uint8Array(readFileSync(f)));
  c.ir.apply(boundsChecks);
  const count = () => {
    let n = 0, m = 0, ib = 0;
    for (const fn of c.ir.fns)
      for (const v of fn.values() as any[]) {
        if (v.kind === 'mem.check') n++;
        if (v.kind === 'mem.checks') m++;
        if (v.kind === 'mem.inbounds') ib++;
      }
    return `${n} mem.check, ${m} mem.checks, ${ib} mem.inbounds`;
  };
  const before = count();
  c.ir.apply(checkOpt);
  c.ir.apply(tk.std.verifySSA);
  console.log(`${f.split('/').pop()}: ${before} -> ${count()}`);
  if (print) c.ir.print();
}
