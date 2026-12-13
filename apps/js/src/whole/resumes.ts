import type { AnyBuilder, AnyValue, Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { COLD } from '@go-go-golems/ctk-mid';
import { repOf } from '../numbers.ts';
import type { NumberTypes } from '../numbers.ts';
import { ARG_REP } from '../tjs.ts';
import type { Rep } from '../tjs.ts';
import type { IgnLiveness } from './liveness.ts';
import { opsOf } from './liveness.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

interface ResumeContext {
  b: B;
  f: AnyFn;
  at: { blk: Block; i: number };
  live: IgnLiveness | null;
  T0: NumberTypes;
  osrOf?: ReadonlyMap<Block, string>;
  resultRep: Rep;
  callArgs(): V[];
  value(v: V): V;
  repIn(v: V): Rep;
  conv(v: V, rep: Rep): V;
  enter(values: Map<V, V>): void;
  translate(block: Block, from: number, until: number): void;
}

export function buildResumes(ctx: ResumeContext) {
  const { b, f, at, live, T0, osrOf, resultRep, value, repIn, conv, enter, translate } = ctx;
  // ---- the generic region (CTK-JS-012 design-doc/01 §5.9): made only for the parts of ign blocks a resume block
  // reaches. A block of it is an ign block from one op on: from its start, with the block's parameters and the values
  // live into it; from a resume point, with the values live there; all at T0's representations. It runs to the next
  // resume point of its ign block, where it jumps to that point's block, so that every op is in the region at most
  // once however many guards resume in its block
  const pending: (() => void)[] = [];
  const genericAt = new Map<Block, Map<number, Block>>();
  /** the resume points of each ign block: the op positions a bailout goes on from (all known before the generic
   * region is built: only the speculative region has guards) */
  const cuts = new Map<Block, Set<number>>();
  const genericVals = (blk: Block, from: number): V[] => (from === 0 ? [...(blk.params as V[]), ...live!.liveIn(blk)] : live!.before(blk, from));
  const genericBlock = (blk: Block, from = 0): Block => {
    const at = genericAt.get(blk) ?? new Map<number, Block>();
    genericAt.set(blk, at);
    const known = at.get(from);
    if (known) return known;
    const t = b.block(`generic_${blk.name}${from ? `_${from}` : ''}`) as Block;
    COLD.set(t, true);
    at.set(from, t);
    const vals = genericVals(blk, from);
    const ps = b.params(t, vals.length) as V[];
    vals.forEach((x, i) => ARG_REP.set(ps[i], repOf(T0.of(x))));
    pending.push(() => {
      b.at(t);
      enter(new Map(vals.map((x, i) => [x, ps[i]])));
      const next = Math.min(...[...(cuts.get(blk) ?? [])].filter(c => c > from), Infinity);
      translate(blk, from, next);
      if (next !== Infinity) b.jump(genericBlock(blk, next).to(...genericVals(blk, next).map(x => conv(x, repOf(T0.of(x))))));
    });
    return t;
  };
  /** the generic region's block for an edge to a loop header that has an OSR version (CTK-JS-022 §4.1): it takes what
   * the header's generic block would, calls the version with them (and the function's parameters) and returns its
   * result; null for any other block. The invocation never comes back to this function's loop */
  const osrBlocks = new Map<Block, Block>();
  const osrCall = (blk: Block): Block | null => {
    const target = osrOf?.get(blk);
    if (!target) return null;
    const known = osrBlocks.get(blk);
    if (known) return known;
    const t = b.block(`osr_${blk.name}`) as Block;
    COLD.set(t, true);
    osrBlocks.set(blk, t);
    const vals = genericVals(blk, 0);
    const ps = b.params(t, vals.length) as V[];
    vals.forEach((x, i) => ARG_REP.set(ps[i], repOf(T0.of(x))));
    pending.push(() => {
      b.at(t);
      const r = b.call_direct(...ctx.callArgs(), ...ps, { target, rep: resultRep, hot: 0 });
      b.ret(r);
    });
    return t;
  };

  // ---- bailouts: a resume block takes the values live at the guard (and, after an op, the op's own value before its
  // guard), at the speculative region's representations, converts them to T0's, and jumps to the generic region's
  // block of the guard's ign block from the resume point on

  let resumes = 0;
  /** a guard's site (S7: its failures are counted under it, and a profile with them narrows nothing there): the ign
   * op's bytecode offset in the function's key, or `entry` for the parameters */
  const siteOf = (v: V | null): string => `${f.meta.key ?? f.name}@${v === null ? 'entry' : (v.loc?.where.split('@').pop() ?? `v${v.id}`)}`;
  const bailoutState = (after: V | null, entry = false): V => {
    const { blk, i } = at;
    const site = siteOf(entry ? null : (after ?? opsOf(blk)[i]));
    const from = after ? i + 1 : i;
    if (from > 0) cuts.set(blk, (cuts.get(blk) ?? new Set()).add(from));
    const vals = live!.before(blk, from).filter(x => x !== after);
    const args = vals.map(value);
    if (after) args.push(value(after));
    return resumeState(blk, from, vals, args, site, after);
  };
  /** a bailout state with these arguments (the tjs values of vals, then after's), whose resume block goes on in the
   * generic region at blk's from-th op */
  const resumeState = (blk: Block, from: number, vals: V[], args: V[], site: string, after: V | null): V => {
    const r = b.block(`resume${++resumes}`) as Block;
    COLD.set(r, true);
    const ps = b.params(r, args.length) as V[];
    args.forEach((x, j) => ARG_REP.set(ps[j], repIn(x)));
    pending.push(() => {
      b.at(r);
      const values = new Map(vals.map((x, j) => [x, ps[j]]));
      if (after) values.set(after, ps[vals.length]);
      enter(values);
      b.jump(genericBlock(blk, from).to(...genericVals(blk, from).map(x => conv(x, repOf(T0.of(x))))));
    });
    return b.bailout_state(...args, { to: r.name, site });
  };
  // Generic blocks can enqueue more work. Drain only after every guard has registered its cut.
  const finish = () => { for (const build of pending) build(); };
  return { genericBlock, osrCall, bailoutState, resumeState, siteOf, finish };
}
