// opt/inline.ts — inlining of direct calls on the wasm IR; written for the RV32 pipeline (CTK-007 R4), which runs it.
//
// A call on the P4 costs far more than its jal: the callee's stack check (a load and a branch against the context's
// limit), saving and restoring ra and the callee-saved registers it uses, the argument and result moves, and a return
// the predictor sometimes misses. In the call-heavy benchmarks (fib, binary_trees' bottom_up and check) that is most of
// the work, and gcc -O2 removes most of it by inlining the recursion into itself. This pass does the same, once:
//
//   - a call to a small function (at most MAX_CALLEE values) that is not recursive is replaced by a copy of the callee;
//   - a function's calls to itself (direct recursion, at most MAX_SELF values) are replaced by a copy of its body as it
//     was before the pass, so that the copies still call the function: one level of the recursion handled inline per
//     copy. With selfLevels > 1 (R5; prepare.ts uses 3) the copies' own calls to the function get copies too, level
//     by level (a binary recursion then makes about an eighth of its calls).
//
// The copy is exact: it runs the callee's values in the callee's order on the caller's values, traps where the callee
// traps, and the results reach the caller through the parameters of the block that continues after the call. Only
// stack exhaustion moves (fewer frames, so a deep recursion traps later), which Wasm leaves to the implementation.
//
// The caller's block is split at the call: the values after the call move to a new block whose parameters are the
// call's results; the call becomes a jump to the copy of the callee's entry block, and each `ret` of the copy a jump
// to the new block. The callee's parameters (`param` values) map to the call's arguments.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, Module } from '@go-go-golems/compiler-toolkit';
import { typedParams, ARG_TYPE } from '../ir.ts';
import type { ValType } from '../module.ts';

type V = AnyValue;
type AnyBlock = Block<any>;
interface EdgeOf {
  block: AnyBlock;
  args: V[];
}

/** the largest callee inlined at every call site, and the largest self-recursive function inlined into itself */
export const MAX_CALLEE = 30;
export const MAX_SELF = 80;
/** no function grows past this many values by inlining */
const MAX_CALLER = 4000;

const size = (f: Fn<any>): number => f.blocks.reduce((n, b) => n + (b.values() as V[]).length, 0);

/** a snapshot of a function's blocks and values, so that a function can be copied into itself */
interface Body {
  blocks: AnyBlock[];
  values: Map<AnyBlock, V[]>;
}
const snapshot = (f: Fn<any>): Body => ({ blocks: [...f.blocks], values: new Map(f.blocks.map(b => [b, [...(b.values() as V[])]])) });

function copyValue(b: AnyBuilder, v: V, map: (x: V) => V): V {
  const args = (v.args as V[]).map(map);
  const names = v.op.attrNames as string[];
  const attrs: Record<string, unknown> = {};
  for (const n of names) if ((v.attrs as Record<string, unknown>)[n] !== undefined) attrs[n] = (v.attrs as Record<string, unknown>)[n];
  return names.length ? (b as any)[v.kind](...args, attrs) : (b as any)[v.kind](...args);
}

interface Copy {
  c: V;
  entry: AnyBlock;
  /** the copy's blocks */
  blocks: AnyBlock[];
  /** the block that continues after the call, and its parameters (the results) */
  K: AnyBlock;
  rs: V[];
}

/** phase 1: a copy of the callee's body (as `body`) in fn for the call c, not reached yet */
function copyCallee(fn: Fn<any>, c: V, callee: Fn<any>, body: Body): Copy {
  const B = c.block!;
  // 1. the copy of the callee's blocks, after B
  const blocks = new Map<AnyBlock, AnyBlock>();
  let last = B;
  for (const b of body.blocks) {
    const n = fn.addBlock(`${callee.name}.${b.name}.i`, { after: last });
    blocks.set(b, n);
    last = n;
  }
  // 2. the block that continues after the call, with the results as parameters
  const results = (callee.meta.results as ValType[]) ?? [];
  const K = fn.addBlock(`${B.name}.r`, { after: last });
  const rs = typedParams(fn.builder(K) as unknown as AnyBuilder, K, results);
  const values = new Map<V, V>();
  const map = (x: V): V => values.get(x) ?? x;
  for (const b of body.blocks) {
    const ps = b.params as V[];
    const cs = typedParams(fn.builder(blocks.get(b)!) as unknown as AnyBuilder, blocks.get(b)!, ps.map(p => ARG_TYPE.get(p) as ValType));
    ps.forEach((p, i) => values.set(p, cs[i]!));
  }
  const args = c.args as V[];
  (callee.params as V[]).forEach((p, i) => values.set(p, args[i]!));
  const pending: [V, AnyBuilder][] = [];
  for (const b of body.blocks) {
    const bb = fn.builder(blocks.get(b)!) as unknown as AnyBuilder;
    for (const v of body.values.get(b)!) {
      if (v.kind === 'arg') continue;
      if (v.kind === 'param') {
        values.set(v, args[v.attrs.index]!);
        continue;
      }
      if (v.op.terminator) {
        pending.push([v, bb]);
        continue;
      }
      values.set(v, copyValue(bb, v, map));
    }
  }
  const target = (blk: AnyBlock) => blocks.get(blk)!;
  for (const [t, b] of pending) {
    const edges = ((t.edges as EdgeOf[] | undefined) ?? []).map(e => target(e.block).to(...e.args.map(map)));
    const own = ((t.own as V[] | undefined) ?? []).map(map);
    switch (t.kind) {
      case 'jump':
        b.jump(edges[0]);
        break;
      case 'br':
        b.br(own[0], edges[0], edges[1]);
        break;
      case 'switch': {
        const cases: number[] = t.attrs.cases;
        b.switch(own[0], cases.map((k, i) => [k, edges[i]]), edges[edges.length - 1]);
        break;
      }
      case 'ret':
        b.jump(K.to(...(t.args as V[]).map(map)));
        break;
      case 'unreachable':
        (b as any).unreachable();
        break;
      default:
        throw new Error(`inline: no copy for terminator ${t.kind}`);
    }
  }
  return { c, entry: blocks.get(callee.entry)!, blocks: [...blocks.values()], K, rs };
}

/** phase 2: split the call's block: the values after the call (and the terminator) move to K, the call jumps to the copy */
function wire({ c, entry, K, rs }: Copy): void {
  const fn = c.fn as Fn<any>;
  const B = c.block!;
  const results = rs.length;
  const vs = B.values() as V[];
  for (const v of vs.slice(vs.indexOf(c) + 1)) v.moveTo(K);
  if (results === 1) c.replaceUses(rs[0]!);
  else if (results > 1)
    for (const u of [...new Set(c.uses as V[])]) {
      if (u.kind !== 'proj') throw new Error('inline: a tuple call used other than by proj');
      u.replaceUses(rs[u.attrs.index]!);
      u.erase();
    }
  c.erase();
  (fn.builder(B) as unknown as AnyBuilder).jump(entry.to());
}

export interface InlineStats {
  calls: number;
  self: number;
}

/**
 * Inline the module's small direct calls and `selfLevels` levels of direct recursion (see the file's header). A level
 * after the first copies the function's body into the calls to itself that the copies of the level before make; every
 * copy is made from the intact bodies before any call is wired.
 */
export function inlineCalls(ir: Module<any>, selfLevels = 1): InlineStats {
  const fns = ir.fns as Fn<any>[];
  const byIndex = new Map<number, Fn<any>>(fns.map(f => [f.meta.index as number, f]));
  const sizes = new Map(fns.map(f => [f, size(f)]));
  // functions that call themselves, directly
  const selfRec = new Set(fns.filter(f => f.values().some((v: V) => v.kind === 'call' && byIndex.get(v.attrs.func) === f)));
  // every copy is of a function as translated: all copies first (phase 1), from intact bodies, then the splits
  const bodies = new Map(fns.map(f => [f, snapshot(f)]));
  const stats: InlineStats = { calls: 0, self: 0 };
  const copies: Copy[] = [];
  for (const f of fns) {
    const sites = (f.values() as V[]).filter(v => v.kind === 'call' && byIndex.has(v.attrs.func));
    let grown = sizes.get(f)!;
    for (const c of sites) {
      const g = byIndex.get(c.attrs.func)!;
      const n = sizes.get(g)!;
      const self = g === f;
      if (self ? n > MAX_SELF : n > MAX_CALLEE || selfRec.has(g)) continue;
      if (grown + n > MAX_CALLER) continue;
      copies.push(copyCallee(f, c, g, bodies.get(g)!));
      grown += n;
      if (self) stats.self++;
      else stats.calls++;
    }
    // further levels: the copies' own calls to f
    let level = copies.filter(k => k.c.fn === f && byIndex.get(k.c.attrs.func) === f);
    for (let l = 2; l <= selfLevels && level.length; l++) {
      const next: Copy[] = [];
      for (const k of level)
        for (const b of k.blocks)
          for (const c of (b.values() as V[]).filter(v => v.kind === 'call' && byIndex.get(v.attrs.func) === f)) {
            const n = sizes.get(f)!;
            if (grown + n > MAX_CALLER) continue;
            next.push(copyCallee(f, c, f, bodies.get(f)!));
            grown += n;
            stats.self++;
          }
      copies.push(...next);
      level = next;
    }
  }
  // a copy of a callee that never returns (it loops forever, or traps) leaves the block after its call unreached:
  // remove the blocks the entry no longer reaches, whose values need not be dominated by their definitions any more
  // (verifySSA rejects such uses; later passes take every block for reached)
  const touched = new Set(copies.map(k => k.c.fn as Fn<any>));
  for (const k of copies) wire(k);
  for (const f of touched) {
    const reached = new Set(tk.std.depthFirst(f).rpo);
    f.removeBlocks(f.blocks.filter(b => !reached.has(b)));
  }
  return stats;
}

