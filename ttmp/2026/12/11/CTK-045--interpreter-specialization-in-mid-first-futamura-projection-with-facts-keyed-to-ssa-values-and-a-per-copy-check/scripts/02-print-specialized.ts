// CTK-045: print a program's functions at three points: STAGE=before (compiled with -fno-specialize, optimized: the
// interpreter and its callers as they are without the pass), STAGE=raw (right after specializeMid, before optimizeMid),
// STAGE=after (default: specialized and optimized). Also prints the pass's report (refusals, nodes, keys, leaders).
// Usage (from apps/c, copied into test/specialize/ so the package imports resolve; 05-record-ir-and-checks.sh does it):
//   STAGE=after FNS=sum,negsum node --conditions=ctk-source test/specialize/.p.ts FILE.c
import { readFileSync } from 'node:fs';
import { compileProgram } from '@go-go-golems/ctk-c';
import { fileResolver, INCLUDE_DIR } from '@go-go-golems/ctk-c/resolve';
const file = process.argv[2]!;
const stage = process.env.STAGE ?? 'after';
const fns = (process.env.FNS ?? 'sum').split(',');
const show = (ir: { fn(n: string): unknown }) => { for (const f of fns) { try { console.log(String(ir.fn(f))); } catch { /* absent */ } } };
const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], {
  resolve: fileResolver([], { system: [INCLUDE_DIR] }),
  specialize: stage !== 'before',
  onSpecialized: (rep, ir) => {
    console.log('refused', JSON.stringify(rep.refused));
    for (const s of rep.specialized) console.log('nodes', s.nodes.length, 'keys', s.keys.length, 'leaders', JSON.stringify(s.leaders), 'refines', s.refines.length, 'materialized', s.materialized);
    if (stage === 'raw') show(ir as never);
  },
});
if (r.warnings.length) console.log(r.warnings.join('\n'));
if (stage !== 'raw') show(r.program.ir as never);
