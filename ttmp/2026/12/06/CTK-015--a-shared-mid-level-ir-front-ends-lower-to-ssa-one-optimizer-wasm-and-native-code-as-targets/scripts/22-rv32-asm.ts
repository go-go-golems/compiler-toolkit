// 22-rv32-asm.ts — named functions of a ctk-c program (a .mid file, apps/c/src/midfile.ts) as the RV32 backend of a tree
// compiles them, printed as GNU as text (CTK-015 phase 4b: Doom's renderer loops against riscv32-esp-elf-gcc -O2's).
// TREE is a checkout of the repository; its apps/wasm and packages/rv32 do the work. The program is only compiled.
//
//   node --conditions=ctk-source --stack-size=4000 22-rv32-asm.ts TREE FILE.mid NAME[,NAME…] [--stats]
// --stats prints only each function's instruction count, spill slots and frame, and the program's code bytes.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [tree, file, names, ...rest] = process.argv.slice(2);
if (!tree || !file || !names) throw new Error('usage: 22-rv32-asm.ts TREE FILE.mid NAME[,NAME…] [--stats]');
const T = resolve(tree);
const load = (p: string) => import(pathToFileURL(resolve(T, p)).href);
const { readProgram } = await load('apps/c/src/midfile.ts');
const { compileRv32Mid } = await load('apps/wasm/src/index-rv32.ts');
const { printAs } = await load('packages/rv32/src/print.ts');
const prog = readProgram(resolve(file));
const fns = prog.ir.fns as { name: string; meta: { index: number } }[];
const want = new Map<string, string>(names.split(",").flatMap(n => fns.filter(f => f.name === n).map(f => [`f${f.meta.index}`, n] as [string, string])));
const out = compileRv32Mid(prog.module, prog.ir, {});
const funcs = out.funcs.filter((f: { name: string }) => want.has(f.name));
for (const f of funcs) {
  const st = out.stats.find((s: { name: string }) => s.name === want.get(f.name)) ?? null;
  const insts = f.code.filter((l: { op?: string }) => l.op !== undefined).length;
  process.stdout.write(`# ${want.get(f.name)} (${f.name}): ${insts} instructions${st ? `, ${st.slots} spill slots, frame ${st.frame}` : ''}\n`);
}
process.stdout.write(`# code ${out.assembled.bytes.length} bytes\n`);
if (!rest.includes('--stats')) process.stdout.write(printAs(funcs));
