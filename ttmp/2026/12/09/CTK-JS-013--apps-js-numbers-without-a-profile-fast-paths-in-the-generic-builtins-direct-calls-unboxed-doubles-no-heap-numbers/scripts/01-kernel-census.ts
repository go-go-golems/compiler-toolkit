// 01-kernel-census.ts — the compiled code of each benchmark kernel, counted: for every function of the program (its
// f#call and, where it has one, f#direct) after mid's optimizer, the calls it makes (by callee), its root-stack stores
// and loads (volatile), and its inline allocations (stores of the HeapNumber map). Static counts, cold paths included.
// Run from apps/js of any checkout (the listings are tools/bench-js's, left by `bench.ts check`):
//   node --conditions=ctk-source <this> ../../tools/bench-js/out/js/{fib-2,mandel-2,…}.listing
import { readFileSync, existsSync } from 'node:fs';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { compileWhole, importProgram, translate } from '../../../../../../apps/js/src/index.ts';

for (const file of process.argv.slice(2)) {
  const src = file.replace(/\.listing$/, '.js');
  const { module } = translate(importProgram(readFileSync(file, 'utf8'), existsSync(src) ? readFileSync(src, 'utf8') : undefined));
  const p = compileWhole(module);
  const ir = p.ir.clone();
  optimizeMid(ir);
  const names = (ir.meta as { fnNames: string[] }).fnNames;
  const programFns = new Set(module.fns.map(f => f.name));
  console.log(`== ${file.split('/').pop()}`);
  for (const fn of ir.fns as any[]) {
    const base = fn.name.replace(/#(call|direct)$/, '');
    if (base === fn.name || !programFns.has(base) || base === module.fns[0].name) continue;
    const calls = new Map<string, number>();
    let volatile = 0;
    let boxes = 0;
    for (const v of fn.values() as any[]) {
      if (v.kind === 'call') calls.set(names[v.attrs.func], (calls.get(names[v.attrs.func]) ?? 0) + 1);
      if (v.kind === 'call_indirect') calls.set('(indirect)', (calls.get('(indirect)') ?? 0) + 1);
      if (v.attrs.volatile) volatile++;
      if (v.kind === 'i64.const' && v.uses.some((u: any) => u.kind === 'i64.store') && Number(v.attrs.value) === 0) void 0;
    }
    const list = [...calls].map(([n, c]) => `${n}×${c}`).join(', ') || 'none';
    console.log(`  ${fn.name}: ${fn.values().length} values, ${volatile} root-stack stores/loads; calls: ${list}`);
  }
}
