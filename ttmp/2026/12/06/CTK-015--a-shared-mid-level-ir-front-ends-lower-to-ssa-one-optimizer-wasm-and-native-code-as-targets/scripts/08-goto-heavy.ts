// 08-goto-heavy.ts — CTK-015 phase 2: the structurizer on goto-heavy code (ctk-c's luaV_execute, sqlite3VdbeExec).
//
//   node --conditions=ctk-source --stack-size=4000 08-goto-heavy.ts MODULE.wasm --names f,g [--ref REF.wasm]
//        [--out DIR] [--json FILE] [--no-native]
//
// Variants of the module (each written to --out DIR as <variant>.wasm):
//   ctkc    the module as ctk-c wrote it: a function with goto is in its basic-block scheme, one loop over a br_table
//           on a $state local (design §3.1)
//   rt      Wasm → mid → Wasm through the structurizer (apps/wasm/src/backend/wasm). The dispatch is part of the CFG
//           that translation gives, so it goes round with the rest
//   thread  rt after this script's experiment on mid, before the structurizer: the dispatch threaded. Every edge into a
//           dispatch block (a block that holds only its parameters and a switch on one of them) that passes a constant
//           state goes, through a new block that takes the dispatch block's parameters, to that state's block; the
//           SSA is repaired with mid's SsaBuilder updater; the structurizer's makeReducible then fixes the irreducible
//           regions this makes. Not a pass of the product: it shows what the structurizer makes of a function's own
//           CFG, as C → mid (phase 3) will give it, without the dispatch
//   ref     clang's module of the same program (--ref), for comparison
// Per function and variant: Wasm code bytes, locals, `loop`s and br_tables; mid after translation: blocks, natural
// loops, block parameters, ctk-c's state dispatch (a block of only parameters and a switch on one of them) and the
// largest switch (the opcode switch of an interpreter), each with its cases, parameters, the values live into it
// (parameters included) and predecessors, the most values live into a loop header; RV32 (compileRv32Image, every optimization on): code bytes, spilled values,
// spill slots after coalescing, frame bytes; x86-64 (compileWasm): spilled values and spill slots (--no-native skips).
// For thread: the irreducible regions found and how they were fixed.
//
// Read-only but for --out and --json. Module files are data (built by ctk-c or clang from untrusted sources).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { codeSize, compileWasm, decode, emitWasmModule, encode, validate } from '@go-go-golems/ctk-wasm';
import type { EmittedWasm } from '@go-go-golems/ctk-wasm';
import { compileRv32Image } from '@go-go-golems/ctk-wasm/rv32';
import { SsaBuilder, WASM2, importCount, typedParams } from '@go-go-golems/ctk-mid';
import type { MidType, WasmModule } from '@go-go-golems/ctk-mid';
// one module function of apps/wasm that its index does not export: translation
import { translate } from '../../../../../../apps/wasm/src/translate.ts';
import { splitCriticalEdges } from '../../../../../../apps/wasm/src/backend/common/edges.ts';

type V = AnyValue;
type B = Block<any>;
type Edge = { block: B; args: V[] };

const argv = process.argv.slice(2);
const opt = (k: string) => {
  const i = argv.indexOf(k);
  return i < 0 ? undefined : argv.splice(i, 2)[1];
};
const names = (opt('--names') ?? '').split(',').filter(Boolean);
const refFile = opt('--ref');
const outDir = opt('--out');
const jsonFile = opt('--json');
const native = !argv.includes('--no-native');
const file = argv.filter(a => !a.startsWith('--'))[0];
if (!file || !names.length) {
  process.stderr.write('usage: 08-goto-heavy.ts MODULE.wasm --names f,g [--ref REF.wasm] [--out DIR] [--json FILE] [--no-native]\n');
  process.exit(2);
}

// ------------------------------------------------------------------ the experiment: thread the dispatch

/** a dispatch block: only its parameters, and a switch on one of them */
function isDispatch(h: B): boolean {
  const t = h.terminator as V | null;
  if (!t || t.kind !== 'switch') return false;
  const s = (t.own as V[])[0];
  return s.kind === 'arg' && s.block === h && (h.values() as V[]).every(v => v.kind === 'arg' || v === t);
}

/** Thread every constant-state edge into a dispatch block; returns the edges threaded. */
function threadDispatch(fn: Fn<any>): number {
  splitCriticalEdges(fn);
  let threaded = 0;
  for (const h of [...fn.blocks]) {
    if (!isDispatch(h)) continue;
    const t = h.terminator as V;
    const ps = h.params as V[];
    const si = ps.indexOf((t.own as V[])[0]);
    const cases = t.attrs.cases as unknown[];
    const edges = t.edges as Edge[];
    const types = ps.map(p => p.type as MidType);
    const news: B[] = [];
    for (const p of [...fn.blocks]) {
      if (p === h) continue;
      const pt = p.terminator as V | null;
      if (!pt || pt.kind !== 'jump' || pt.targets![0] !== h) continue;
      const args = (pt.edges as Edge[])[0].args;
      const s = args[si];
      if (s.kind !== 'i32.const') continue;
      const k = cases.indexOf(s.attrs.value);
      const e = edges[k < 0 ? edges.length - 1 : k];
      if (e.block === h) continue;
      // a new block with h's parameters, going on where h's switch would
      const n = fn.addBlock(`${p.name}.thread`, { after: p });
      const b = fn.builder(n) as any;
      const qs = typedParams(b, n, types);
      const sub = (a: V) => (ps.includes(a) ? qs[ps.indexOf(a)] : a);
      b.jump(e.block.to(...e.args.map(sub)));
      pt.setEdge(0, n.to(...args));
      news.push(n);
      threaded++;
    }
    if (!news.length) continue;
    // h's parameters are defined at h, and (as the new blocks' parameters) at each new block
    const ssa = SsaBuilder.updater(fn);
    ps.forEach((p, i) => {
      if (!p.uses.length) return;
      const x = ssa.addVar(types[i]);
      ssa.writeVar(x, h as any, p);
      for (const n of news) ssa.writeVar(x, n as any, (n.params as V[])[i]);
      for (const u of [...new Set(p.uses as V[])]) {
        if (u.erased || u.block === h) continue;
        for (let j = 0; j < u.args.length; j++) if (u.args[j] === p) u.setArg(j, ssa.readVar(x, u.block as any));
      }
    });
  }
  return threaded;
}

// ------------------------------------------------------------------ measurements

/** the values live into each block (its parameters not counted: they are defined there) */
function liveIn(fn: Fn<any>): Map<B, Set<V>> {
  const ue = new Map<B, Set<V>>();
  const defs = new Map<B, Set<V>>();
  for (const b of fn.blocks) {
    const d = new Set<V>(b.values() as V[]);
    const u = new Set<V>();
    for (const v of b.values() as V[]) for (const a of v.args as V[]) if (!d.has(a)) u.add(a);
    ue.set(b, u);
    defs.set(b, d);
  }
  const live = new Map<B, Set<V>>(fn.blocks.map(b => [b, new Set(ue.get(b))]));
  const order = tk.std.depthFirst(fn).postorder;
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of order) {
      const s = live.get(b)!;
      const n = s.size;
      for (const c of b.succs) for (const v of live.get(c)!) if (!defs.get(b)!.has(v)) s.add(v);
      if (s.size !== n) changed = true;
    }
  }
  return live;
}

interface Sw {
  cases: number;
  params: number;
  live: number;
  preds: number;
}

interface Row {
  variant: string;
  fn: string;
  wasmBytes: number;
  locals: number;
  wasmLoops: number;
  brTables: number;
  blocks: number;
  loops: number;
  params: number;
  /** ctk-c's dispatch: a block of only parameters and a switch on one of them (the one with the most predecessors) */
  state: Sw | null;
  /** the largest switch (the C switch over the opcode, in an interpreter) */
  dispatch: Sw | null;
  maxHeaderLive: number;
  rv32?: { bytes: number; spilled: number; slots: number; frame: number };
  x64?: { spilled: number; slots: number };
  structurizer?: EmittedWasm['stats'];
}

function measure(variant: string, bytes: Uint8Array, emitted: Map<string, EmittedWasm> | null): Row[] {
  const m = decode(bytes, { features: WASM2 });
  validate(m, WASM2);
  const ir = translate(m, WASM2);
  const nIF = importCount(m, 'func');
  const names_ = ir.meta.fnNames as string[];
  const rows: Row[] = [];
  let rv: ReturnType<typeof compileRv32Image> | null = null;
  let x6: ReturnType<typeof compileWasm> | null = null;
  if (native) {
    rv = compileRv32Image(bytes, { features: WASM2 });
    x6 = compileWasm(bytes, { features: WASM2, target: 'x64' });
  }
  const sizeOf = (sym: string): number => {
    if (!rv) return 0;
    const at = rv.assembled.symbols.get(sym);
    if (at === undefined) return -1;
    let next = rv.assembled.base + rv.assembled.size;
    for (const a of rv.assembled.symbols.values()) if (a > at && a < next) next = a;
    return next - at;
  };
  for (const name of names) {
    const index = names_.indexOf(name);
    if (index < 0) {
      process.stderr.write(`${variant}: no function ${name}\n`);
      continue;
    }
    const code = m.codes[index - nIF];
    const fn = ir.fn(name);
    const live = liveIn(fn);
    let dispatch: Sw | null = null;
    let state: Sw | null = null;
    for (const b of fn.blocks) {
      const t = b.terminator as V | null;
      if (t?.kind !== 'switch') continue;
      const sw: Sw = { cases: new Set(t.targets!).size, params: (b.params as V[]).length, live: live.get(b)!.size + (b.params as V[]).length, preds: b.preds.length };
      if (!dispatch || sw.cases > dispatch.cases) dispatch = sw;
      if (isDispatch(b) && (!state || sw.preds > state.preds)) state = sw;
    }
    const loops = tk.std.loops(fn);
    const headerLive = loops.all.map(l => live.get(l.header)!.size + (l.header.params as V[]).length);
    const row: Row = {
      variant,
      fn: name,
      wasmBytes: codeSize(code),
      locals: code.locals.length,
      wasmLoops: code.body.filter(i => i.op === 'loop').length,
      brTables: code.body.filter(i => i.op === 'br_table').length,
      blocks: fn.blocks.length,
      loops: loops.all.length,
      params: fn.blocks.reduce((n, b) => n + (b.params as V[]).length, 0),
      state,
      dispatch,
      maxHeaderLive: Math.max(0, ...headerLive),
    };
    if (rv) {
      const st = rv.stats.find(s => s.name === name);
      if (st) row.rv32 = { bytes: sizeOf(`f${index}`), spilled: st.alloc.spilled, slots: st.slots, frame: st.frame };
    }
    if (x6) {
      const st = x6.stats.find(s => s.name === name) as any;
      if (st) row.x64 = { spilled: st.alloc?.spilled ?? -1, slots: st.slots ?? st.alloc?.slots ?? -1 };
    }
    const e = emitted?.get(name);
    if (e) row.structurizer = e.stats;
    rows.push(row);
  }
  return rows;
}

// ------------------------------------------------------------------ run

const original = new Uint8Array(readFileSync(file));
const variants: [string, Uint8Array, Map<string, EmittedWasm> | null][] = [['ctkc', original, null]];
const through = (thread: boolean): [Uint8Array, Map<string, EmittedWasm>, number] => {
  const m: WasmModule = decode(original, { features: WASM2 });
  validate(m, WASM2);
  const ir = translate(m, WASM2);
  let threaded = 0;
  if (thread) for (const fn of ir.fns) threaded += threadDispatch(fn);
  const t0 = performance.now();
  const { module, funcs } = emitWasmModule(m, ir);
  process.stderr.write(`${thread ? 'thread' : 'rt'}: emitted in ${Math.round(performance.now() - t0)} ms${thread ? `, ${threaded} edges threaded` : ''}\n`);
  return [encode(module), new Map(funcs.map(f => [f.name, f])), threaded];
};
const [rtBytes, rtFuncs] = through(false);
variants.push(['rt', rtBytes, rtFuncs]);
const [thBytes, thFuncs] = through(true);
variants.push(['thread', thBytes, thFuncs]);
if (refFile) variants.push(['ref', new Uint8Array(readFileSync(refFile)), null]);
if (outDir) {
  mkdirSync(outDir, { recursive: true });
  for (const [v, b] of variants) writeFileSync(join(outDir, `${v}.wasm`), b);
}
const rows = variants.flatMap(([v, b, e]) => measure(v, b, e));
if (jsonFile) writeFileSync(jsonFile, JSON.stringify(rows, null, 1));

const cell = (x: unknown) => (x === undefined || x === null ? '' : String(x));
const sw = (x: Sw | null) => (x ? `${x.cases} / ${x.params} / ${x.live} / ${x.preds}` : '');
console.log('| function | variant | wasm bytes | locals | wasm loops | br_tables | mid blocks | mid loops | block params | state dispatch: cases / params / live / preds | largest switch: cases / params / live / preds | max live at a loop header | RV32 bytes | RV32 spilled / slots / frame | x64 spilled / slots | regions: split / dispatched |');
console.log('|---|---|--:|--:|--:|--:|--:|--:|--:|---|---|--:|--:|---|---|---|');
for (const r of rows)
  console.log(
    `| ${r.fn} | ${r.variant} | ${r.wasmBytes} | ${r.locals} | ${r.wasmLoops} | ${r.brTables} | ${r.blocks} | ${r.loops} | ${r.params} | ${sw(r.state)} | ${sw(r.dispatch)} | ${r.maxHeaderLive} | ${cell(r.rv32?.bytes)} | ${r.rv32 ? `${r.rv32.spilled} / ${r.rv32.slots} / ${r.rv32.frame}` : ''} | ${r.x64 ? `${r.x64.spilled} / ${r.x64.slots}` : ''} | ${r.structurizer ? `${r.structurizer.reducible.splits} / ${r.structurizer.reducible.dispatches}` : ''} |`,
  );
