// backend.js — the backend driver (the lab's hir/rv32/index.js allocateModule) on the toolkit: a toolkit HIR module in,
// a toolkit machine IR module out, every step a toolkit lowering or pass:
//
//   select (select.js) -> mdead -> regalloc -> mreuse -> mthread -> mlayout -> mthread  (mclean.js, regalloc.js)
//
// one function at a time, callees first, so that a call's clobbered registers are those its callee writes.
// From: lab hir/tk/backend.js (GBRV-011).
//
//   allocateModuleTk(tm, { layout, ra }) -> { mm, fns }
//       mm: the MIR module (its functions in the order they were allocated); fns: the same functions in tm's order
//       (as allocateModule's result)
//   calleesFirstTk(tm), writesTk(fn, clobbers)    as the lab's hir/rv32/index.js calleesFirst and writes
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Fn, Module } from '@go-go-golems/compiler-toolkit';
import { CALLEE, CLOBBERED } from './isa.ts';
import type { Reg } from './isa.ts';
import type { DataLayout } from './layout.ts';
import { MIR } from './mir.ts';
import { selectFn } from './select.ts';
import { allocateFn } from './regalloc.ts';
import * as MC from './mclean.ts';
import { returnBounds } from '../hir/passes.ts';

// (HIR and MIR functions and modules as the toolkit's passes see them: of any IR; see hir/passes.ts)
type AnyFn = Fn<any>;
type AnyModule = Module<any>;
/** the registers each function may write (a callee's, for its callers' allocation) */
type Clobbers = Map<string, Set<Reg>>;
/** the allocator's options (regalloc.js allocateFn) */
type RaOptions = Record<string, unknown> & { clobbers?: Clobbers };

const regalloc = (opts: RaOptions) => tk.pass('regalloc').about('linear-scan register allocation (the book\'s)').run((fn: AnyFn) => void allocateFn(fn, opts as Parameters<typeof allocateFn>[1])); // (TEMP: regalloc.js is JavaScript; TypeScript infers its options from their defaults)

// each function after the functions it calls directly, where the calls allow (cycles: in module order)
function calleesFirstTk(tm: AnyModule): AnyFn[] {
  const byName = new Map(tm.fns.map((f) => [f.name, f]));
  const seen = new Set<string>();
  const out: AnyFn[] = [];
  const visit = (f: AnyFn) => {
    if (seen.has(f.name)) return;
    seen.add(f.name);
    for (const b of f.blocks) for (const v of b.values()) if (v.kind === 'call' && byName.has(v.attrs.f)) visit(byName.get(v.attrs.f)!);
    out.push(f);
  };
  for (const f of tm.fns) visit(f);
  return out;
}

// the registers an allocated function may change, for its callers
function writesTk(fn: AnyFn, clobbers: Clobbers): Set<Reg> {
  const out = new Set<Reg>();
  for (const b of fn.blocks)
    for (const v of b.values()) {
      const m = MC.inst(v);
      if (m.op === 'callr' || (m.op === 'jalr' && m.rd !== 0)) CLOBBERED.forEach((r) => out.add(r));
      else if (m.op === 'call') (clobbers.get(m.sym!.fn!) || CLOBBERED).forEach((r) => out.add(r));
      else for (const r of MC.useDef(v).defs) out.add(r);
    }
  for (const r of [0, 1, 2, ...CALLEE]) out.delete(r);
  return out;
}

function allocateModuleTk(tm: AnyModule, { layout, ra = {} }: { layout?: DataLayout; ra?: RaOptions } = {}) {
  const returns = returnBounds(tm);
  const clobbers: Clobbers = new Map();
  const done = new Map<string, AnyFn>();
  const mm = MIR.module();
  for (const f of calleesFirstTk(tm)) {
    let fn!: AnyFn; // (set by the pass, which runs at once)
    tk.pass('select')
      .about('instruction selection: a HIR function to machine instructions over virtual registers')
      .module((into: AnyModule) => {
        fn = selectFn(f, into, { layout, fuse: true, returns } as Parameters<typeof selectFn>[2]); // (TEMP: as above, select.js)
      })
      .applyTo(mm);
    MC.dead.applyTo(fn);
    regalloc({ ...ra, clobbers }).applyTo(fn);
    MC.reuse.applyTo(fn);
    MC.thread.applyTo(fn);
    MC.layout.applyTo(fn);
    MC.thread.applyTo(fn);
    clobbers.set(f.name, f.meta.host ? new Set(CLOBBERED) : writesTk(fn, clobbers));
    done.set(f.name, fn);
  }
  return { mm, fns: tm.fns.map((f) => done.get(f.name)!) };
}

export { allocateModuleTk, calleesFirstTk, writesTk, regalloc };
