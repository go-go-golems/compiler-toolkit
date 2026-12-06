// 10-ranges.ts — what the range analysis (opt/ranges.ts) knows about the loops of a Wasm module's functions: for
// each loop, its header's i32 parameters with their range and induction (step, trip count), and the values of its
// body that are addresses of loads and stores, with their ranges. To see why an address is not folded or a check not
// hoisted.
//   node --conditions=ctk-source ttmp/.../scripts/10-ranges.ts apps/wasm/bench/out/nbody.wasm [--fn NAME]
import { readFileSync } from 'node:fs';
import { compile } from '../../../../../../apps/wasm/src/runtime.ts';
import { analyzeRanges } from '../../../../../../apps/wasm/src/opt/index.ts';
import { LOADS, STORES } from '../../../../../../apps/wasm/src/opcodes.ts';

const argv = process.argv.slice(2);
const only = argv.includes('--fn') ? argv[argv.indexOf('--fn') + 1] : null;
const MEM = new Set<string>([...LOADS, ...STORES]);
const fmt = (r: { lo: number; hi: number } | null) => (r ? `[${r.lo}, ${r.hi}]` : '?');
for (const f of argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--fn')) {
  const c = compile(new Uint8Array(readFileSync(f)));
  for (const fn of c.ir.fns as any[]) {
    if (only && fn.name !== only) continue;
    const R = analyzeRanges(fn);
    for (const L of R.loops.all as any[]) {
      console.log(`${fn.name} loop ${L.header.name} (${L.body.length} blocks, latches ${L.latches.map((b: any) => b.name).join(' ')})`);
      // the edges into the loop, and the branch before each (what a guard tests)
      for (const b of L.header.preds as any[]) {
        if (L.body.includes(b)) continue;
        const t = b.terminator;
        const pre = b.preds.length === 1 ? b.preds[0].terminator : null;
        const show = (x: any) => (x ? `${x.kind}(${x.args.map((a: any) => `${a.ref}${a.args.length ? `=${a.kind}(${a.args.map((y: any) => y.ref).join(',')})` : ''}`).join(', ')})` : '-');
        console.log(`  enters from ${b.name}: ${show(t)}; before it ${pre ? `${b.preds[0].name}: ${show(pre)}` : '-'}`);
      }
      const latch = L.latches[0]?.terminator;
      if (latch) console.log(`  latch: ${latch.kind}(${latch.args.map((a: any) => `${a.ref}=${a.kind}(${a.args.map((y: any) => y.ref).join(',')})`).join(', ')})`);
      for (const p of L.header.params as any[]) {
        if (p.type !== 'i32') continue;
        const iv = R.induction(p);
        console.log(`  param ${p.ref} ${fmt(R.of(p))}${iv ? ` iv step ${iv.step} trips ${iv.trips}` : ''}`);
      }
      for (const b of L.body as any[])
        for (const v of b.values() as any[])
          if (MEM.has(v.kind)) console.log(`  ${v.kind} at ${v.arg(0).ref} = ${v.arg(0).kind}(${v.arg(0).args.map((a: any) => a.ref).join(', ')}) ${fmt(R.of(v.arg(0)))}`);
    }
  }
}
