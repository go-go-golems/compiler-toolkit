import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { fusedTypeof } from '../speculate.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;

export const CONSTANT_KINDS = new Set(['smi', 'num', 'str', 'oddball']);

/** the values of an ign function live at each point that matters to a bailout (block-parameter SSA): into each block,
 * not counting its parameters, and before each op. Constants and the function's parameters are not counted (the generic
 * region makes the first again and sees the second everywhere); a `typeof` fused into its comparison is its operand */
export interface IgnLiveness {
  liveIn(blk: Block): V[];
  /** live before the i-th op of a block (its block parameters not counted as ops) */
  before(blk: Block, i: number): V[];
}

export function ignLiveness(f: AnyFn): IgnLiveness {
  const usesOf = (v: V): V[] => {
    if (v.kind === 'ref_eq') {
      const t = fusedTypeof(v);
      if (t) return [t.of];
    }
    if (v.kind === 'typeof' && (v.uses as V[]).every(u => u.kind === 'ref_eq' && fusedTypeof(u))) return [];
    return v.args as V[];
  };
  const tracked = (x: V): boolean => !CONSTANT_KINDS.has(x.kind) && x.kind !== 'param';
  return tk.std.liveness(f, { uses: usesOf, tracked });
}
/** a block's ops: its values but its parameters */
export const opsOf = (blk: Block): V[] => (blk.values() as V[]).filter(v => v.kind !== 'arg');

/** The ordinary successors of a loop header, in reverse postorder, for OSR. */
export function reachedFrom(header: Block): Block[] {
  return tk.std.depthFirst(tk.view.graph({
    nodes: header.fn.blocks as Block[], entry: header, succ: (block: Block) => block.succs,
  })).rpo;
}
