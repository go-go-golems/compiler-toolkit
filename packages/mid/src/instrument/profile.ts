// instrument/profile.ts — runtime profiling by instrumentation (CTK-028): counters the program keeps in its own linear
// memory, which the host reads after (or during) the run. A front end applies it last, to the optimized program, so it
// measures the code the targets compile; it runs before every backend, so it works alike on Wasm (a browser, V8),
// x86-64 and AArch64, RV32 (the emulator, the P4) and mid's interpreter.
//
//   calls    one 64-bit counter per function, incremented on entry
//   blocks   also one per basic block, incremented when the block starts (the hot loops; each block's source lines
//            come with the layout, so the counts map back to C lines)
//   time     also inclusive and self time per function: entry and each return read a clock the host provides (an
//            import `ctk_profile.clock() -> f64`, nanoseconds, added to the module by the pass; an f64, not an i64,
//            so that a browser's clock needs no BigInt: kept as whole ns in i64 counters, exact below 2^53 ns); self time is the
//            inclusive time less the inclusive time of the calls it made (a running "children" total in memory, saved
//            and restored around each call). A recursive function's inclusive time counts its nested calls again (as
//            gprof's does); a call left by longjmp or exit is not timed.
//
// The counters: a region added at the end of memory 0's initial size (its minimum grows by the pages needed), zero at
// the start. Memory a program gets later (memory.grow) lies above it, and a C library's first heap ends at the old end
// (wasi-libc's dlmalloc takes __heap_base..__heap_end, ctk-c's __heap_end is the old end), so nothing else writes there.
// The region: 16 bytes of header (the children total), then per function its calls (and, timed, inclusive and self
// ns), then the blocks' counters. Every counter is an i64.load, i64.add and i64.store at a constant address.
//
// Cost (measured in CTK-028's diary): a load, add and store per function entry, and per block with `blocks`; two
// calls of the clock and a few loads and stores per call with `time`. It perturbs what it measures: the counters are
// memory traffic, the clock calls are calls (a leaf function is no longer one: registers are saved around them).

import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import type { MidIR, ModuleMeta } from '../ir.ts';
import type { FuncType, Instr, WasmModule } from '../module.ts';
import type { AnyBlock, AnyFn, V } from '../opt/util.ts';
import type { ProfileLayout, ProfileMode } from './read.ts';

export type { Profile, ProfileBlock, ProfileLayout, ProfileMode } from './read.ts';
export { profileText, readProfile } from './read.ts';


export interface ProfileOptions {
  /** calls (the default), blocks (calls and block counts), time (calls, block counts and times) */
  mode?: ProfileMode;
}



/** the import the timed mode reads: nanoseconds from any fixed point, as an f64 */
export const PROFILE_CLOCK = { module: 'ctk_profile', name: 'clock' } as const;

const HEADER = 16;
const PAGE = 65536;

/**
 * Add a function import at the end of the imported functions; every defined function's index moves up by one (the
 * module description, the IR's meta, each function's meta.index, every call and func.addr), as removeDeadFunctions
 * renumbers. Returns the import's function index.
 */
export function addFunctionImport(module: WasmModule, ir: ModuleOf<MidIR>, imp: { module: string; name: string; type: FuncType }, irName: string): number {
  const meta = ir.meta as ModuleMeta;
  const n = meta.imports;
  let type = module.types.findIndex(t => t.params.join() === imp.type.params.join() && t.results.join() === imp.type.results.join());
  if (type < 0) {
    type = module.types.length;
    module.types.push(imp.type);
    if (meta.types !== module.types) meta.types.push(imp.type);
  }
  // after the last imported function (other kinds of import do not count in the function index space)
  let at = module.imports.length;
  for (let k = module.imports.length - 1; k >= 0; k--)
    if (module.imports[k]!.desc.kind === 'func') {
      at = k + 1;
      break;
    }
  if (!module.imports.some(i => i.desc.kind === 'func')) at = 0;
  module.imports.splice(at, 0, { module: imp.module, name: imp.name, desc: { kind: 'func', type } });
  const to = (i: number) => (i >= n ? i + 1 : i);
  for (const f of ir.fns as AnyFn[]) {
    f.meta.index = to(f.meta.index);
    for (const v of f.values() as Iterable<V>) if (v.kind === 'call' || v.kind === 'func.addr') v.setAttr('func', to(v.attrs.func));
  }
  meta.fnNames.splice(n, 0, irName);
  meta.funcTypes.splice(n, 0, imp.type);
  meta.imports = n + 1;
  for (const e of module.exports) if (e.kind === 'func') e.index = to(e.index);
  const exprs: Instr[][] = [...module.elems.flatMap(e => e.init), ...module.globals.map(g => g.init)];
  for (const x of exprs) for (const i of x) if (i.op === 'ref.func') i.x = to(i.x!);
  if (module.start !== null) module.start = to(module.start);
  module.names = new Map([...module.names].map(([i, s]) => [to(i), s] as const));
  module.names.set(n, irName);
  return n;
}

/** the block a function starts in, with no predecessors (a loop back to the entry would count its iterations) */
function entryOf(fn: AnyFn): AnyBlock {
  const E = fn.entry as AnyBlock;
  if (!E.preds.length) return E;
  const N = fn.addBlock('profile.entry', { before: E }) as AnyBlock;
  (fn.builder(N) as unknown as AnyBuilder).jump(E.to());
  return N;
}

/** the first value of a block after its parameters (`arg`s; its terminator, when that is all), to insert before */
const firstOf = (b: AnyBlock): V => (b.values() as V[]).find(v => v.kind !== 'arg') ?? (b.terminator as V);

/**
 * Instrument every function of `ir` with counters (see the header) and return the layout. Changes `module` (memory
 * 0's minimum; with `time`, the clock's import) and `ir` in place. The program must define memory 0 itself.
 */
export function profileMid(ir: ModuleOf<MidIR>, module: WasmModule, opts: ProfileOptions = {}): ProfileLayout {
  const mode = opts.mode ?? 'calls';
  const blocks = mode !== 'calls';
  const timed = mode === 'time';
  if (module.imports.some(i => i.desc.kind === 'memory') || !module.mems.length) throw new Error('profileMid: the program must define its memory 0');
  const mem = module.mems[0]!;
  const base = mem.limits.min * PAGE;
  let clock: ProfileLayout['clock'];
  if (timed) {
    const index = addFunctionImport(module, ir, { ...PROFILE_CLOCK, type: { params: [], results: ['f64'] } }, '__ctk_profile_clock');
    clock = { ...PROFILE_CLOCK, index };
  }
  const fns = ir.fns as AnyFn[];
  let at = HEADER;
  const layout: ProfileLayout = { format: 'ctk-profile-layout/1', mode, base, bytes: 0, functions: [], blocks: [], ...(clock ? { clock } : {}) };
  // the layout first (every counter's address), then the code
  const plan = fns.map((fn, k) => {
    const f: ProfileLayout['functions'][number] = { name: fn.name, calls: at, blocks: [] };
    at += 8;
    if (timed) {
      f.incl = at;
      f.self = at + 8;
      at += 16;
    }
    const first = (fn.values() as V[]).find(v => v.loc);
    if (first) f.loc = first.loc!.where;
    layout.functions.push(f);
    const bs: [AnyBlock, number][] = [];
    if (blocks)
      for (const b of fn.blocks as AnyBlock[]) {
        const lines = new Map<string, number>();
        let values = 0;
        for (const v of b.values() as V[]) {
          if (v.kind === 'arg') continue;
          values++;
          const m = v.loc && /^(.*):(\d+):\d+$/.exec(v.loc.where);
          if (m) lines.set(`${m[1]}:${m[2]}`, (lines.get(`${m[1]}:${m[2]}`) ?? 0) + 1);
        }
        f.blocks.push(layout.blocks.length);
        layout.blocks.push({ fn: k, name: b.name, at, values, lines: [...lines] });
        bs.push([b, at]);
        at += 8;
      }
    return { fn, f, bs };
  });
  layout.bytes = at;
  const end = base + at;
  const pages = Math.ceil(end / PAGE);
  mem.limits.min = pages;
  if (mem.limits.max !== undefined && mem.limits.max < pages) mem.limits.max = pages;
  // a counter: load, add 1 (or x), store, at base + off
  const bump = (b: AnyBuilder, off: number, by?: V) => {
    const a = b['i32.const'](base);
    const x = b['i64.load'](a, { offset: off, align: 3 });
    b['i64.store'](a, b['i64.add'](x, by ?? b['i64.const'](1n)), { offset: off, align: 3 });
  };
  for (const { fn, f, bs } of plan) {
    // block counters (before the entry block may get a new block in front: the new one is not counted)
    for (const [blk, off] of bs) bump(fn.builder(firstOf(blk)) as unknown as AnyBuilder, off);
    const E = entryOf(fn);
    const eb = fn.builder(firstOf(E)) as unknown as AnyBuilder;
    eb.loc(null);
    bump(eb, f.calls);
    if (!timed) continue;
    // entry: save the caller's children total, start ours at 0, read the clock
    const a = eb['i32.const'](base);
    const saved = eb['i64.load'](a, { offset: 0, align: 3 });
    eb['i64.store'](a, eb['i64.const'](0n), { offset: 0, align: 3 });
    const now = (b: AnyBuilder) => b['i64.trunc_sat_f64_s'](b.call({ func: clock!.index, ty: 'f64' }));
    const t0 = now(eb);
    for (const blk of fn.blocks as AnyBlock[]) {
      const t = blk.terminator as V;
      if (t.kind !== 'ret') continue;
      const rb = fn.builder(t) as unknown as AnyBuilder;
      rb.loc(null);
      const dt = rb['i64.sub'](now(rb), t0);
      bump(rb, f.incl!, dt);
      const ra = rb['i32.const'](base);
      const children = rb['i64.load'](ra, { offset: 0, align: 3 });
      bump(rb, f.self!, rb['i64.sub'](dt, children));
      // the caller's children total, with this call's time added
      rb['i64.store'](ra, rb['i64.add'](saved, dt), { offset: 0, align: 3 });
    }
  }
  return layout;
}

