// 04-whole-mid-census.ts — print a function's mid in a whole program (compileWhole), before and after optimizeMid, with a
// census of the calls left in it. Usage: node --conditions=ctk-source 04-whole-mid-census.ts PROGRAM.js FUNCTION [--raw] [--opt]
import { readFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { capture } from '../../../../../../apps/js/src/capture.ts';
import { importProgram } from '../../../../../../apps/js/src/program.ts';
import { translate } from '../../../../../../apps/js/src/translate.ts';
import { compileWhole } from '../../../../../../apps/js/src/whole.ts';

const [file, fn, ...flags] = process.argv.slice(2);
const cap = capture(file);
const program = importProgram(cap.listing, readFileSync(file, 'utf8'));
const { module } = translate(program);
module.apply(tk.std.verifySSA);
const p = compileWhole(module);
const names: string[] = (p.ir.meta as any).fnNames;
const target = `${fn}#call`;
const census = (ir: any, label: string) => {
  const f = ir.fns.find((g: any) => g.name === target) ?? ir.fns[names.indexOf(target)];
  console.log(`(fn name ${f.name})`);
  const calls = new Map<string, number>();
  let values = 0;
  let vstores = 0;
  let vloads = 0;
  for (const b of f.blocks) for (const v of b.values()) {
    values++;
    if (v.attrs.volatile && /store/.test(v.kind)) vstores++;
    if (v.attrs.volatile && /load/.test(v.kind)) vloads++;
    if (v.kind === 'call') { const n = names[v.attrs.func] ?? String(v.attrs.func); calls.set(n, (calls.get(n) ?? 0) + 1); }
    if (v.kind === 'call_indirect') calls.set('(call_indirect)', (calls.get('(call_indirect)') ?? 0) + 1);
  }
  console.log(`== ${label}: ${target}: ${f.blocks.length} blocks, ${values} values, ${vstores} volatile stores, ${vloads} volatile loads (the root stack); calls: ${[...calls].map(([k, n]) => `${k}×${n}`).join(', ')}`);
  if (flags.includes(label === 'raw' ? '--raw' : '--opt')) f.print();
};
census(p.ir, 'raw');
const ir = p.ir.clone();
optimizeMid(ir);
census(ir, 'optimized');
