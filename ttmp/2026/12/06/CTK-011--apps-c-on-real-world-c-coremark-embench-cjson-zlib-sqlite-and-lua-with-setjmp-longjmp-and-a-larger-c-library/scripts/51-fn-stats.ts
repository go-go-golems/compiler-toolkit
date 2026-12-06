// 51-fn-stats.ts — the largest functions of a wasm module: instructions, declared locals, structured blocks, br_table
// targets, calls. For comparing ctk-c's module of a real-world project with clang's, function by function (CTK-011 P5:
// which function makes the backends' register allocator blow up).
//
//   node --conditions=ctk-source 51-fn-stats.ts MODULE.wasm [TOP=15] [NAME…]
//
// With NAMEs, those functions are listed whatever their size.

import { readFileSync } from 'node:fs';
import { decode } from '@go-go-golems/ctk-wasm';
import type { Instr } from '@go-go-golems/ctk-wasm';

const [file, topArg, ...names] = process.argv.slice(2);
if (!file) {
  process.stderr.write('usage: 51-fn-stats.ts MODULE.wasm [TOP] [NAME…]\n');
  process.exit(2);
}
const m = decode(new Uint8Array(readFileSync(file)));
const nImp = m.imports.filter(i => i.desc.kind === 'func').length;

interface Row {
  name: string;
  instrs: number;
  locals: number;
  blocks: number;
  loops: number;
  brTableTargets: number;
  calls: number;
}
const rows: Row[] = m.codes.map((code, j) => {
  const r: Row = { name: m.names.get(nImp + j) ?? `f${nImp + j}`, instrs: 0, locals: code.locals.length, blocks: 0, loops: 0, brTableTargets: 0, calls: 0 };
  const walk = (body: Instr[]) => {
    for (const ins of body) {
      r.instrs++;
      const i = ins as unknown as { op: string; body?: Instr[]; else?: Instr[]; labels?: number[]; imm?: unknown };
      if (i.op === 'block' || i.op === 'if') r.blocks++;
      if (i.op === 'loop') r.loops++;
      if (i.op === 'br_table') r.brTableTargets += Array.isArray(i.labels) ? i.labels.length : Array.isArray(i.imm) ? (i.imm as unknown[]).length : 0;
      if (i.op === 'call' || i.op === 'call_indirect') r.calls++;
      if (i.body) walk(i.body);
      if (i.else) walk(i.else);
    }
  };
  walk(code.body);
  return r;
});
const top = Number(topArg ?? 15);
const pick = names.length ? rows.filter(r => names.includes(r.name)) : [...rows].sort((a, b) => b.instrs - a.instrs).slice(0, top);
console.log(`${file}: ${m.codes.length} functions, ${rows.reduce((s, r) => s + r.instrs, 0)} instructions`);
console.log('instrs  locals  blocks  loops  br_table-targets  calls  name');
for (const r of pick) console.log(`${String(r.instrs).padStart(6)}  ${String(r.locals).padStart(6)}  ${String(r.blocks).padStart(6)}  ${String(r.loops).padStart(5)}  ${String(r.brTableTargets).padStart(16)}  ${String(r.calls).padStart(5)}  ${r.name}`);
