// opt/continue.ts — the rest of a function as a function of its own.
//
// `continueAt` takes a block of a function and makes a new function that computes what the original computes from the
// start of that block on. A computation stopped there can then be continued by a call: on another machine, after a
// restart, or in other code (os/courier). The values the rest of the function still needs become the new function's
// parameters, followed by the block's own parameters.
//
//   f(n): … loop(i, s): … → park: … → after(x): … → loop(…)        continueAt(after, [n, i, s]) = g(n, i, s, x)
//
// The new function copies every block that can run from there. When that includes the definition of a kept value (the
// loop's i above), the value has two definitions in the copy, the parameter and the copied one, and its uses are
// repaired (ssa.ts, repairUses). Constants defined outside the copy are made again, so a caller need not keep them.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { COLD, typedParams } from '../ir.ts';
import type { MidIR, MidType } from '../ir.ts';
import type { WasmModule } from '../module.ts';
import { appendFunction } from '../program.ts';
import { repairUses } from '../ssa.ts';
import { copyTerminator, copyValue, isConst } from './util.ts';
import type { AnyBlock, AnyFn, V } from './util.ts';

/** whether `continueAt` makes a value again instead of taking it as a parameter: a numeric constant */
export const remade = (v: V): boolean => isConst(v);

const typeOf = (v: V): MidType => v.type as MidType;

/**
 * Add to the module a function `name` that continues `block`'s function from the start of `block`. Its parameters are
 * the values of `keep`, in that order, and then the block's parameters; its results are the function's. `keep` must
 * hold every value defined outside the copied blocks that they use, but for constants, and every value they define
 * that a use can reach before its definition: the values live into `block` (tk.std.liveness). The original function
 * does not change. Returns the new function's index.
 */
export function continueAt(module: WasmModule, ir: ModuleOf<MidIR>, block: AnyBlock, keep: readonly V[], name: string): number {
  const fn = block.fn as AnyFn;
  const region = tk.std.depthFirst(tk.view.graph<AnyBlock>({ nodes: fn.blocks, succ: b => b.succs as AnyBlock[], entry: block })).rpo;
  const type = { params: [...keep, ...(block.params as V[])].map(typeOf), results: fn.meta.results as MidType[] };
  // a parameter that stands for a kept value: the copied definitions of that value
  const again = new Map<V, V[]>();
  const index = appendFunction(module, ir, name, type, (b, ...args) => {
    const entry = b.current as AnyBlock;
    const to = b.fn as AnyFn;
    const blocks = new Map<AnyBlock, AnyBlock>();
    for (const old of region) {
      const copy = to.addBlock(old.name) as AnyBlock;
      if (COLD.has(old)) COLD.set(copy, true);
      blocks.set(old, copy);
    }
    // A kept value reads as its parameter everywhere at first. Copied definitions of it are added as further ones below.
    const values = new Map<V, V>(keep.map((v, i) => [v, args[i]]));
    const defined = (old: V, copy: V) => {
      const param = values.get(old);
      if (param) again.set(param, [copy]);
      else values.set(old, copy);
    };
    const at = (blk: AnyBlock) => to.builder(blk) as unknown as AnyBuilder;
    const map = (v: V): V => {
      let copy = values.get(v);
      if (!copy) {
        if (!remade(v)) throw new Error(`continueAt: ${fn.name} needs ${v.ref} (${v.kind}) after ${block.name}, and it is not kept`);
        values.set(v, (copy = copyValue(b, v, map)));
      }
      return copy;
    };
    for (const old of region) {
      const params = old.params as V[];
      const copies = typedParams(at(blocks.get(old)!), blocks.get(old)!, params.map(typeOf));
      params.forEach((p, i) => defined(p, copies[i]));
    }
    const terminators: [V, AnyBuilder][] = [];
    for (const old of region) {
      const to = at(blocks.get(old)!);
      for (const v of [...(old.values() as V[])]) {
        // A constant is made in the entry at its first use. Its own place may not dominate every use from here on.
        if (v.kind === 'arg' || remade(v)) continue;
        if (v.op.terminator) {
          terminators.push([v, to]);
          continue;
        }
        to.loc(v.loc?.where ?? null, v.loc?.text);
        to.origin(v);
        defined(v, copyValue(to, v, map));
      }
    }
    for (const [t, to] of terminators) {
      to.loc(t.loc?.where ?? null, t.loc?.text);
      to.origin(t);
      copyTerminator(to, t, old => blocks.get(old)!, map);
    }
    b.at(entry);
    b.jump(blocks.get(block)!.to(...args.slice(keep.length)));
  });
  repairUses(ir.fn(name) as unknown as AnyFn, again);
  return index;
}
