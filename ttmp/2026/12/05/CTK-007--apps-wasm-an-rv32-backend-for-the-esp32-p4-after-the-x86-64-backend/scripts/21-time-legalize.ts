// 21-time-legalize.ts — time compile and legalize for the v1 modules of one script, and name each module whose
// legalization takes more than 500 ms (how the quadratic br_table rebuild of Step 2 was found).
//   node --conditions=ctk-source ttmp/2026/12/05/CTK-007--…/scripts/21-time-legalize.ts br_table [stage]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { specDir } from '../../../../../../apps/wasm/src/spec/runner.ts';
import { compile } from '../../../../../../apps/wasm/src/runtime.ts';
import { legalize } from '../../../../../../apps/wasm/src/rv32/legalize.ts';
import type { Stage } from '../../../../../../apps/wasm/src/rv32/legalize.ts';

const dir = specDir('v1');
const files = readdirSync(dir).filter(f => f.startsWith(process.argv[2] + '.') && f.endsWith('.wasm'));
let tc = 0,
  tl = 0,
  big = '';
for (const f of files) {
  let c;
  const t0 = performance.now();
  try {
    c = compile(new Uint8Array(readFileSync(join(dir, f))));
  } catch {
    continue;
  }
  const t1 = performance.now();
  legalize(c.ir, { upTo: process.argv[3] as Stage | undefined });
  const t2 = performance.now();
  tc += t1 - t0;
  tl += t2 - t1;
  if (t2 - t1 > 500) big += ` ${f}:${Math.round(t2 - t1)}ms`;
}
console.log(`compile ${Math.round(tc)} ms, legalize ${Math.round(tl)} ms;${big}`);
