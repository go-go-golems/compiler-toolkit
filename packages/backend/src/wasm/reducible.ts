// reducible.ts — irreducible control flow made reducible (design §5.3), on mid, before the structurizer. A CFG is
// irreducible when a cycle has more than one entry. Such a region is found by nested strongly connected components:
// an SCC of the CFG with more than one entry block is irreducible; an SCC with one entry is a loop, whose edges back to
// its entry are removed before its inside is looked at the same way (the loop nesting forest of Ramalingam and of
// Havlak). Each irreducible region is fixed in one of two ways, and the search starts over until there is none:
//
//   - node splitting: keep one entry, and copy, for another entry e, the blocks of the region that e reaches before it
//     meets the kept entry; the edges from outside into e go to the copy of e. The copies lead into the kept entry or
//     out of the region, so the region loses an entry. The entry kept is the one whose splitting copies the least. A
//     copy stays within a budget (by default 64 blocks or 2,000 values, as the design says);
//   - a dispatch, for a region over budget (LLVM's FixIrreducibleControlFlow): a new header block whose parameters are
//     a label and the parameters of every entry; every edge into an entry goes to it instead, with the entry's number
//     and arguments, and its `switch` goes on to the entry. Only that region pays, never the whole function.
//
// Both change which blocks dominate which, so a value may no longer dominate its uses: those values are repaired with
// mid's SSA updater (ssa.ts, SsaBuilder.updater), which reads the value at each use and adds block parameters where
// the definitions meet. A setjmp site is no special case: a landing edge that makes a region irreducible is fixed like
// any other.
//
// The function's entry must have no predecessors (prepare.ts sees to it), so it is never part of a region.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { SsaBuilder, constOf, typedParams } from '@go-go-golems/ctk-mid';
import type { MidType } from '@go-go-golems/ctk-mid';

type AnyFn = Fn<any>;
type AnyBlock = Block<any>;
type Edge = { block: AnyBlock; args: AnyValue[] };

export interface ReducibleOptions {
  /** 'auto' (the default) splits a region within budget and dispatches the rest; 'split' and 'dispatch' force one */
  mode?: 'auto' | 'split' | 'dispatch';
  /** the most blocks one split may copy (default 64) */
  maxBlocks?: number;
  /** the most values one split may copy (default 2,000) */
  maxValues?: number;
}

export interface ReducibleStats {
  /** irreducible regions found (one region fixed by several splits counts once per split) */
  regions: number;
  splits: number;
  dispatches: number;
  copiedBlocks: number;
  copiedValues: number;
}

/** a region: an SCC with more than one entry */
export interface Region {
  blocks: Set<AnyBlock>;
  entries: AnyBlock[];
}

/** each block's predecessors, each once */
function predecessors(fn: AnyFn): Map<AnyBlock, AnyBlock[]> {
  const preds = new Map<AnyBlock, AnyBlock[]>(fn.blocks.map(b => [b, []]));
  for (const b of fn.blocks) for (const s of new Set(b.succs)) preds.get(s)!.push(b);
  return preds;
}

/** the first irreducible region of the function, or null when its CFG is reducible */
export function irreducibleRegion(fn: AnyFn): Region | null {
  const preds = predecessors(fn);
  const find = (nodes: AnyBlock[], header: AnyBlock | null): Region | null => {
    const inside = new Set(nodes);
    const succ = (b: AnyBlock) => b.succs.filter(s => inside.has(s) && s !== header);
    for (const comp of tk.std.scc({ nodes, entry: nodes[0], succ })) {
      if (comp.length === 1 && !succ(comp[0]).includes(comp[0])) continue;
      const set = new Set(comp);
      const entries = comp.filter(b => b === fn.entry || preds.get(b)!.some(p => !set.has(p)));
      if (entries.length > 1) return { blocks: set, entries };
      const r = find(comp, entries[0]);
      if (r) return r;
    }
    return null;
  };
  return find(fn.blocks, null);
}

export const isReducible = (fn: AnyFn): boolean => irreducibleRegion(fn) === null;

/** the blocks of the region that `from` reaches without entering `stop` */
function reach(from: AnyBlock, region: Set<AnyBlock>, stop: AnyBlock): AnyBlock[] {
  const seen = new Set<AnyBlock>([from]);
  const work = [from];
  while (work.length) {
    const b = work.pop()!;
    for (const s of b.succs) if (region.has(s) && s !== stop && !seen.has(s)) (seen.add(s), work.push(s));
  }
  return [...seen];
}

/** Make the function's CFG reducible; returns what was done. */
export function makeReducible(fn: AnyFn, opts: ReducibleOptions = {}): ReducibleStats {
  const mode = opts.mode ?? 'auto';
  const maxBlocks = opts.maxBlocks ?? 64;
  const maxValues = opts.maxValues ?? 2000;
  const stats: ReducibleStats = { regions: 0, splits: 0, dispatches: 0, copiedBlocks: 0, copiedValues: 0 };
  for (let round = 0; ; round++) {
    if (round > 10000) throw new Error(`${fn.name}: making the CFG reducible did not finish`);
    const region = irreducibleRegion(fn);
    if (!region) return stats;
    stats.regions++;
    // the entry to keep: the one for which splitting copies the fewest blocks; the entry to split off: the smallest copy
    let best: { keep: AnyBlock; split: AnyBlock; copy: AnyBlock[] } | null = null;
    let bestCost = Infinity;
    for (const keep of region.entries) {
      let cost = 0;
      let small: { split: AnyBlock; copy: AnyBlock[] } | null = null;
      for (const e of region.entries) {
        if (e === keep) continue;
        const copy = reach(e, region.blocks, keep);
        cost += copy.length;
        if (!small || copy.length < small.copy.length) small = { split: e, copy };
      }
      if (cost < bestCost) (bestCost = cost), (best = { keep, ...small! });
    }
    const values = best!.copy.reduce((n, b) => n + b.values().length, 0);
    const split = mode === 'split' || (mode === 'auto' && best!.copy.length <= maxBlocks && values <= maxValues);
    if (split) {
      splitEntry(fn, region, best!.split, best!.copy);
      stats.splits++;
      stats.copiedBlocks += best!.copy.length;
      stats.copiedValues += values;
    } else {
      dispatch(fn, region);
      stats.dispatches++;
    }
  }
}

/**
 * Copy `blocks` (those the region's entry `e` reaches before the kept entry), and send the edges from outside the
 * region into e to e's copy. Then repair the values the copies define twice.
 */
function splitEntry(fn: AnyFn, region: Region, e: AnyBlock, blocks: AnyBlock[]): void {
  const inCopy = new Set(blocks);
  const bmap = new Map<AnyBlock, AnyBlock>();
  const vmap = new Map<AnyValue, AnyValue>();
  let after = fn.blocks[fn.blocks.length - 1];
  for (const b of blocks) {
    const c = fn.addBlock(`${b.name}.split`, { after });
    after = c;
    bmap.set(b, c);
    const b0 = fn.builder(c) as unknown as AnyBuilder;
    const ps = typedParams(b0, c, (b.params as AnyValue[]).map(p => p.type as MidType));
    (b.params as AnyValue[]).forEach((p, i) => vmap.set(p, ps[i]));
  }
  const mapped = (v: AnyValue) => vmap.get(v) ?? v;
  // the values first with their own arguments (a copied block may use a value of a copied block made after it), then
  // their arguments mapped, then the terminators
  const made: AnyValue[] = [];
  for (const b of blocks) {
    const bc = fn.builder(bmap.get(b)!) as unknown as AnyBuilder;
    for (const v of b.values() as AnyValue[]) {
      if (v.kind === 'arg' || v.op.terminator) continue;
      const attrs = v.op.attrNames.length ? [{ ...v.attrs }] : [];
      const c = (bc as any)._make(v.op, [...v.args, ...attrs]) as AnyValue;
      vmap.set(v, c);
      made.push(c);
    }
  }
  for (const c of made) c.args.forEach((a: AnyValue, i: number) => vmap.has(a) && c.setArg(i, vmap.get(a)!));
  for (const b of blocks) {
    const t = b.terminator as AnyValue;
    const bc = fn.builder(bmap.get(b)!) as unknown as AnyBuilder;
    const own = (t.own as AnyValue[]).map(mapped);
    const attrs = t.op.attrNames.length ? [{ ...t.attrs }] : [];
    if (!t.targets) (bc as any)._make(t.op, [...own, ...attrs]);
    else (bc as any).branch(t.kind, own, (t.edges as Edge[]).map(x => (bmap.get(x.block) ?? x.block).to(...x.args.map(mapped))), ...attrs);
  }
  // the edges from outside the region into e now enter its copy
  const ec = bmap.get(e)!;
  const copies = new Set(bmap.values());
  for (const b of fn.blocks) {
    if (region.blocks.has(b) || copies.has(b)) continue;
    const t = b.terminator as AnyValue | null;
    if (!t?.targets) continue;
    (t.edges as Edge[]).forEach((x, k) => x.block === e && t.setEdge(k, ec.to(...x.args)));
  }
  // every value of the copied blocks has two definitions now
  const pairs: [AnyValue, AnyValue][] = [];
  for (const b of inCopy) for (const v of b.values() as AnyValue[]) if (v.hasResult && vmap.has(v)) pairs.push([v, vmap.get(v)!]);
  repair(fn, pairs);
}

/**
 * Route every edge into an entry of the region through a new header: its parameters are a label (the entry's number)
 * and each entry's parameters in turn; its switch goes on to the entry with its arguments.
 */
function dispatch(fn: AnyFn, region: Region): void {
  const entries = region.entries;
  const types = entries.map(e => (e.params as AnyValue[]).map(p => p.type as MidType));
  const h = fn.addBlock('dispatch', { before: entries[0] });
  const bh = fn.builder(h) as unknown as AnyBuilder;
  const [label, ...slots] = typedParams(bh, h, ['i32', ...types.flat()]);
  const offsets: number[] = [];
  types.reduce((at, ts, i) => ((offsets[i] = at), at + ts.length), 0);
  // the labels and the zeros the other entries' slots get, made once in the function's entry
  const be = fn.builder(fn.entry.terminator as AnyValue) as unknown as AnyBuilder;
  const labels = entries.map((_, i) => (be as any)['i32.const'](i) as AnyValue);
  const zeros = new Map<MidType, AnyValue>();
  const zero = (t: MidType) => zeros.get(t) ?? (zeros.set(t, constOf(be, t)), zeros.get(t)!);
  const index = new Map(entries.map((e, i) => [e, i]));
  for (const b of fn.blocks) {
    if (b === h) continue;
    const t = b.terminator as AnyValue | null;
    if (!t?.targets) continue;
    (t.edges as Edge[]).forEach((x, k) => {
      const i = index.get(x.block);
      if (i === undefined) return;
      const args = types.flatMap((ts, j) => (j === i ? x.args : ts.map(zero)));
      t.setEdge(k, h.to(labels[i], ...args));
    });
  }
  const to = (i: number) => entries[i].to(...slots.slice(offsets[i], offsets[i] + types[i].length));
  (bh as any).switch(
    label,
    entries.slice(0, -1).map((_, i) => [i, to(i)]),
    to(entries.length - 1),
  );
  // the values that no longer dominate their uses
  const dom = tk.std.dominators(fn);
  const broken: [AnyValue][] = [];
  for (const v of fn.values() as AnyValue[]) {
    if (!v.hasResult || !v.block) continue;
    if ((v.uses as AnyValue[]).some(u => u.block !== v.block && !dom.dominates(v.block!, u.block!))) broken.push([v]);
  }
  repair(fn, broken);
}

/**
 * Give every use of a value the definition that reaches it: each entry lists the definitions of one value (the value,
 * and its copy if it has one); uses outside the defining blocks read the variable there.
 */
function repair(fn: AnyFn, defs: AnyValue[][]): void {
  if (!defs.length) return;
  const ssa = SsaBuilder.updater(fn);
  const vars = defs.map(ds => {
    const x = ssa.addVar(ds[0].type as MidType);
    for (const d of ds) ssa.writeVar(x, d.block! as any, d);
    return x;
  });
  defs.forEach((ds, k) => {
    const x = vars[k];
    for (const d of ds) {
      if (d.erased) continue;
      for (const u of [...new Set(d.uses as AnyValue[])]) {
        if (u.erased || u.block === d.block) continue;
        for (let i = 0; i < u.args.length; i++) {
          if (u.args[i] !== d) continue;
          const r = ssa.readVar(x, u.block! as any);
          if (r !== d && !u.erased) u.setArg(i, r);
        }
      }
    }
  });
}
