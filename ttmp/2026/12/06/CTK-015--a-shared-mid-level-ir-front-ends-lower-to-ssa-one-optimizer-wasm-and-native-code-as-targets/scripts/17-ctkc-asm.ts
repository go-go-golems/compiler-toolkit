// 17-ctkc-asm.ts — one function of a C file as ctk-c compiles it for x86-64 (CTK-015 phase 4a): the program
// (freestanding, -nostdlib) lowered to mid, optimized (or not, with -O0), then apps/wasm's native backend; prints the
// function's mid (--mid) or its assembler text (default), to see what a pass changes in the code a kernel runs.
//
//   node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/17-ctkc-asm.ts FILE.c NAME [--mid] [-O0] [-fwrapv] [-DX=Y …]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { compileMid } from '@go-go-golems/ctk-wasm';

const repo = resolve(import.meta.dirname, '../../../../../..');
const c = await import(pathToFileURL(resolve(repo, 'apps/c/src/index.ts')).href);
const { fileResolver } = await import(pathToFileURL(resolve(repo, 'apps/c/src/resolve.ts')).href);
const [file, name, ...flags] = process.argv.slice(2);
if (!file || !name) throw new Error('usage: 17-ctkc-asm.ts FILE.c NAME [--mid] [-O0] [-fwrapv] [-DX=Y …]');
const defines = Object.fromEntries(flags.filter(f => f.startsWith('-D')).map(f => { const [k, v] = f.slice(2).split('='); return [k, v ?? '1']; }));
const r = c.compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([resolve(file, '..')]), defines, wrapv: flags.includes('-fwrapv'), optimize: !flags.includes('-O0') });
const p = r.program;
if (flags.includes('--mid')) {
  console.log(String(p.ir.fn(name)));
} else {
  // the backend names a function by its index
  const sym = `__ctkw_f${p.ir.fn(name).meta.index}`;
  const asm: string = compileMid(p.module, p.ir, {}).asm;
  const lines = asm.split('\n');
  const start = lines.findIndex(l => l === `${sym}:`);
  if (start < 0) throw new Error(`no function ${name}: ${lines.filter(l => /^\S+:$/.test(l)).slice(0, 40).join(' ')}`);
  const out: string[] = [];
  for (let k = start; k < lines.length; k++) {
    if (k > start && /^\S+:$/.test(lines[k]!) && !lines[k]!.startsWith('.L')) break;
    out.push(lines[k]!);
  }
  console.log(out.join('\n'));
}
