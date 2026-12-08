// 25-rv32-fn-stats.ts — a ctk-c program (a .mid file) compiled by a tree's RV32 backend: per named function its
// instructions, spill slots, spill stores and reloads, frame; for the whole program the code bytes and the totals.
// CTK-015 phase 4c (RV32 rematerialization); script 22 for the current layout (packages/backend, apps/c/src/run).
// The program is only compiled.
//
//   node --conditions=ctk-source --stack-size=4000 25-rv32-fn-stats.ts TREE FILE.mid [NAME[,NAME…]] [--asm] [--top N]
// --asm prints the named functions as GNU as text too; --top N lists the N functions with the most reloads.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const flag = (f: string) => {
  const i = args.indexOf(f);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const asm = args.includes('--asm');
if (asm) args.splice(args.indexOf('--asm'), 1);
const top = Number(flag('--top') ?? 0);
const [tree, file, names = ''] = args;
if (!tree || !file) throw new Error('usage: 25-rv32-fn-stats.ts TREE FILE.mid [NAME[,NAME…]] [--asm] [--top N]');
const T = resolve(tree);
const load = (p: string) => import(pathToFileURL(resolve(T, p)).href);
const { readProgram } = await load('apps/c/src/run/midfile.ts');
const { compileRv32Mid } = await load('packages/backend/src/rv32/index.ts');
const { printAs } = await load('packages/rv32/src/print.ts');
const prog = readProgram(resolve(file));
const fns = prog.ir.fns as { name: string; meta: { index: number } }[];
const symOf = new Map<string, string>(fns.map(f => [`f${f.meta.index}`, f.name]));
const t0 = performance.now();
const out = compileRv32Mid(prog.module, prog.ir, {});
const ms = Math.round(performance.now() - t0);
// spill stores, reloads and rematerialized values per machine function (by its index)
const counts = new Map<number, { spills: number; reloads: number; remats: number }>();
for (const f of out.mir.fns as any[]) {
  const c = { spills: 0, reloads: 0, remats: 0 };
  for (const v of f.values()) {
    if (v.op.name === 'spill') c.spills++;
    else if (v.op.name === 'reload') c.reloads++;
    if (v.attrs?.remat) c.remats++;
  }
  counts.set(f.meta.index, c);
}
const rows = out.funcs.map((f: any, j: number) => {
  const st = out.stats[j];
  const index = (out.mir.fns as any[]).find(g => g.name === st.name)?.meta.index;
  const c = counts.get(index) ?? { spills: 0, reloads: 0, remats: 0 };
  return { sym: f.name, name: symOf.get(f.name) ?? st.name, insts: f.code.filter((l: { op?: string }) => l.op !== undefined).length, slots: st.slots, frame: st.frame, ...c, func: f };
});
const line = (r: any) => `${r.name} (${r.sym}): ${r.insts} instructions, ${r.slots} spill slots, ${r.spills} spill stores, ${r.reloads} reloads, frame ${r.frame}\n`;
const want = new Set(names.split(',').filter(Boolean));
const picked = rows.filter((r: any) => want.has(r.name));
for (const r of picked) process.stdout.write('# ' + line(r));
const sum = (k: string) => rows.reduce((s: number, r: any) => s + r[k], 0);
process.stdout.write(`# program: code ${out.assembled.bytes.length} bytes, ${sum('insts')} instructions, ${sum('slots')} spill slots, ${sum('spills')} spill stores, ${sum('reloads')} reloads, ${rows.length} functions, compiled in ${ms} ms\n`);
if (top) for (const r of [...rows].sort((a: any, b: any) => b.reloads - a.reloads).slice(0, top)) process.stdout.write('#   ' + line(r));
if (asm) process.stdout.write(printAs(picked.map((r: any) => r.func)));
