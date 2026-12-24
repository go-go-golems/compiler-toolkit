// opt/inline.ts — inlining of direct calls on mid. The RV32 pipeline runs it (CTK-007 R4, with three levels of
// direct recursion), and so does the optimizer every front end's mid goes through (pipeline.ts: C's, CTK-015 phase 4a).
//
// A call costs far more than its jump: the callee's frame and stack check, saving and restoring the registers it
// uses, the argument and result moves, a return the predictor sometimes misses, and everything the caller's passes
// cannot see through it (chacha20's `rotl`, called 32 times per double round, is one instruction once inlined). This
// pass:
//
//   - leaves calls to bodies with a tail transfer intact. A copied tail call would return from the caller,
//     skipping its continuation. This restriction also applies to always_inline and self copies.
//   - replaces a call to a small function (at most `maxCallee` values, not counting its cold blocks: ir.ts, COLD) that
//     is not recursive by a copy of the callee; never a call to a function marked `meta.noinline` (C's noinline and
//     noipa attributes). The limits on a caller's growth count every value, cold or not: copied code is code;
//   - replaces a call to a function marked `meta.alwaysInline` (C's always_inline) whatever the callee's size, as clang
//     and gcc do: zstd's `FORCE_INLINE_TEMPLATE` functions are "templates" whose constant arguments must fold through
//     the copy. Two limits: a recursive callee is not copied (clang refuses it too), and a caller grows by such copies
//     to at most `maxAlwaysCaller` values; a call left out for either reason is reported (`log`: ctk-c's warnings);
//   - replaces a function's calls to itself (direct recursion, at most MAX_SELF values) by copies of its body as it was
//     before (`selfLevels` levels: 1 inlines one level of the recursion per copy, each further level the copies' own
//     calls; a binary recursion with 3 makes about an eighth of its calls).
//
// Functions are visited callees first (the call graph's strongly connected components), each one's calls inlined
// from the callees' current bodies, which their own calls were inlined into already; `after` (the optimizer's
// simplification) runs on each function once its calls are inlined, before its size is measured for its callers.
//
// The copy is exact: it runs the callee's values in the callee's order on the caller's values, traps where the callee
// traps, and the results reach the caller through the parameters of the block that continues after the call. Only
// stack exhaustion moves (fewer frames, so a deep recursion traps later), which Wasm leaves to the implementation. A
// callee's frame (`frame.enter` … `frame.leave`, mid from C) is copied as it is: a frame of its own inside the caller's
// function, which legalization lays out where it is entered.
//
// The caller's block is split at the call: the values after the call move to a new block whose parameters are the
// call's results; the call becomes a jump to the copy of the callee's entry block, and each `ret` of the copy a jump
// to the new block. The callee's parameters (`param` values) map to the call's arguments.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, Module } from '@go-go-golems/compiler-toolkit';
import { typedParams, ARG_TYPE, COLD } from '../ir.ts';
import type { ValType } from '../module.ts';
import { directCall, tailCall } from '../functions.ts';
import { hasGoto } from '../goto.ts';
import { copyTerminator, copyValue } from './util.ts';

type V = AnyValue;
type AnyBlock = Block<any>;

/** the largest callee inlined at every call site (default), and the largest self-recursive function inlined into itself */
export const MAX_CALLEE = 30;
export const MAX_SELF = 80;
/** no function grows past this many values by inlining (default) */
export const MAX_CALLER = 4000;
/** no function grows past this many values by inlining always_inline callees (default) */
export const MAX_ALWAYS_CALLER = 40000;

const size = (f: Fn<any>): number => f.blocks.reduce((n, b) => n + (b.values() as V[]).length, 0);
/** the values of the blocks not marked cold: what decides whether a callee is small enough to copy */
const hotSize = (f: Fn<any>): number => f.blocks.reduce((n, b) => n + (COLD.has(b) ? 0 : (b.values() as V[]).length), 0);

/**
 * A snapshot of a function's blocks (those the entry reaches, in reverse postorder, so a value is copied before its
 * uses: a function that had calls inlined has its copies' blocks before the blocks that continue after the calls)
 * and values, so that a function can be copied into itself.
 */
interface Body {
  blocks: AnyBlock[];
  values: Map<AnyBlock, V[]>;
}
const snapshot = (f: Fn<any>): Body => {
  const blocks = tk.std.depthFirst(f).rpo as AnyBlock[];
  return { blocks, values: new Map(blocks.map(b => [b, [...(b.values() as V[])]])) };
};

interface Copy {
  c: V;
  entry: AnyBlock;
  /** the copy's blocks */
  blocks: AnyBlock[];
  /** the block that continues after the call, and its parameters (the results) */
  K: AnyBlock;
  rs: V[];
}

/** copies made so far, numbering their blocks (a name the function has already gets primes: slow when repeated) */
let copied = 0;

/** phase 1: a copy of the callee's body (as `body`) in fn for the call c, not reached yet */
function copyCallee(fn: Fn<any>, c: V, callee: Fn<any>, body: Body): Copy {
  const B = c.block!;
  // 1. the copy of the callee's blocks, after B
  const blocks = new Map<AnyBlock, AnyBlock>();
  let last = B;
  for (const b of body.blocks) {
    const n = fn.addBlock(`${callee.name}.${b.name}.i${++copied}`, { after: last });
    if (COLD.has(b)) COLD.set(n, true);
    blocks.set(b, n);
    last = n;
  }
  // 2. the block that continues after the call, with the results as parameters
  const results = (callee.meta.results as ValType[]) ?? [];
  const K = fn.addBlock(`${B.name}.r${copied}`, { after: last });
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
      // the copy keeps the callee's source position (a profile maps inlined code to the callee's lines, CTK-028)
      bb.loc(v.loc?.where ?? null, v.loc?.text);
      bb.origin(c);
      values.set(v, copyValue(bb, v, map));
    }
  }
  for (const [t, b] of pending) {
    b.loc(t.loc?.where ?? null, t.loc?.text);
    b.origin(c);
    copyTerminator(b, t, blk => blocks.get(blk)!, map, rs => b.jump(K.to(...rs)));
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
  /** calls of always_inline callees copied (also counted in `calls`) */
  always: number;
  /** calls of always_inline callees left as calls: the callee is recursive, or the caller would grow too large */
  alwaysRefused: number;
}

export interface InlineOptions {
  /** levels of direct recursion inlined into a self-recursive function (default 1; 0 inlines none) */
  selfLevels?: number;
  /** the largest callee inlined (values; default MAX_CALLEE) */
  maxCallee?: number;
  /** no function grows past this many values by inlining (default MAX_CALLER) */
  maxCaller?: number;
  /** no function grows past this many values by inlining always_inline callees (default MAX_ALWAYS_CALLER) */
  maxAlwaysCaller?: number;
  /** where a call of an always_inline callee left as a call is reported (default: nowhere), once per callee and reason (a caller too large: per caller) */
  log?: (message: string) => void;
  /** run on each function after its calls are inlined (and on those with none), before its callers measure it */
  after?: (f: Fn<any>) => void;
  /** only these callers get calls inlined (default: every function); the others are still measured as callees */
  callers?: (f: Fn<any>) => boolean;
}

/** the functions in callee-first order: each strongly connected component of the call graph after those it calls */
function calleesFirst(fns: Fn<any>[], byIndex: Map<number, Fn<any>>): { order: Fn<any>[]; recursive: Set<Fn<any>> } {
  const callees = new Map<Fn<any>, Fn<any>[]>();
  for (const f of fns) {
    const out = new Set<Fn<any>>();
    for (const v of f.values() as V[]) if (directCall(v) && !v.attrs.eh && byIndex.has(v.attrs.func)) out.add(byIndex.get(v.attrs.func)!);
    callees.set(f, [...out]);
  }
  const comps = tk.std.scc(tk.view.graph({ nodes: fns, succ: (f: Fn<any>) => callees.get(f)! })) as Fn<any>[][];
  const recursive = new Set<Fn<any>>();
  for (const c of comps) if (c.length > 1 || callees.get(c[0]!)!.includes(c[0]!)) for (const f of c) recursive.add(f);
  return { order: comps.flat(), recursive };
}

/**
 * Inline the module's small direct calls and `selfLevels` levels of direct recursion (see the file's header). A level
 * after the first copies the function's body into the calls to itself that the copies of the level before make; every
 * copy of a function into itself is made from its body before any of its calls is wired.
 */
export function inlineCalls(ir: Module<any>, opts: InlineOptions = {}): InlineStats {
  copied = 0;
  const selfLevels = opts.selfLevels ?? 1;
  const maxCallee = opts.maxCallee ?? MAX_CALLEE;
  const maxCaller = opts.maxCaller ?? MAX_CALLER;
  const maxAlways = opts.maxAlwaysCaller ?? MAX_ALWAYS_CALLER;
  const log = opts.log ?? (() => {});
  const logged = new Set<string>();
  const refuse = (g: Fn<any>, why: string): void => {
    stats.alwaysRefused++;
    const key = `${g.name}\0${why}`;
    if (logged.has(key)) return;
    logged.add(key);
    log(`inline: always_inline function ${g.name} not inlined: ${why}`);
  };
  const fns = ir.fns as Fn<any>[];
  const byIndex = new Map<number, Fn<any>>(fns.map(f => [f.meta.index as number, f]));
  const { order, recursive } = calleesFirst(fns, byIndex);
  const sizes = new Map<Fn<any>, number>();
  const hotSizes = new Map<Fn<any>, number>();
  const stats: InlineStats = { calls: 0, self: 0, always: 0, alwaysRefused: 0 };
  for (const f of order) {
    const sites = opts.callers && !opts.callers(f) ? [] : (f.values() as V[]).filter(v => v.kind === 'call' && !v.attrs.eh && byIndex.has(v.attrs.func));
    const body = snapshot(f);
    const copies: Copy[] = [];
    const n0 = size(f);
    let grown = n0;
    for (const c of sites) {
      const g = byIndex.get(c.attrs.func)!;
      const self = g === f;
      const always = !self && !!g.meta.alwaysInline;
      if (g.meta.noinline) continue;
      if (self ? selfLevels < 1 : recursive.has(g)) {
        if (always) refuse(g, 'it is recursive');
        continue;
      }
      const n = self ? n0 : sizes.get(g)!;
      const hot = self ? n0 : hotSizes.get(g)!;
      if (always) {
        if (grown + n > maxAlways) {
          refuse(g, `a caller (${f.name}) would grow past ${maxAlways} values`);
          continue;
        }
      } else {
        if (self ? n > MAX_SELF : hot > maxCallee) continue;
        if (grown + n > maxCaller) continue;
      }
      const candidate = self ? body : snapshot(g);
      if (candidate.blocks.some(b => candidate.values.get(b)!.some(tailCall))) {
        if (always) refuse(g, 'its body contains a tail call');
        continue;
      }
      if (hasGoto(g)) {
        if (always) refuse(g, 'its body contains a computed goto');
        continue;
      }
      copies.push(copyCallee(f, c, g, candidate));
      grown += n;
      if (self) stats.self++;
      else stats.calls++;
      if (always) stats.always++;
    }
    // further levels: the copies' own calls to f
    let level = copies.filter(k => byIndex.get(k.c.attrs.func) === f);
    for (let l = 2; l <= selfLevels && level.length; l++) {
      const next: Copy[] = [];
      for (const k of level)
        for (const b of k.blocks)
          for (const c of (b.values() as V[]).filter(v => v.kind === 'call' && !v.attrs.eh && byIndex.get(v.attrs.func) === f)) {
            if (grown + n0 > maxCaller) continue;
            next.push(copyCallee(f, c, f, body));
            grown += n0;
            stats.self++;
          }
      copies.push(...next);
      level = next;
    }
    for (const k of copies) wire(k);
    // a copy of a callee that never returns (it loops forever, or traps) leaves the block after its call unreached:
    // remove the blocks the entry no longer reaches, whose values need not be dominated by their definitions any more
    // (verifySSA rejects such uses; later passes take every block for reached)
    // (and lay the blocks out in reverse postorder: the copies' blocks were put after the block of their call, a
    // later call's before an earlier one's)
    if (copies.length) {
      const rpo = tk.std.depthFirst(f).rpo as AnyBlock[];
      const reached = new Set(rpo);
      f.removeBlocks(f.blocks.filter(b => !reached.has(b)));
      f.orderBlocks(rpo);
    }
    opts.after?.(f);
    sizes.set(f, size(f));
    hotSizes.set(f, hotSize(f));
  }
  return stats;
}

