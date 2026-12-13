// verify-ign.ts — keep the source assembler independent of the IR and its runtime.
// One assumption is about values rather than offsets, so it is checked on ign, after translation: V8 emits JumpIfTrue
// and JumpIfFalse, which branch on the accumulator as it is, only where the accumulator holds a boolean, and
// JumpIfToBooleanTrue and JumpIfToBooleanFalse everywhere else (ToBooleanMode::kAlreadyBoolean in V8's generator). The
// translator gives such a branch the accumulator as its condition (`br`), so `booleanBranchProblems` checks that it
// comes from an op that yields a boolean, or from a block parameter that only booleans flow into.

import type { AnyValue, Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { COMPARE } from './ir.ts';

type V = AnyValue;
type Block = TkBlock<any>;

/** the ign ops whose result is always a boolean */
const BOOLEAN_OPS = new Set([...Object.keys(COMPARE), 'is', 'not', 'to_boolean', 'ref_eq', 'has', 'instance_of', 'delete', 'for_in_continue']);
/** the bytecodes that branch on the accumulator as it is, which must be a boolean */
const BRANCH_ON_BOOLEAN = /^JumpIf(True|False)(Constant)?(\.Wide|\.ExtraWide)?$/;

/**
 * The branches of an ign function that came from JumpIfTrue or JumpIfFalse and whose condition is not known to be a
 * boolean, each as `where text: why`; [] when there are none. A block parameter is a boolean when every value that flows
 * into it is one (found optimistically: assume it of every parameter, then drop those that something else flows into).
 */
export function booleanBranchProblems(fn: Fn<any>): string[] {
  const blocks = [...(fn.blocks as Block[])];
  const incoming = new Map<V, V[]>();
  for (const blk of blocks)
    for (const pred of blk.preds as Block[])
      for (const e of (pred.terminator as V).edges as { block: Block; args: V[] }[])
        if (e.block === blk) (blk.params as V[]).forEach((p, j) => incoming.set(p, [...(incoming.get(p) ?? []), e.args[j]]));
  const boolParams = new Set<V>(blocks.flatMap(b => b.params as V[]));
  const isBool = (v: V): boolean =>
    BOOLEAN_OPS.has(v.kind) || (v.kind === 'oddball' && (v.attrs.which === 'true' || v.attrs.which === 'false')) || boolParams.has(v);
  for (let changed = true; changed; ) {
    changed = false;
    for (const p of [...boolParams])
      if (!(incoming.get(p) ?? []).every(isBool) || !incoming.has(p)) {
        boolParams.delete(p);
        changed = true;
      }
  }
  const problems: string[] = [];
  for (const blk of blocks) {
    const br = blk.terminator as V | undefined;
    if (!br || br.kind !== 'br' || !br.loc) continue;
    const name = br.loc.text.split(' ')[0];
    if (!BRANCH_ON_BOOLEAN.test(name)) continue;
    const cond = br.own[0] as V;
    if (!isBool(cond)) problems.push(`${br.loc.where} ${br.loc.text}: it branches on the accumulator as a boolean, which is ${cond.kind === 'arg' ? 'a block parameter that not only booleans flow into' : `the result of ${cond.kind}`}`);
  }
  return problems;
}
