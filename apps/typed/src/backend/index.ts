// backend/index.ts — `typed` to an RV32 image: selection (tk.lower to `rv32`, tk.std.dce, zero initialization),
// register allocation and emission per function, assembly into an image.

import type { Module } from '@go-go-golems/compiler-toolkit';
import type { TypedModule } from '../ir.ts';
import { selection } from './select.ts';
import { emitFunction, type EmittedFn } from './emit.ts';
import { assemble, type Rv32Image } from './image.ts';
import type { CallSignature } from './ilp32f.ts';
import type { Loc } from './regalloc.ts';
import { REGS } from './encode.ts';
import { localName } from '../ir.ts';

export interface Lowered {
  /** the selected machine IR (virtual registers) */
  rv: Module<any>;
  emitted: EmittedFn[];
  image: Rv32Image;
}

/** selection: the `rv32` module of a `typed` module */
export const select = (mod: TypedModule): Module<any> => selection().run(mod);
/** allocation and emission of every function */
export const emit = (rv: Module<any>, inspect = false): EmittedFn[] => rv.fns.map(f => emitFunction(f, inspect));
/** the image of emitted functions */
export function image(rv: Module<any>, emitted: EmittedFn[]): Rv32Image {
  const sigs: Record<string, CallSignature> = {};
  for (const f of rv.fns) sigs[f.name] = f.meta.sig;
  return assemble(String(rv.meta.program ?? 'program'), emitted, sigs);
}

export function lower(mod: TypedModule): Lowered {
  const rv = select(mod);
  const emitted = emit(rv);
  return { rv, emitted, image: image(rv, emitted) };
}

export { runImage, listing, type Rv32Image } from './image.ts';
export type { EmittedFn } from './emit.ts';

/** Structured allocation facts, shared by the CLI and browser. Positions are allocator ticks. */
export function allocationRows(rv: Module<any>, emitted: readonly EmittedFn[]) {
  return emitted.map(({ name, frame, alloc }) => {
    const f = rv.fn(name);
    const where = (l: Loc) => ('reg' in l ? REGS[l.reg] : `slot ${l.slot}`);
    return {
      fn: name, frame, slots: alloc.slots,
      saved: [...(alloc.calls ? ['ra'] : []), ...alloc.saved.map(r => REGS[r])],
      intervals: alloc.intervals.map(({ key, start, end, loc, crossesCall }) => ({
        name: typeof key === 'number' ? `local ${localName(f, key)}` : `${key.ref} = ${key.kind}`,
        temp: typeof key === 'number' ? undefined : key,
        start, end, location: where(loc!), crossesCall,
      })),
    };
  });
}

export function allocationText(rv: Module<any>, emitted: readonly EmittedFn[]): string {
  const out: string[] = [];
  for (const row of allocationRows(rv, emitted)) {
    out.push(`${row.fn}: frame ${row.frame} bytes${row.saved.length ? `, saves ${row.saved.join(' ')}` : ''}`);
    for (const it of row.intervals)
      out.push(`  ${it.name.padEnd(24)} ${it.location.padEnd(8)} [${it.start}, ${it.end}]${it.crossesCall ? ' across a call' : ''}`);
  }
  return out.join('\n');
}
