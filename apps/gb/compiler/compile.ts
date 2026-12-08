// compile.ts — one region of a Game Boy ROM to allocated RV32 machine functions, every step a toolkit pass or lowering
// (lab GBRV-011):
//   build     the region as toolkit HIR (frontend/build.ts over frontend/module.ts: the region's structure, each
//             instruction's semantics from the SM83 specification through the specializer)
//   o2        the O2 pass list (hir/passes.ts)
//   post      our cleanups (hir/cleanup.ts: thread, fold, bits, sink), then cfg, gvn, dce
//   backend   selection into the machine IR, the allocator and the machine clean-ups (rv32/backend.ts)
// rv32/encode.ts turns the result into machine code.
//
//   compileRegion(rom, rec, k, { L, tag, clock }) -> { tm, mm, fns, group, ms }
//       rec: the region's records [[bank, pc, n], ...] (frontend/records.ts); k: its index; L: the gb_t layout for
//       RV32 (the offsets the code bakes in); tag: the functions' name part (gbrv_<tag>_r<k>).
//       tm: the HIR module after the post passes; mm: the MIR module; fns: its allocated functions in tm's order;
//       group: the decoded blocks (bank, pc, insns, maxcyc) in record order, which is the order of the region's entry
//       switch; ms: milliseconds per phase (build, o2, post, backend) by clock() (default Date.now)
import * as R from './frontend/regions.ts';
import { blocksOf } from './frontend/records.ts';
import { regionsModuleTk } from './frontend/build.ts';
import { PORTED, O2 } from './hir/passes.ts';
import { cleanup } from './hir/cleanup.ts';
import { allocateModuleTk } from './rv32/backend.ts';
import { layout } from './rv32/layout.ts';
import type { RegionRecord } from './frontend/records.ts';
import type { Layout, GbLayout } from './frontend/module.ts';

const POST = ['cfg', 'gvn', 'dce'];

export interface CompileOptions { L?: GbLayout; tag?: string; clock?: () => number }

export function compileRegion(rom: Uint8Array, rec: RegionRecord, k: number, { L, tag, clock = Date.now }: CompileOptions = {}) {
  if (!L || !tag) throw new Error('compileRegion: L and tag are required');
  const ms: Record<string, number> = {};
  let t = clock();
  const lap = (name: string) => {
    const n = clock();
    ms[name] = n - t;
    t = n;
  };
  const group = blocksOf(rom, rec);
  const byKey = new Map(group.map((b) => [R.blockKey(b), b]));
  const tm = regionsModuleTk(rom, [group], k, byKey, { ...L, split12: true } satisfies Layout, tag);
  lap('build');
  for (const name of O2) tm.apply(PORTED[name as keyof typeof PORTED]);
  lap('o2');
  tm.apply(cleanup);
  for (const name of POST) tm.apply(PORTED[name as keyof typeof PORTED]);
  lap('post');
  const { mm, fns } = allocateModuleTk(tm, { layout: layout({ globals: tm.meta.globals ?? [] }) });
  lap('backend');
  return { tm, mm, fns, group, ms };
}
