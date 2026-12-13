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
  const succs = (blk: Block): Block[] => ((blk.terminator as V | undefined)?.edges ?? []).map((e: { block: Block }) => e.block);
  const rpo = tk.std.depthFirst(f).rpo as Block[];
  const live = new Map<Block, Set<V>>(rpo.map(x => [x, new Set<V>()]));
  const outOf = (blk: Block): Set<V> => {
    const s = new Set<V>();
    for (const t of succs(blk)) for (const x of live.get(t) ?? []) s.add(x);
    return s;
  };
  const scan = (blk: Block, from: number): Set<V> => {
    const s = outOf(blk);
    const ops = opsOf(blk);
    for (let j = ops.length - 1; j >= from; j--) {
      s.delete(ops[j]);
      for (const x of usesOf(ops[j])) if (tracked(x)) s.add(x);
    }
    return s;
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = rpo.length - 1; i >= 0; i--) {
      const s = scan(rpo[i], 0);
      for (const p of rpo[i].params as V[]) s.delete(p);
      if (s.size !== live.get(rpo[i])!.size) {
        live.set(rpo[i], s);
        changed = true;
      }
    }
  }
  return { liveIn: blk => [...live.get(blk)!], before: (blk, i) => [...scan(blk, i)] };
}
/** a block's ops: its values but its parameters */
export const opsOf = (blk: Block): V[] => (blk.values() as V[]).filter(v => v.kind !== 'arg');

/** The ordinary successors of a loop header, in reverse postorder, for OSR. */
export function reachedFrom(header: Block): Block[] {
  return tk.std.depthFirst(tk.view.graph({
    nodes: header.fn.blocks as Block[], entry: header, succ: (block: Block) => block.succs,
  })).rpo;
}
