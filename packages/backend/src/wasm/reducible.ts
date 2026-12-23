// reducible.ts — irreducible control flow made reducible (design §5.3), on mid, before the structurizer. A CFG is
// irreducible when a cycle has more than one entry. Such a region is found by nested strongly connected components:
// an SCC of the CFG with more than one entry block is irreducible; an SCC with one entry is a loop, whose edges back to
// its entry are removed before its inside is looked at the same way (the loop nesting forest of Ramalingam and of
// Havlak). Each irreducible region is fixed in one of two ways, and the search starts over until there is none:
//
//   - node splitting: keep one entry, and copy, for another entry e, the blocks of the region that e reaches before it
//     meets the kept entry; the edges from outside into e go to the copy of e. The copies lead into the kept entry or
//     out of the region, so the region loses an entry. The entry kept is the one whose splitting copies the least. A
//     copy stays within a budget (by default 64 blocks or 2,000 values, as the design says), and so do the copies that
//     a region needs in all (4,000 values). They can be many more than its entries: a copy that is irreducible itself
//     has to be split again. Where every block leads to every other one, as between the handlers of a threaded
//     interpreter, eight of them would need 1,700 copies, and each further one three times as many again;
//   - a dispatch, for a region over budget (LLVM's FixIrreducibleControlFlow): a new header block whose parameters are
//     a label and room for the parameters of any entry; every edge into an entry goes to it instead, with the entry's
//     number and arguments, and its `switch` goes on to the entry. Only that region pays, never the whole function.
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
  /** the most values the splits that make one region reducible may copy in all (default: twice maxValues) */
  maxTotal?: number;
}

export interface ReducibleStats {
  /** irreducible regions found (one region fixed by several splits counts once per split) */
  regions: number;
  splits: number;
  dispatches: number;
  copiedBlocks: number;
  copiedValues: number;
}

/** what the search looks at: a function's blocks, or a sketch of some (`splittingCost`) */
interface Node<N> {
  readonly succs: readonly N[];
}
/** a region: an SCC with more than one entry */
export interface Region<N = AnyBlock> {
  blocks: Set<N>;
  entries: N[];
}

/** each node's predecessors, each once */
function predecessors<N extends Node<N>>(nodes: readonly N[]): Map<N, N[]> {
  const preds = new Map<N, N[]>(nodes.map(b => [b, []]));
  for (const b of nodes) for (const s of new Set(b.succs)) preds.get(s)!.push(b);
  return preds;
}

/** the first irreducible region of a graph, or null when it is reducible */
function irreducible<N extends Node<N>>(all: readonly N[], entry: N): Region<N> | null {
  const preds = predecessors(all);
  const find = (nodes: N[], header: N | null): Region<N> | null => {
    const inside = new Set(nodes);
    const succ = (b: N) => b.succs.filter(s => inside.has(s) && s !== header);
    for (const comp of tk.std.scc({ nodes, entry: nodes[0], succ })) {
      if (comp.length === 1 && !succ(comp[0]).includes(comp[0])) continue;
      const set = new Set(comp);
      const entries = comp.filter(b => b === entry || preds.get(b)!.some(p => !set.has(p)));
      if (entries.length > 1) return { blocks: set, entries };
      const r = find(comp, entries[0]);
      if (r) return r;
    }
    return null;
  };
  return find([...all], null);
}

/** the first irreducible region of the function, or null when its CFG is reducible */
export const irreducibleRegion = (fn: AnyFn): Region | null => irreducible(fn.blocks as AnyBlock[], fn.entry as AnyBlock);

export const isReducible = (fn: AnyFn): boolean => irreducibleRegion(fn) === null;

/** the blocks of the region that `from` reaches without entering `stop` */
function reach<N extends Node<N>>(from: N, region: Set<N>, stop: N): N[] {
  const seen = new Set<N>([from]);
  const work = [from];
  while (work.length) {
    const b = work.pop()!;
    for (const s of b.succs) if (region.has(s) && s !== stop && !seen.has(s)) (seen.add(s), work.push(s));
  }
  return [...seen];
}

/** the next split of a region: the entry it keeps is the one for which splitting copies the fewest blocks; the entry it
 * splits off is the one with the smallest copy */
function nextSplit<N extends Node<N>>(region: Region<N>): { split: N; copy: N[] } {
  let best: { split: N; copy: N[] } | null = null;
  let bestCost = Infinity;
  for (const keep of region.entries) {
    let cost = 0;
    let small: { split: N; copy: N[] } | null = null;
    for (const e of region.entries) {
      if (e === keep) continue;
      const copy = reach(e, region.blocks, keep);
      cost += copy.length;
      if (!small || copy.length < small.copy.length) small = { split: e, copy };
    }
    if (cost < bestCost) (bestCost = cost), (best = small);
  }
  return best!;
}

/** how many values the splits copy that make a region reducible, as far as `limit`: they are made on a sketch of it */
function splittingCost(region: Region, limit: number): number {
  type Sketch = { succs: Sketch[]; size: number };
  const of = new Map<AnyBlock, Sketch>([...region.blocks].map(b => [b, { succs: [], size: b.values().length }]));
  for (const [b, s] of of) s.succs = [...new Set(b.succs as AnyBlock[])].filter(t => of.has(t)).map(t => of.get(t)!);
  const root: Sketch = { succs: region.entries.map(e => of.get(e)!), size: 0 }, nodes = [root, ...of.values()];
  for (let cost = 0; ; ) {
    const r = irreducible(nodes, root);
    if (!r || cost > limit) return cost;
    const { split, copy } = nextSplit(r), to = new Map<Sketch, Sketch>(copy.map(n => [n, { succs: [], size: n.size }]));
    for (const [n, c] of to) (c.succs = n.succs.map(s => to.get(s) ?? s)), (cost += n.size);
    for (const n of nodes) if (!r.blocks.has(n)) n.succs = n.succs.map(s => (s === split ? to.get(s)! : s));
    nodes.push(...to.values());
  }
}

/** Make the function's CFG reducible; returns what was done. */
export function makeReducible(fn: AnyFn, opts: ReducibleOptions = {}): ReducibleStats {
  const mode = opts.mode ?? 'auto';
  const maxBlocks = opts.maxBlocks ?? 64;
  const maxValues = opts.maxValues ?? 2000;
  const maxTotal = opts.maxTotal ?? 2 * maxValues;
  const stats: ReducibleStats = { regions: 0, splits: 0, dispatches: 0, copiedBlocks: 0, copiedValues: 0 };
  /** the blocks of regions whose splits are within the budget in all, and the copies made of them */
  const affordable = new Set<AnyBlock>();
  const affords = (region: Region): boolean => {
    if ([...region.blocks].every(b => affordable.has(b))) return true;
    if (splittingCost(region, maxTotal) > maxTotal) return false;
    for (const b of region.blocks) affordable.add(b);
    return true;
  };
  for (let round = 0; ; round++) {
    if (round > 10000) throw new Error(`${fn.name}: making the CFG reducible did not finish`);
    const region = irreducibleRegion(fn);
    if (!region) return stats;
    stats.regions++;
    const { split, copy } = nextSplit(region);
    const values = copy.reduce((n, b) => n + b.values().length, 0);
    if (mode === 'split' || (mode === 'auto' && copy.length <= maxBlocks && values <= maxValues && affords(region))) {
      for (const b of splitEntry(fn, region, split, copy)) affordable.add(b);
      stats.splits++;
      stats.copiedBlocks += copy.length;
      stats.copiedValues += values;
    } else {
      dispatch(fn, region);
      stats.dispatches++;
    }
  }
}

/**
 * Copy `blocks` (those the region's entry `e` reaches before the kept entry), and send the edges from outside the
 * region into e to e's copy. Then repair the values the copies define twice. Returns the copies.
 */
function splitEntry(fn: AnyFn, region: Region, e: AnyBlock, blocks: AnyBlock[]): Set<AnyBlock> {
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
  return copies;
}

/**
 * Route every edge into an entry of the region through a new header: its parameters are a label (the entry's number)
 * and slots for one entry's parameters, whichever it is; its switch goes on to the entry with its arguments. Entries
 * share the slots: with one for each of theirs, an edge into one of 45 handlers would clear the other 44.
 */
function dispatch(fn: AnyFn, region: Region): void {
  const entries = region.entries;
  // where each entry's parameters are: the n-th of a type in the n-th slot of that type
  const types: MidType[] = [];
  const slotsOf = entries.map(e => {
    const free = types.map((_, k) => k);
    return (e.params as AnyValue[]).map(p => {
      const at = free.findIndex(k => types[k] === p.type);
      return at < 0 ? types.push(p.type as MidType) - 1 : free.splice(at, 1)[0];
    });
  });
  const h = fn.addBlock('dispatch', { before: entries[0] });
  const bh = fn.builder(h) as unknown as AnyBuilder;
  const [label, ...slots] = typedParams(bh, h, ['i32', ...types]);
  // the labels and the zeros that slots an entry has no parameter for get, made once in the function's entry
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
      const at = slotsOf[i];
      t.setEdge(k, h.to(labels[i], ...types.map((ty, s) => (at.includes(s) ? x.args[at.indexOf(s)] : zero(ty)))));
    });
  }
  const to = (i: number) => entries[i].to(...slotsOf[i].map(s => slots[s]));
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
