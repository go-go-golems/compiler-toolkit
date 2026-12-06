// 01-wasm-ir-stats.ts — CTK-015 spike: what a Wasm module looks like to apps/wasm's IR, and what translating it costs.
//
//   node --conditions=ctk-source 01-wasm-ir-stats.ts MODULE.wasm [TOP=12] [NAME…]
//
// For the module: decode, validate and translate times, and the heap after translation. For the TOP largest functions
// (by body bytes) and any NAMEs: body bytes in the binary, Wasm instructions, declared locals, Wasm `loop`s, br_table
// targets; and in the wasm IR after translation: blocks, block parameters (the phis that locals became), values, and
// natural loops (tk.std.loops), with the largest loop's block count. A function lowered to ctk-c's goto dispatch shows
// as one natural loop that holds nearly every block, where clang's has many small ones.
//
// Read-only: it only reads the module given.

import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { tk } from '@go-go-golems/compiler-toolkit';
import { decode, funcTypes, validate } from '@go-go-golems/ctk-wasm';
import type { Instr } from '@go-go-golems/ctk-wasm';
// a spike may reach inside apps/wasm: one function at a time, to time each (translate() does all of them)
import { translateFunc } from '../../../../../../apps/wasm/src/translate.ts';
import { Wasm } from '../../../../../../apps/wasm/src/ir.ts';
import { globalTypes, importCount, tableTypes } from '../../../../../../apps/wasm/src/module.ts';

const [file, topArg, ...names] = process.argv.slice(2);
if (!file) {
  process.stderr.write('usage: 01-wasm-ir-stats.ts MODULE.wasm [TOP] [NAME…]\n');
  process.exit(2);
}
const bytes = new Uint8Array(readFileSync(file));

/** the byte size of each function body, from the code section (id 10) */
function bodySizes(b: Uint8Array): number[] {
  let p = 8;
  const u32 = (): number => {
    let r = 0,
      s = 0,
      x: number;
    do {
      x = b[p++];
      r += (x & 0x7f) * 2 ** s;
      s += 7;
    } while (x & 0x80);
    return r;
  };
  while (p < b.length) {
    const id = b[p++];
    const size = u32();
    const end = p + size;
    if (id === 10) {
      const n = u32();
      const out: number[] = [];
      for (let i = 0; i < n; i++) {
        const sz = u32();
        out.push(sz);
        p += sz;
      }
      return out;
    }
    p = end;
  }
  return [];
}

const gc = (globalThis as { gc?: () => void }).gc;
const heap = () => {
  gc?.();
  return process.memoryUsage().heapUsed;
};
const h0 = heap();
let t = performance.now();
const m = decode(bytes);
const tDecode = performance.now() - t;
t = performance.now();
validate(m);
const tValidate = performance.now() - t;
// translate(m), one function at a time (names as translate.ts's functionNames gives them: unique names, else f<index>)
t = performance.now();
const mod = Wasm.module();
const nImp0 = importCount(m, 'func');
const count = new Map<string, number>();
for (const n of m.names.values()) count.set(n, (count.get(n) ?? 0) + 1);
const fnNames = funcTypes(m).map((_, i) => {
  const n = m.names.get(i);
  return n && count.get(n) === 1 && !/^f\d+$/.test(n) ? n : `f${i}`;
});
const meta = { fnNames, funcTypes: funcTypes(m), types: m.types, imports: nImp0, globals: globalTypes(m), tables: tableTypes(m) };
Object.assign(mod.meta, meta);
const fnTime = new Map<string, number>();
m.codes.forEach((code, i) => {
  const t0 = performance.now();
  translateFunc(mod, meta, nImp0 + i, code);
  fnTime.set(fnNames[nImp0 + i], performance.now() - t0);
});
const tTranslate = performance.now() - t;
const h1 = heap();

const sizes = bodySizes(bytes);
const nImp = m.imports.filter(i => i.desc.kind === 'func').length;
const totalValues = mod.fns.reduce((s: number, f: { size: number }) => s + f.size, 0);
console.log(`${file}`);
console.log(
  `  ${m.codes.length} functions, ${sizes.reduce((a, b) => a + b, 0)} body bytes; decode ${tDecode.toFixed(0)} ms, validate ${tValidate.toFixed(0)} ms, ` +
    `translate ${tTranslate.toFixed(0)} ms; ${totalValues} IR values; heap +${((h1 - h0) / 2 ** 20).toFixed(0)} MiB${gc ? '' : ' (run with --expose-gc for a stable heap figure)'}`,
);

interface Row {
  name: string;
  bytes: number;
  instrs: number;
  locals: number;
  wasmLoops: number;
  brTableTargets: number;
}
const rows: Row[] = m.codes.map((code, j) => {
  const r: Row = { name: m.names.get(nImp + j) ?? `f${nImp + j}`, bytes: sizes[j], instrs: 0, locals: code.locals.length, wasmLoops: 0, brTableTargets: 0 };
  const walk = (body: Instr[]) => {
    for (const ins of body) {
      r.instrs++;
      const i = ins as unknown as { op: string; body?: Instr[]; else?: Instr[]; labels?: number[]; imm?: unknown };
      if (i.op === 'loop') r.wasmLoops++;
      if (i.op === 'br_table') r.brTableTargets += Array.isArray(i.labels) ? i.labels.length : Array.isArray(i.imm) ? (i.imm as unknown[]).length : 0;
      if (i.body) walk(i.body);
      if (i.else) walk(i.else);
    }
  };
  walk(code.body);
  return r;
});
const top = Number(topArg ?? 12);
const chosen = [...rows].sort((a, b) => b.bytes - a.bytes).slice(0, top);
for (const n of names) {
  const r = rows.find(x => x.name === n);
  if (r && !chosen.includes(r)) chosen.push(r);
}
const slow = [...fnTime].sort((a, b) => b[1] - a[1]).slice(0, 5);
console.log(`  slowest to translate: ${slow.map(([n, ms]) => `${n} ${(ms / 1000).toFixed(1)} s`).join(', ')}`);
console.log('  function                          bytes  instrs locals wloops brtbl | blocks params  values loops maxLoopBlocks  ms');
for (const r of chosen) {
  // the IR function's name is the name section's when it is unique (translate.ts, functionNames)
  const f = mod.fns.find((x: { name: string }) => x.name === r.name);
  let ir = '  (no IR function of that name)';
  if (f) {
    const blocks = f.blocks.length;
    const params = f.blocks.reduce((s: number, bl: { params: unknown[] }) => s + bl.params.length, 0);
    const lp = tk.std.loops(f);
    const all = lp.innermostFirst();
    const maxBlocks = all.reduce((s: number, l: { body: unknown[] }) => Math.max(s, l.body.length), 0);
    ir = ` | ${String(blocks).padStart(6)} ${String(params).padStart(6)} ${String(f.size).padStart(7)} ${String(all.length).padStart(5)} ${String(maxBlocks).padStart(13)} ${String(Math.round(fnTime.get(r.name) ?? 0)).padStart(7)}`;
  }
  console.log(
    `  ${r.name.slice(0, 32).padEnd(32)} ${String(r.bytes).padStart(6)} ${String(r.instrs).padStart(7)} ${String(r.locals).padStart(6)} ${String(r.wasmLoops).padStart(6)} ${String(r.brTableTargets).padStart(5)}${ir}`,
  );
}
