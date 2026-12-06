// 07-vectorize-census.ts — CTK-013: what opt/vectorize.ts does with every loop of some modules: one line per loop
// (module, function, loop header, vectorized / refused / skipped, the reason), then a count per verdict and reason.
// The IR is the translator's (as the x86-64 pipeline has it before vectorizing); each function is verified after.
//   node --conditions=ctk-source ttmp/.../scripts/07-vectorize-census.ts FILE.wasm … [--ir FN] [--md]
//     --ir FN   also print function FN's IR after vectorizing (of the first file)
//     --md      the per-loop lines as a Markdown table
import { readFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile } from '../../../../../../apps/wasm/src/runtime.ts';
import { vectorizeFn } from '../../../../../../apps/wasm/src/opt/vectorize.ts';
import type { VectorizeDecision } from '../../../../../../apps/wasm/src/opt/vectorize.ts';

const args = process.argv.slice(2);
const irFn = args.includes('--ir') ? args[args.indexOf('--ir') + 1] : null;
const md = args.includes('--md');
const files = args.filter((a, i) => a.endsWith('.wasm') && args[i - 1] !== '--ir');
const rows: (VectorizeDecision & { module: string })[] = [];
files.forEach((file, fi) => {
  const c = compile(new Uint8Array(readFileSync(file)));
  for (const fn of c.ir.fns as any[]) {
    const log: VectorizeDecision[] = [];
    vectorizeFn(fn, log);
    for (const d of log) rows.push({ module: file.split('/').pop()!.replace(/\.wasm$/, ''), ...d });
    if (fi === 0 && irFn && fn.name === irFn) console.log(fn.format ? fn.format() : String(fn));
  }
  c.ir.apply(tk.std.verifySSA);
});
if (md) {
  console.log('| module | function | loop | verdict | reason |\n|---|---|---|---|---|');
  for (const r of rows) console.log(`| ${r.module} | ${r.fn} | ${r.loop} | ${r.verdict} | ${r.reason} |`);
} else for (const r of rows) console.log(`${r.module} ${r.fn} ${r.loop}: ${r.verdict} — ${r.reason}`);
const count = new Map<string, number>();
for (const r of rows) {
  const k = `${r.verdict}: ${r.verdict === 'vectorized' ? '' : r.reason.replace(/\(.*\)/, '(…)')}`;
  count.set(k, (count.get(k) ?? 0) + 1);
}
console.log(`\n${rows.length} loops`);
for (const [k, n] of [...count].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(4)}  ${k}`);
