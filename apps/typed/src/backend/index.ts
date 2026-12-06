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
export const emit = (rv: Module<any>): EmittedFn[] => rv.fns.map(f => emitFunction(f));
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

/** a register allocation as text: the frame, the saved registers, and each local's and temporary's location */
export function allocationText(rv: Module<any>, emitted: readonly EmittedFn[]): string {
  const out: string[] = [];
  for (const e of emitted) {
    const f = rv.fn(e.name);
    const a = e.alloc;
    const where = (l: Loc) => ('reg' in l ? REGS[l.reg] : `slot ${l.slot}`);
    out.push(
      `${e.name}: frame ${e.frame} bytes${a.saved.length || a.calls ? `, saves ${[...(a.calls ? ['ra'] : []), ...a.saved.map(r => REGS[r])].join(' ')}` : ''}`,
    );
    for (const it of a.intervals) {
      const what =
        typeof it.key === 'number' ? `local ${localName(f, it.key)}` : `${it.key.ref} = ${it.key.kind}`;
      out.push(`  ${what.padEnd(24)} ${where(it.loc!).padEnd(8)} [${it.start}, ${it.end}]${it.crossesCall ? ' across a call' : ''}`);
    }
  }
  return out.join('\n');
}
