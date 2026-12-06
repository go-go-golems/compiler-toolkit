// legalize.ts — IR-to-IR passes on the wasm IR that a backend may ask for before selection. Each keeps the IR
// executable (every op it adds has an eval), so the reference interpreter runs the legalized module and the spec suite
// checks the pass: `npm run spec -- --legalize bounds`.
//
//   bounds   an explicit `mem.check` before every load and store, for targets without a guard region (RV32 always,
//            x86-64's `ours-checked` build). The access itself is unchanged: on x86-64 the guard region stays. The
//            module is marked `meta.boundsChecked`: the interpreter then runs its accesses in strict mode (an access
//            out of bounds that no check covered is an error, not a trap), which is how the suite checks the passes
//            that remove checks.
//   checks   the bounds-check optimization (opt/checks.ts): merge, remove dominated checks, version loops; after
//            `bounds`.
//   unroll   unrolling of counted loops of one block (opt/unroll.ts); the x86-64 pipeline runs it before `bounds`.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { LOADS, STORES, accessBytes } from '../opcodes.ts';
import type { WasmIR } from '../ir.ts';
import { checkOpt, unrollLoops } from '../opt/index.ts';

const ACCESSES: ReadonlySet<string> = new Set<string>([...LOADS, ...STORES]);

/** a `mem.check` before every load and store, with the access's offset and width */
export const boundsChecks = tk
  .pass('bounds-checks')
  .about('an explicit mem.check before every load and store (no guard region)')
  .run(fn => {
    if (fn.module) fn.module.meta.boundsChecked = true;
    for (const v of fn.values() as AnyValue[]) {
      if (!ACCESSES.has(v.kind)) continue;
      const b = fn.builder(v) as unknown as AnyBuilder;
      b['mem.check'](v.args[0], { offset: v.attrs.offset, bytes: accessBytes(v.kind) });
    }
  });

/** the legalizations, by the name the command lines use */
export const LEGALIZATIONS: Record<string, (ir: ModuleOf<WasmIR>) => void> = {
  bounds: ir => void ir.apply(boundsChecks),
  checks: ir => void ir.apply(checkOpt),
  unroll: ir => void ir.apply(unrollLoops),
};
