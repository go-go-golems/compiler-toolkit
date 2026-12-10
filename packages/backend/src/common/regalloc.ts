// regalloc.ts — register allocation for a machine IR on tk.frag.edges: iterated register coalescing (George and
// Appel, "Iterated Register Coalescing", TOPLAS 1996; the algorithm as Appel's "Modern Compiler Implementation"
// gives it), target-independent: the target (target.ts) gives the register classes, each value's class, and each
// instruction's constraints as data.
//
// The input is SSA with block parameters. What the allocator colors are *nodes*:
//   - one node per physical register: a value precolored in tk.regs before allocation (a copy into an argument
//     register, a call's result) is that register's node, as are the registers an instruction clobbers;
//   - one node per set of values that must share a register: a value and its tied operand (two-address
//     instructions; tieOperands gives each tied operand a copy of its own first, so the set is that copy and the
//     result), otherwise one value.
// Edges pass arguments to block parameters: each (parameter, argument) pair is a coalescing candidate, and the copies
// that remain are made by the emitter as a parallel copy (edges.ts). Liveness treats an edge's arguments as read at
// the end of the predecessor and the parameters as written together at the start of the successor, which is where
// the emitter puts the copies once critical edges with arguments are split (splitCriticalEdges). An argument without a
// register class (a constant the emitter rematerializes) is no candidate. The function's own parameters (fn.params)
// that are read are written together at the start of the entry block, like its block parameters (a machine IR replaces
// their uses with copies from the argument registers, so for it there are none).
//
// A class may be unlimited (target.ts): its K is infinite, so nothing spills and every move whose ends do not
// interfere is coalesced, and its colors are made as needed. The Wasm emitter (../wasm/locals.ts) allocates Wasm's
// locals so: one class per value type, the function's parameters precolored to their locals.
//
// Spilling rewrites the machine IR: a spilled value is stored to its slot after its definition and reloaded before
// each use, by new values that cannot be spilled again; then allocation starts over. The result is tk.regs set for
// every value with a class, and the number of spill slots.
//
// A value the target can recompute anywhere (target.ts `remat`: a constant, a fixed address) is not stored when it
// spills: each instruction that reads it gets a copy of its own right before it, or takes it into itself (`foldRemat`:
// an address into a load's immediate), and the value goes (Chaitin's rematerialization; LLVM's greedy allocator does
// the same). It needs no slot, and its spill weight is halved, so that under pressure a constant goes before a value
// that would need a store and reloads. Passes before allocation may then keep such values live across a loop (hoisted
// out of it) where registers allow, and the allocator decides: what does not fit is recomputed where it was.
//
// Reloads that a terminator passes to block parameters all live up to it, so a jump with more spilled arguments than
// registers leaves some reload without a color. Such a round relieves the jump instead of failing (`relieve`): the
// parameters those reloads go to are spilled too, and each edge store moves up to its reload. Only rounds that would
// otherwise fail do this, so every function the allocator could allocate before is allocated as it was.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import type { Target } from './target.ts';

type AnyFn = Fn<any>;
type AnyBlock = Block<any>;

/** values made by spill code: their ranges are short and they are never spilled again */
const NO_SPILL = tk.attr('ra.no-spill');
/** the slot a reload made by spill code reads, or a store made by it writes */
const SLOT = tk.attr<{ slot: number; store: boolean }>('ra.slot');

/** t.spill and t.reload, with the slot recorded */
function store(fn: AnyFn, t: Target, at: AnyValue, x: AnyValue, slot: number): AnyValue {
  const st = t.spill(fn.builder(at) as unknown as AnyBuilder, x, slot);
  NO_SPILL.set(st, true);
  SLOT.set(st, { slot, store: true });
  return st;
}
function reload(fn: AnyFn, t: Target, at: AnyValue, slot: number, cls: string): AnyValue {
  const r = t.reload(fn.builder(at) as unknown as AnyBuilder, slot, cls);
  NO_SPILL.set(r, true);
  SLOT.set(r, { slot, store: false });
  return r;
}

/**
 * Give every tied operand a copy of its own, so that the result and the copy can share one register. A commutative
 * instruction first swaps its operands when the tied one is read again later and the other is not (the copy can
 * then be coalesced away), or when both die here and only the tied one is a block parameter.
 */
export function tieOperands(fn: AnyFn, t: Target): void {
  for (const v of fn.values() as AnyValue[]) {
    const info = t.info(v);
    const k = info.tied;
    if (k === undefined) continue;
    if (info.commutative) {
      const a = v.args[k],
        b = v.args[k + 1];
      // tie the operand that dies here; between two that do, not a block parameter (it is better coalesced with the
      // argument its edges pass than with this result)
      const better = (a.uses.length > 1 && b.uses.length === 1) || (a.uses.length === 1 && b.uses.length === 1 && a.kind === 'arg' && b.kind !== 'arg');
      if (a !== b && better && !tk.regs.has(a) && !tk.regs.has(b)) {
        v.setArg(k, b);
        v.setArg(k + 1, a);
      }
    }
    const x = v.args[k];
    const c = t.copy(fn.builder(v) as unknown as AnyBuilder, x);
    if (tk.regs.has(x) && !tk.regs.has(v)) throw new Error(`tied operand ${x.ref} of ${v.ref} is precolored but the result is not`);
    v.setArg(k, c);
  }
}

export interface Allocation {
  /** spill slots used (each one register wide) */
  slots: number;
  /** allocation rounds (1 when nothing spilled) */
  rounds: number;
  /** values spilled over all rounds */
  spilled: number;
  /** moves coalesced in the last round, and moves left */
  coalesced: number;
  moves: number;
  /** values rematerialized instead of spilled, over all rounds (not counted in `spilled`) */
  rematerialized: number;
}

/**
 * whether a spilled node's values are one value the target recomputes (target.ts `remat`). Not one that a terminator
 * passes to a block parameter: its copy would live up to the jump and could not be spilled, and `relieve`, which
 * frees such a jump by spilling the parameters, handles reloads only (a resumable decoder through the structurizer,
 * liblzma's lzma_decode: "no register left for a value that cannot be spilled"). Such a value is spilled as before.
 */
function rematerializable(t: Target, vs: AnyValue[]): boolean {
  const v = vs[0];
  if (vs.length !== 1 || v.kind === 'arg' || tk.regs.has(v) || !t.remat?.(v)) return false;
  return !(v.uses as AnyValue[]).some(u => u.targets && (u.edges as Edge[]).some(e => e.args.includes(v)));
}

/** a new instruction with v's op and attributes (and no operands: what `remat` accepts has none), built at b */
function recompute(b: AnyBuilder, v: AnyValue): AnyValue {
  const names = v.op.attrNames as string[];
  if (!names.length) return (b as any)[v.kind]();
  const attrs: Record<string, unknown> = {};
  for (const n of names) if ((v.attrs as Record<string, unknown>)[n] !== undefined) attrs[n] = (v.attrs as Record<string, unknown>)[n];
  return (b as any)[v.kind](attrs);
}

/**
 * Spill w by rematerializing it: each instruction that reads it from a register takes it into itself (foldRemat) or
 * gets a copy of its own right before it (which cannot be spilled again); w goes when nothing reads it any more.
 */
function rematNode(fn: AnyFn, t: Target, w: AnyValue): void {
  for (const u of [...new Set(w.uses as AnyValue[])]) {
    const at = registerReads(u, w, deadParam);
    if (!at.length) continue;
    if (t.foldRemat?.(u, w)) continue;
    const b = fn.builder(u) as unknown as AnyBuilder;
    const r = t.rematerialize ? t.rematerialize(b, w) : recompute(b, w);
    NO_SPILL.set(r, true);
    for (const i of at) u.setArg(i, r);
  }
  if (!w.uses.length) w.erase();
  else NO_SPILL.set(w, true);
}

/** Allocate registers for one function of a machine IR; sets tk.regs for every value with a register class. */
export function allocate(fn: AnyFn, t: Target): Allocation {
  tieOperands(fn, t);
  let slots = 0;
  let spilled = 0;
  let rematerialized = 0;
  // R7: loop depths once per allocation (spill code adds no blocks and no edges)
  const lp = tk.std.loops(fn);
  for (let round = 1; ; round++) {
    if (round > 50) throw new Error(`${fn.name}: register allocation did not converge`);
    // Parameters read only as arguments of parameters nobody reads (themselves included: a chain or a cycle of them
    // that ends dead, as translation or spilling leaves) are removed. A round sees them as never live: it may give two
    // of one block one register, which the emitters, copying into every parameter that has a use, write twice; and a
    // spilled loop parameter that its back edge passes on unchanged would be spilled again every round.
    pruneParams(fn);
    const r = new Round(fn, t, lp);
    r.run();
    if (!r.spilledNodes.size && !r.stuck.size) {
      r.commit();
      return { slots, rounds: round, spilled, coalesced: r.coalescedMoves.size, moves: r.moves.length, rematerialized };
    }
    // the parameters spilled in this round, so that none is spilled twice
    const params = new Set<AnyValue>();
    if (r.stuck.size) {
      const relief = relieve(fn, t, r, () => slots++, params);
      if (!relief.changes) {
        const n = first(r.stuck);
        throw new Error(`${fn.name}: no register left for a value that cannot be spilled (${r.nodeValues[n].map(v => v.ref).join(', ')})`);
      }
      spilled += relief.spilled;
    }
    for (const n of r.spilledNodes) {
      if (rematerializable(t, r.nodeValues[n])) {
        rematNode(fn, t, r.nodeValues[n][0]);
        rematerialized++;
        continue;
      }
      spillNode(fn, t, r.nodeValues[n], slots++, params);
      spilled += r.nodeValues[n].length;
    }
  }
}

/** a block parameter nobody reads: the allocator and the emitter ignore it and the arguments edges pass it */
export const deadParam = (p: AnyValue): boolean => p.uses.length === 0;

/**
 * The positions in u's arguments where u reads w from a register: every operand of an ordinary instruction; of a
 * terminator, its own operands and the edge arguments of parameters that are read (`dead` says which are not).
 */
export function registerReads(u: AnyValue, w: AnyValue, dead: (p: AnyValue) => boolean = deadParam): number[] {
  const at: number[] = [];
  if (!u.op.terminator) {
    u.args.forEach((a: AnyValue, i: number) => a === w && at.push(i));
    return at;
  }
  const own = (u.own as AnyValue[]).length;
  for (let i = 0; i < own; i++) if (u.args[i] === w) at.push(i);
  let i = own;
  for (const e of u.edges as { block: AnyBlock; args: AnyValue[] }[]) {
    const ps = e.block.params as AnyValue[];
    e.args.forEach((a, j) => a === w && !dead(ps[j]) && at.push(i + j));
    i += e.args.length;
  }
  return at;
}

/** reload w from its slot before each instruction that reads it from a register (other than those in `skip`) */
function reloadUses(fn: AnyFn, t: Target, w: AnyValue, slot: number, cls: string, skip: Set<AnyValue>, dead: (p: AnyValue) => boolean): void {
  for (const u of [...new Set(w.uses as AnyValue[])]) {
    if (skip.has(u)) continue;
    const at = registerReads(u, w, dead);
    if (!at.length) continue;
    const r = reload(fn, t, u, slot, cls);
    for (const i of at) u.setArg(i, r);
  }
}

/**
 * Rewrite a spilled node's values. An ordinary value is stored to its slot after its definition and reloaded before
 * each use. A block parameter lives in its slot instead: every edge into its block stores the argument there, before
 * the predecessor's terminator, and the parameter is left unread. (Reloading the arguments of many spilled parameters
 * before one jump would need them all in registers at once.) `params` holds the parameters spilled in this round
 * already (by `relieve`), which are skipped, as are the parameters it removed.
 */
function spillNode(fn: AnyFn, t: Target, members: AnyValue[], slot: number, params: Set<AnyValue>): void {
  const set = new Set(members);
  const cls = t.classOf(members[0])!;
  for (const w of members) {
    // a parameter `relieve` removed in this round (pruneParams) has nothing left to spill
    if (w.erased) continue;
    if (w.kind === 'arg') {
      if (params.has(w)) continue;
      params.add(w);
      spillParam(fn, t, w, slot, cls);
      continue;
    }
    if (!w.uses.some((u: AnyValue) => !set.has(u) && registerReads(u, w, deadParam).length)) continue;
    const st = store(fn, t, w.next!, w, slot);
    NO_SPILL.set(w, true);
    reloadUses(fn, t, w, slot, cls, new Set([...set, st]), deadParam);
  }
}

/** whether spillParam can take p: no terminator with several targets passes it different arguments */
function paramSpillable(fn: AnyFn, p: AnyValue): boolean {
  const B = p.block!;
  const i = (B.params as AnyValue[]).indexOf(p);
  for (const b of B.preds as AnyBlock[]) {
    const term = b.terminator as AnyValue | null;
    if (!term || !term.targets || (term.targets as AnyBlock[]).length < 2) continue;
    const args = new Set<AnyValue>();
    for (const e of term.edges as { block: AnyBlock; args: AnyValue[] }[]) if (e.block === B && e.args[i] !== p) args.add(e.args[i]);
    if (args.size > 1) return false;
  }
  return true;
}

/** Spill block parameter p: reload it before each use, and store each edge's argument to its slot before the edge's terminator. */
function spillParam(fn: AnyFn, t: Target, p: AnyValue, slot: number, cls: string): void {
  const B = p.block!;
  const i = (B.params as AnyValue[]).indexOf(p);
  const dead = (q: AnyValue) => q === p || deadParam(q);
  reloadUses(fn, t, p, slot, cls, new Set(), dead);
  // R6: only B's predecessors have edges into it
  for (const b of B.preds as AnyBlock[]) {
    const term = b.terminator as AnyValue | null;
    if (!term || !term.targets) continue;
    const stored = new Set<AnyValue>();
    for (const e of term.edges as { block: AnyBlock; args: AnyValue[] }[]) {
      if (e.block !== B) continue;
      const x = e.args[i];
      if (x === p || stored.has(x)) continue;
      stored.add(x);
      if ((term.targets as AnyBlock[]).length > 1 && stored.size > 1)
        throw new Error(`${fn.name}: edges from one terminator pass different arguments to ${p.ref}`);
      store(fn, t, term, x, slot);
    }
  }
}

type Edge = { block: AnyBlock; args: AnyValue[] };

/**
 * A round left nodes that cannot be spilled without a color (`r.stuck`). They are reloads that live up to their
 * block's terminator because it passes them to block parameters: a jump with more spilled arguments than registers.
 * For each such reload v:
 *   - the parameters it goes to are spilled as well (into new slots): each edge into their block stores its argument
 *     to the slot, and they are read from it;
 *   - parameters that no register read depends on any more are removed, with their arguments (`pruneParams`): the
 *     spilled ones, and those that were spilled earlier and are only passed on;
 *   - the stores that write v to a slot move up to just after v, so that v lives only up to them. A store moves only
 *     past values that neither read nor write its slot (the edge's other reloads and stores, which all belong to the
 *     terminator's parallel copy).
 *   - when none of that changed anything, v moves down instead, to just before its first use, past values that do
 *     not write its own slot: a chain of edge stores from slot to slot, each store waiting for a later reload of its
 *     own slot, kept every reload of the chain live at once (a resumable decoder through the structurizer, liblzma's
 *     lzma_decode: CTK-023).
 * The next round then has v's register free for the other arguments. Returns the parameters spilled, and the
 * changes made (parameters spilled or removed, stores moved): none when nothing could be done.
 */
function relieve(fn: AnyFn, t: Target, r: Round, newSlot: () => number, params: Set<AnyValue>): { spilled: number; changes: number } {
  const reloads = r.stuckValues().filter(v => SLOT.get(v)?.store === false);
  let spilled = 0;
  for (const v of reloads) {
    const term = v.block!.terminator as AnyValue | null;
    if (!term || !term.targets) continue;
    const to = new Set<AnyValue>();
    for (const e of term.edges as Edge[])
      (e.block.params as AnyValue[]).forEach((q, j) => {
        if (e.args[j] === v && !deadParam(q) && !params.has(q) && !tk.regs.has(q) && paramSpillable(fn, q)) to.add(q);
      });
    for (const q of to) {
      params.add(q);
      spillParam(fn, t, q, newSlot(), t.classOf(q)!);
      spilled++;
    }
  }
  let done = spilled + pruneParams(fn);
  for (const v of reloads) {
    const blk = v.block!;
    for (const u of [...new Set(v.uses as AnyValue[])]) {
      const s = SLOT.get(u);
      if (!s?.store || u.block !== blk) continue;
      const vals = blk.values() as AnyValue[];
      const a = vals.indexOf(v),
        b = vals.indexOf(u);
      if (b <= a + 1) continue;
      if (vals.slice(a + 1, b).some(x => SLOT.get(x)?.slot === s.slot)) continue;
      u.moveTo(blk, { before: vals[a + 1] });
      done++;
    }
  }
  // When nothing else could be done: a reload whose store could not move up (a value between reads or writes the
  // store's slot: a chain of edge stores, slot to slot, each waiting for its slot's old value to be read) moves down
  // instead, to just before its first use, past values that do not write its own slot.
  for (const v of done ? [] : reloads) {
    const blk = v.block!;
    const vals = blk.values() as AnyValue[];
    const a = vals.indexOf(v);
    const firstUse = Math.min(...(v.uses as AnyValue[]).map(u => (u.block === blk ? vals.indexOf(u) : vals.length)));
    const slot = SLOT.get(v)!.slot;
    let b = a + 1;
    while (b < firstUse && b < vals.length && !(SLOT.get(vals[b])?.store && SLOT.get(vals[b])!.slot === slot)) b++;
    if (b <= a + 1 || b >= vals.length) continue;
    v.moveTo(blk, { before: vals[b] });
    done++;
  }
  return { spilled, changes: done };
}

/**
 * Remove the block parameters that no register read depends on, with the arguments every edge passes them: those
 * read only as edge arguments of such parameters (themselves included). A spilled parameter is one once its uses are
 * reloads; it lives in its slot, which the edges' stores write. Returns how many were removed.
 */
function pruneParams(fn: AnyFn): number {
  const all: AnyValue[] = [];
  for (const b of fn.blocks) if (b !== fn.entry) all.push(...(b.params as AnyValue[]));
  if (!all.length) return 0;
  // live: read by an instruction or as a terminator's own operand, or passed on an edge to a live parameter. A
  // worklist from the parameters read directly, backwards along the edges into their blocks.
  const live = new Set<AnyValue>();
  const work: AnyValue[] = [];
  const isParam = new Set(all);
  for (const p of all)
    if ((p.uses as AnyValue[]).some(u => !u.op.terminator || (u.own as AnyValue[]).includes(p))) {
      live.add(p);
      work.push(p);
    }
  while (work.length) {
    const q = work.pop()!;
    const B = q.block!;
    const j = (B.params as AnyValue[]).indexOf(q);
    for (const pb of B.preds as AnyBlock[]) {
      const term = pb.terminator as AnyValue | null;
      if (!term || !term.targets) continue;
      for (const e of term.edges as Edge[]) {
        const a = e.block === B ? e.args[j] : undefined;
        if (a && isParam.has(a) && !live.has(a)) {
          live.add(a);
          work.push(a);
        }
      }
    }
  }
  const dead = new Set(all.filter(p => !live.has(p)));
  if (!dead.size) return 0;
  const blocks = new Set<AnyBlock>();
  for (const p of dead) for (const pb of p.block!.preds as AnyBlock[]) blocks.add(pb);
  for (const b of blocks) {
    const term = b.terminator as AnyValue | null;
    if (!term || !term.targets) continue;
    (term.edges as Edge[]).forEach((e, k) => {
      const ps = e.block.params as AnyValue[];
      if (ps.some(q => dead.has(q))) term.setEdge(k, { block: e.block, args: e.args.filter((_, j) => !dead.has(ps[j])) });
    });
  }
  for (const p of dead) p.erase();
  return dead.size;
}

interface Instr {
  v: AnyValue;
  defs: number[];
  uses: number[];
  clobbers: number[];
  early: boolean;
  copy: boolean;
}
interface BlockInfo {
  blk: AnyBlock;
  params: number[];
  instrs: Instr[];
  /** per successor edge: the target's index and the (parameter, argument) node pairs */
  edges: { to: number; pairs: [number, number][] }[];
  depth: number;
}

/** One round of iterated register coalescing over a function. */
class Round {
  declare fn: AnyFn;
  declare t: Target;
  // nodes
  declare regs: string[];
  declare regIndex: Map<string, number>;
  declare P: number;
  declare nodeClass: string[];
  declare nodeValues: AnyValue[][];
  declare nodeOfValue: Map<AnyValue, number>;
  declare K: Map<string, number>;
  declare blocks: BlockInfo[];
  // the interference graph
  /** whether node n interferes with precoloured register r: preAdj[n * P + r] (the edges between two other nodes are
   * their adjacency lists; there is no set of pairs, whose keys u·2^21 + v were not small integers: a heap number per
   * edge, made again at every call that clobbers the registers again) */
  declare preAdj: Uint8Array;
  declare adjList: Set<number>[];
  declare degree: number[];
  declare cost: number[];
  declare noSpill: boolean[];
  /** nodes the target can recompute instead of spilling (rematerializable): half the spill weight */
  declare remat: boolean[];
  // moves
  declare moves: [number, number][];
  declare moveList: Set<number>[];
  declare worklistMoves: Fifo;
  declare activeMoves: Set<number>;
  declare coalescedMoves: Set<number>;
  declare constrainedMoves: Set<number>;
  declare frozenMoves: Set<number>;
  // node sets
  declare simplifyWorklist: Fifo;
  declare freezeWorklist: Fifo;
  declare spillWorklist: Fifo;
  /** the spill worklist's nodes by spill score (R5), see selectSpill */
  declare spillHeap: SpillHeap;
  declare spilledNodes: Set<number>;
  /** nodes that cannot be spilled and got no color (allocate relieves them, see relieve) */
  declare stuck: Set<number>;
  declare coalescedNodes: Set<number>;
  declare coloredNodes: Set<number>;
  declare selectStack: number[];
  declare onStack: Set<number>;
  declare alias: number[];
  declare color: (string | null)[];

  constructor(fn: AnyFn, t: Target, lp: { depthOf(b: AnyBlock): number }) {
    this.fn = fn;
    this.t = t;
    this.regs = t.classes.flatMap(c => [...c.regs]);
    this.regIndex = new Map(this.regs.map((r, i) => [r, i]));
    this.P = this.regs.length;
    this.K = new Map(t.classes.map(c => [c.name, c.unlimited ? Infinity : c.regs.length]));
    this.nodeClass = this.regs.map(r => t.classOfReg(r));
    this.nodeValues = this.regs.map(() => []);
    this.nodeOfValue = new Map();
    this.color = this.regs.map(r => r);
    this.buildNodes();
    this.remat = this.nodeValues.map((vs, n) => !this.isPre(n) && rematerializable(t, vs));
    this.buildInstrs(lp);
  }

  isPre(n: number): boolean {
    return n < this.P;
  }
  k(n: number): number {
    return this.K.get(this.nodeClass[n])!;
  }

  /** nodes: physical registers, then one per set of values tied together */
  buildNodes(): void {
    const parent = new Map<AnyValue, AnyValue>();
    const find = (v: AnyValue): AnyValue => {
      let r = v;
      while (parent.has(r)) r = parent.get(r)!;
      return r;
    };
    const all = [...(this.fn.params as AnyValue[]).filter(p => p.uses.length), ...(this.fn.values() as AnyValue[])];
    for (const v of all) {
      const k = this.t.info(v).tied;
      if (k === undefined) continue;
      const a = find(v),
        b = find(v.args[k]);
      if (a !== b) parent.set(b, a);
    }
    const setNode = new Map<AnyValue, number>();
    // a set is precolored if a member is
    const pre = new Map<AnyValue, string>();
    for (const v of all) {
      const r = tk.regs.get(v);
      if (r === undefined || this.t.classOf(v) === null) continue;
      const root = find(v);
      const old = pre.get(root);
      if (old !== undefined && old !== r) throw new Error(`${this.fn.name}: ${v.ref} is tied to ${old} and ${r}`);
      pre.set(root, r);
    }
    this.noSpill = this.regs.map(() => true);
    for (const v of all) {
      const cls = this.t.classOf(v);
      if (cls === null) continue;
      const root = find(v);
      let n = setNode.get(root);
      if (n === undefined) {
        const r = pre.get(root);
        if (r !== undefined) {
          n = this.regIndex.get(r);
          if (n === undefined) throw new Error(`${this.fn.name}: ${v.ref} is precolored to ${r}, not an allocatable register`);
        } else {
          n = this.nodeClass.length;
          this.nodeClass.push(cls);
          this.nodeValues.push([]);
          this.color.push(null);
          this.noSpill.push(false);
        }
        setNode.set(root, n);
      }
      this.nodeOfValue.set(v, n);
      if (!this.isPre(n)) {
        this.nodeValues[n].push(v);
        if (NO_SPILL.has(v)) this.noSpill[n] = true;
      }
    }
  }

  node(v: AnyValue): number {
    const n = this.nodeOfValue.get(v);
    if (n === undefined) throw new Error(`${this.fn.name}: ${v.ref} (${v.kind}) has no register class but is used as a register`);
    return n;
  }

  buildInstrs(lp: { depthOf(b: AnyBlock): number }): void {
    const index = new Map(this.fn.blocks.map((b, i) => [b, i]));
    this.blocks = this.fn.blocks.map(blk => {
      const own = (blk === this.fn.entry ? [...(this.fn.params as AnyValue[]), ...(blk.params as AnyValue[])] : (blk.params as AnyValue[])) as AnyValue[];
      const params = own.filter(p => !deadParam(p) && this.t.classOf(p) !== null).map(p => this.node(p));
      const instrs: Instr[] = [];
      const edges: BlockInfo['edges'] = [];
      for (const v of blk.values() as AnyValue[]) {
        if (v.kind === 'arg') continue;
        const info = this.t.info(v);
        const cls = this.t.classOf(v);
        const uses = this.t.regArgs(v).map(a => this.node(a));
        const clobbers: number[] = [];
        for (const r of info.clobbers ?? []) {
          const n = this.regIndex.get(r);
          if (n !== undefined) clobbers.push(n);
        }
        instrs.push({ v, defs: cls === null ? [] : [this.node(v)], uses, clobbers, early: !!info.early, copy: !!info.copy });
        if (v.op.terminator)
          for (const e of v.edges as { block: AnyBlock; args: AnyValue[] }[]) {
            const to = index.get(e.block)!;
            const ps = e.block.params as AnyValue[];
            const pairs: [number, number][] = [];
            e.args.forEach((a, i) => deadParam(ps[i]) || this.t.classOf(a) === null || pairs.push([this.node(ps[i]), this.node(a)]));
            edges.push({ to, pairs });
          }
      }
      return { blk, params, instrs, edges, depth: lp.depthOf(blk) };
    });
  }

  /** live-out sets of the blocks, by iteration to a fixpoint */
  liveness(): Set<number>[] {
    const nb = this.blocks.length;
    const use: Set<number>[] = [];
    const def: Set<number>[] = [];
    for (const b of this.blocks) {
      const u = new Set<number>(),
        d = new Set<number>();
      for (let i = b.instrs.length - 1; i >= 0; i--) {
        const ins = b.instrs[i];
        for (const x of ins.defs) (u.delete(x), d.add(x));
        for (const x of ins.clobbers) (u.delete(x), d.add(x));
        for (const x of ins.uses) u.add(x);
      }
      for (const p of b.params) (u.delete(p), d.add(p));
      use.push(u);
      def.push(d);
    }
    const liveIn: Set<number>[] = this.blocks.map(() => new Set());
    const liveOut: Set<number>[] = this.blocks.map(() => new Set());
    const { postorder } = tk.std.depthFirst(this.fn);
    const index = new Map(this.fn.blocks.map((b, i) => [b, i]));
    const order = postorder.map(b => index.get(b)!);
    const seen = new Set(order);
    for (let i = 0; i < nb; i++) if (!seen.has(i)) order.push(i);
    for (let changed = true; changed; ) {
      changed = false;
      for (const i of order) {
        const out = liveOut[i];
        const before = out.size;
        for (const e of this.blocks[i].edges) {
          for (const x of liveIn[e.to]) out.add(x);
          for (const [, a] of e.pairs) out.add(a);
        }
        const inn = liveIn[i];
        const sizeIn = inn.size;
        for (const x of use[i]) inn.add(x);
        for (const x of out) if (!def[i].has(x)) inn.add(x);
        if (out.size !== before || inn.size !== sizeIn) changed = true;
      }
    }
    return liveOut;
  }

  /** whether u and v interfere (two precoloured registers always do) */
  adjacentTo(u: number, v: number): boolean {
    if (this.isPre(u)) return this.isPre(v) || this.preAdj[v * this.P + u] === 1;
    if (this.isPre(v)) return this.preAdj[u * this.P + v] === 1;
    return this.adjList[u].has(v);
  }
  addEdge(u: number, v: number): void {
    if (u === v || this.nodeClass[u] !== this.nodeClass[v] || this.adjacentTo(u, v)) return;
    if (this.isPre(u)) this.preAdj[v * this.P + u] = 1;
    else if (this.isPre(v)) this.preAdj[u * this.P + v] = 1;
    if (!this.isPre(u)) {
      this.adjList[u].add(v);
      this.degree[u]++;
    }
    if (!this.isPre(v)) {
      this.adjList[v].add(u);
      this.degree[v]++;
    }
  }

  build(): void {
    const N = this.nodeClass.length;
    this.preAdj = new Uint8Array(N * this.P);
    this.adjList = Array.from({ length: N }, () => new Set());
    this.degree = Array.from({ length: N }, (_, i) => (i < this.P ? Infinity : 0));
    this.cost = new Array(N).fill(0);
    this.moves = [];
    this.moveList = Array.from({ length: N }, () => new Set());
    const addMove = (d: number, s: number) => {
      if (d === s || this.nodeClass[d] !== this.nodeClass[s]) return;
      const m = this.moves.length;
      this.moves.push([d, s]);
      this.moveList[d].add(m);
      this.moveList[s].add(m);
    };
    const liveOut = this.liveness();
    this.blocks.forEach((b, bi) => {
      const w = 10 ** Math.min(b.depth, 6);
      const live = new Set(liveOut[bi]);
      for (const e of b.edges)
        for (const [p, a] of e.pairs) {
          addMove(p, a);
          this.cost[a] += w;
        }
      for (let i = b.instrs.length - 1; i >= 0; i--) {
        const ins = b.instrs[i];
        if (ins.copy && ins.defs.length && ins.uses.length) {
          live.delete(ins.uses[0]);
          addMove(ins.defs[0], ins.uses[0]);
        }
        const D = ins.defs.concat(ins.clobbers);
        for (const d of D) for (const l of live) this.addEdge(d, l);
        if (ins.early) for (const d of D) for (const u of ins.uses) if (!this.isPre(u) || !this.isPre(d)) this.addEdge(d, u);
        // the results of one instruction are written together
        for (const d of ins.defs) for (const c of ins.clobbers) this.addEdge(d, c);
        for (const d of D) live.delete(d);
        for (const u of ins.uses) live.add(u);
        for (const x of ins.defs) this.cost[x] += w;
        for (const x of ins.uses) this.cost[x] += w;
      }
      for (const p of b.params) {
        for (const l of live) this.addEdge(p, l);
        this.cost[p] += w;
      }
      for (const p of b.params) live.delete(p);
    });
  }

  run(): void {
    this.build();
    const N = this.nodeClass.length;
    this.worklistMoves = new Fifo(this.moves.length);
    for (let i = 0; i < this.moves.length; i++) this.worklistMoves.add(i);
    this.activeMoves = new Set();
    this.coalescedMoves = new Set();
    this.constrainedMoves = new Set();
    this.frozenMoves = new Set();
    this.simplifyWorklist = new Fifo(N);
    this.freezeWorklist = new Fifo(N);
    this.spillWorklist = new Fifo(N);
    this.spillHeap = new SpillHeap();
    this.spilledNodes = new Set();
    this.stuck = new Set();
    this.coalescedNodes = new Set();
    this.coloredNodes = new Set();
    this.selectStack = [];
    this.onStack = new Set();
    this.alias = Array.from({ length: N }, (_, i) => i);
    // makeWorklist
    for (let n = this.P; n < N; n++) {
      if (!this.nodeValues[n].length) continue;
      if (this.degree[n] >= this.k(n)) this.spillAdd(n);
      else if (this.moveRelated(n)) this.freezeWorklist.add(n);
      else this.simplifyWorklist.add(n);
    }
    for (;;) {
      if (this.simplifyWorklist.size) this.simplify();
      else if (this.worklistMoves.size) this.coalesce();
      else if (this.freezeWorklist.size) this.freeze();
      else if (this.spillWorklist.size) this.selectSpill();
      else break;
    }
    this.assignColors();
  }

  adjacent(n: number): number[] {
    const out: number[] = [];
    for (const m of this.adjList[n]) if (!this.onStack.has(m) && !this.coalescedNodes.has(m)) out.push(m);
    return out;
  }
  nodeMoves(n: number): number[] {
    const out: number[] = [];
    for (const m of this.moveList[n]) if (this.activeMoves.has(m) || this.worklistMoves.has(m)) out.push(m);
    return out;
  }
  moveRelated(n: number): boolean {
    for (const m of this.moveList[n]) if (this.activeMoves.has(m) || this.worklistMoves.has(m)) return true;
    return false;
  }

  simplify(): void {
    const n = this.simplifyWorklist.first();
    this.simplifyWorklist.delete(n);
    this.selectStack.push(n);
    this.onStack.add(n);
    for (const m of this.adjacent(n)) this.decrementDegree(m);
  }
  decrementDegree(m: number): void {
    if (this.isPre(m)) return;
    const d = this.degree[m]--;
    if (d === this.k(m)) {
      // R1: the moves of m and of its neighbours that are not precoloured. A precoloured register's moves are with
      // nodes whose own entries enable them (George's test looks at the other end's neighbours); its list holds every
      // copy into or out of that register in the function, and walking it at every drop below K was quadratic.
      this.enableMovesOf(m);
      for (const a of this.adjList[m]) if (!this.isPre(a) && !this.onStack.has(a) && !this.coalescedNodes.has(a)) this.enableMovesOf(a);
      this.spillWorklist.delete(m);
      if (this.moveRelated(m)) this.freezeWorklist.add(m);
      else this.simplifyWorklist.add(m);
    }
  }
  enableMovesOf(n: number): void {
    for (const m of this.moveList[n])
      if (this.activeMoves.has(m)) {
        this.activeMoves.delete(m);
        this.worklistMoves.add(m);
      }
  }
  /** the node n was coalesced into, the path compressed (R4) */
  getAlias(n: number): number {
    let r = n;
    while (this.coalescedNodes.has(r)) r = this.alias[r];
    while (n !== r) {
      const next = this.alias[n];
      this.alias[n] = r;
      n = next;
    }
    return r;
  }
  addWorkList(u: number): void {
    if (!this.isPre(u) && !this.moveRelated(u) && this.degree[u] < this.k(u)) {
      this.freezeWorklist.delete(u);
      this.simplifyWorklist.add(u);
    }
  }
  ok(t: number, r: number): boolean {
    return this.degree[t] < this.k(t) || this.isPre(t) || this.adjacentTo(t, r);
  }
  /** George's test for a precoloured u: every neighbour of v is of low degree, precoloured or a neighbour of u */
  george(u: number, v: number): boolean {
    for (const t of this.adjList[v]) if (!this.onStack.has(t) && !this.coalescedNodes.has(t) && !this.ok(t, u)) return false;
    return true;
  }
  /** Briggs's test: fewer than K neighbours of u and v together are of significant degree (each counted once) */
  briggs(u: number, v: number): boolean {
    const kk = this.k(u);
    let k = 0;
    for (const t of this.adjList[u])
      if (!this.onStack.has(t) && !this.coalescedNodes.has(t) && this.degree[t] >= this.k(t) && ++k >= kk) return false;
    const au = this.adjList[u];
    for (const t of this.adjList[v])
      if (!au.has(t) && !this.onStack.has(t) && !this.coalescedNodes.has(t) && this.degree[t] >= this.k(t) && ++k >= kk) return false;
    return true;
  }
  coalesce(): void {
    const m = this.worklistMoves.first();
    this.worklistMoves.delete(m);
    const x = this.getAlias(this.moves[m][0]),
      y = this.getAlias(this.moves[m][1]);
    // the node kept is the precolored one; in an unlimited class (where every move coalesces and merged nodes merge
    // again) otherwise the one with more neighbours, so each merge moves the smaller adjacency
    const [u, v] = this.isPre(y) || (!this.isPre(x) && this.k(x) === Infinity && this.adjList[y].size > this.adjList[x].size) ? [y, x] : [x, y];
    if (u === v) {
      this.coalescedMoves.add(m);
      this.addWorkList(u);
    } else if (this.isPre(v) || this.adjacentTo(u, v)) {
      this.constrainedMoves.add(m);
      this.addWorkList(u);
      this.addWorkList(v);
    } else if (
      // an unlimited class coalesces every move whose ends do not interfere (both tests always pass; skipping them
      // saves building neighbour sets of thousands for every move of a large function)
      this.k(u) === Infinity ||
      (this.isPre(u) && this.george(u, v)) ||
      (!this.isPre(u) && this.briggs(u, v))
    ) {
      this.coalescedMoves.add(m);
      this.combine(u, v);
      this.addWorkList(u);
    } else this.activeMoves.add(m);
  }
  combine(u: number, v: number): void {
    if (this.freezeWorklist.has(v)) this.freezeWorklist.delete(v);
    else this.spillWorklist.delete(v);
    this.coalescedNodes.add(v);
    this.alias[v] = u;
    for (const m of this.moveList[v]) this.moveList[u].add(m);
    this.noSpill[u] = this.noSpill[u] && this.noSpill[v];
    this.remat[u] = this.remat[u] && this.remat[v];
    this.cost[u] += this.cost[v];
    this.enableMovesOf(v);
    for (const t of this.adjacent(v)) {
      this.addEdge(t, u);
      this.decrementDegree(t);
      this.adjList[t].delete(v);
      // t's degree may have grown (an edge to u it did not have, then one less to v: the same), never its score
      // down otherwise; u's below
    }
    // u's score may have dropped (more neighbours, noSpill or remat cleared): a fresh entry
    if (this.spillWorklist.has(u)) this.spillHeap.push(u, this.spillScore(u), this.spillWorklist.stamp[u]);
    // v is gone. Its edges now end at u, except those to nodes already on the select stack, which keep v in their
    // adjacency (their colors are chosen after u's and look v up through its alias). Every adjacency query names
    // representatives, so v's own adjacency goes: the graph keeps the size of what is left. (With an unlimited class
    // every move coalesces, and each merge would otherwise copy the merged node's edges once more: QuickJS's
    // JS_CallInternal passed the 2^24 entries a Set can hold, then the heap.)
    this.adjList[v] = new Set();
    if (!this.isPre(u) && this.degree[u] >= this.k(u) && this.freezeWorklist.has(u)) {
      this.freezeWorklist.delete(u);
      this.spillAdd(u);
    }
  }
  freeze(): void {
    const u = this.freezeWorklist.first();
    this.freezeWorklist.delete(u);
    this.simplifyWorklist.add(u);
    this.freezeMoves(u);
  }
  freezeMoves(u: number): void {
    for (const m of this.nodeMoves(u)) {
      const [x, y] = this.moves[m];
      const v = this.getAlias(y) === this.getAlias(u) ? this.getAlias(x) : this.getAlias(y);
      this.activeMoves.delete(m);
      this.frozenMoves.add(m);
      if (!this.isPre(v) && !this.moveRelated(v) && this.degree[v] < this.k(v)) {
        this.freezeWorklist.delete(v);
        this.simplifyWorklist.add(v);
      }
    }
  }
  spillAdd(n: number): void {
    this.spillWorklist.add(n);
    this.spillHeap.push(n, this.spillScore(n), this.spillWorklist.stamp[n]);
  }
  spillScore(n: number): number {
    return this.noSpill[n] ? Infinity : ((this.remat[n] ? 0.5 : 1) * this.cost[n]) / Math.max(1, this.degree[n]);
  }
  /**
   * The node of least spill score, the first added among equals (R5: a heap, not a scan of the worklist per pick). An
   * entry is (score, the node's insertion stamp in the worklist); one whose node left or re-entered the worklist since
   * is dropped, one whose score rose since is pushed again with the new score. A score that drops (in combine) gets a
   * fresh entry at once, so the least entry whose score is current is the least node.
   */
  selectSpill(): void {
    let best = -1;
    for (;;) {
      const [n, score, stamp] = this.spillHeap.pop();
      if (this.spillWorklist.stamp[n] !== stamp) continue;
      const now = this.spillScore(n);
      if (now !== score) {
        this.spillHeap.push(n, now, stamp);
        continue;
      }
      best = n;
      break;
    }
    this.spillWorklist.delete(best);
    this.simplifyWorklist.add(best);
    this.freezeMoves(best);
  }
  assignColors(): void {
    while (this.selectStack.length) {
      const n = this.selectStack.pop()!;
      this.onStack.delete(n);
      const cls = this.t.classes.find(c => c.name === this.nodeClass[n])!;
      if (cls.unlimited) {
        this.colorUnlimited(n, cls.name, cls.regs);
        continue;
      }
      const okColors = new Set(cls.regs);
      for (const w of this.adjList[n]) {
        const a = this.getAlias(w);
        if (this.isPre(a) || this.coloredNodes.has(a)) okColors.delete(this.color[a]!);
      }
      if (!okColors.size) {
        (this.noSpill[n] ? this.stuck : this.spilledNodes).add(n);
        continue;
      }
      // biased: a color a move partner already has, else the class's first
      let pick: string | null = null;
      for (const m of this.moveList[n]) {
        const [x, y] = this.moves[m];
        const o = this.getAlias(this.getAlias(x) === n ? y : x);
        const c = this.isPre(o) || this.coloredNodes.has(o) ? this.color[o] : null;
        if (c !== null && okColors.has(c)) {
          pick = c;
          break;
        }
      }
      this.coloredNodes.add(n);
      this.color[n] = pick ?? first(okColors);
    }
    for (const n of this.coalescedNodes) this.color[n] = this.color[this.getAlias(n)];
  }

  /**
   * A color of an unlimited class: a move partner's (biased), else the first of its registers, else the first made
   * color (`<class>.<n>`), that no neighbor has.
   */
  colorUnlimited(n: number, name: string, regs: readonly string[]): void {
    const taken = new Set<string>();
    for (const w of this.adjList[n]) {
      const a = this.getAlias(w);
      if (this.isPre(a) || this.coloredNodes.has(a)) taken.add(this.color[a]!);
    }
    let pick: string | null = null;
    for (const m of this.moveList[n]) {
      const [x, y] = this.moves[m];
      const o = this.getAlias(this.getAlias(x) === n ? y : x);
      const c = this.isPre(o) || this.coloredNodes.has(o) ? this.color[o] : null;
      if (c !== null && !taken.has(c)) {
        pick = c;
        break;
      }
    }
    pick ??= regs.find(r => !taken.has(r)) ?? null;
    for (let k = 0; pick === null; k++) if (!taken.has(`${name}.${k}`)) pick = `${name}.${k}`;
    this.coloredNodes.add(n);
    this.color[n] = pick;
  }

  /** the values of the stuck nodes and of the nodes coalesced into them */
  stuckValues(): AnyValue[] {
    const out: AnyValue[] = [];
    for (const [v, m] of this.nodeOfValue) if (!this.isPre(m) && this.stuck.has(this.getAlias(m))) out.push(v);
    return out;
  }

  /** write the colors to tk.regs */
  commit(): void {
    for (const [v, n] of this.nodeOfValue) {
      const c = this.color[n];
      if (c === null) throw new Error(`${this.fn.name}: ${v.ref} got no register`);
      tk.regs.set(v, c);
    }
  }
}

/**
 * A set of small integers that iterates in insertion order, as a Set does, and finds its first element in amortized
 * constant time (R3): a Set whose front entries are deleted again and again (a worklist) skips their holes at every
 * `first`, quadratic in a large function. Entries live in a queue with the stamp of their insertion; a deleted or
 * re-added entry's old place no longer matches its stamp and is skipped once.
 */
/** a binary min-heap of (score, stamp, node), ordered by score, then stamp */
class SpillHeap {
  declare score: number[];
  declare stamp: number[];
  declare node: number[];
  constructor() {
    this.score = [];
    this.stamp = [];
    this.node = [];
  }
  less(i: number, j: number): boolean {
    return this.score[i] < this.score[j] || (this.score[i] === this.score[j] && this.stamp[i] < this.stamp[j]);
  }
  swap(i: number, j: number): void {
    const s = this.score[i],
      t = this.stamp[i],
      n = this.node[i];
    this.score[i] = this.score[j];
    this.stamp[i] = this.stamp[j];
    this.node[i] = this.node[j];
    this.score[j] = s;
    this.stamp[j] = t;
    this.node[j] = n;
  }
  push(n: number, score: number, stamp: number): void {
    this.score.push(score);
    this.stamp.push(stamp);
    this.node.push(n);
    for (let i = this.node.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): [number, number, number] {
    if (!this.node.length) throw new Error('empty heap');
    const top: [number, number, number] = [this.node[0], this.score[0], this.stamp[0]];
    const last = this.node.length - 1;
    this.swap(0, last);
    this.score.pop();
    this.stamp.pop();
    this.node.pop();
    for (let i = 0; ; ) {
      const l = 2 * i + 1,
        r = l + 1;
      let m = i;
      if (l < last && this.less(l, m)) m = l;
      if (r < last && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
    return top;
  }
}

class Fifo {
  declare stamp: Int32Array;
  declare q: number[];
  declare at: number[];
  declare head: number;
  declare next: number;
  declare size: number;
  constructor(n: number) {
    this.stamp = new Int32Array(n).fill(-1);
    this.q = [];
    this.at = [];
    this.head = 0;
    this.next = 0;
    this.size = 0;
  }
  has(x: number): boolean {
    return this.stamp[x] >= 0;
  }
  add(x: number): void {
    if (this.stamp[x] >= 0) return;
    this.stamp[x] = this.next;
    this.q.push(x);
    this.at.push(this.next++);
    this.size++;
  }
  delete(x: number): boolean {
    if (this.stamp[x] < 0) return false;
    this.stamp[x] = -1;
    this.size--;
    return true;
  }
  first(): number {
    while (this.head < this.q.length && this.stamp[this.q[this.head]] !== this.at[this.head]) this.head++;
    if (this.head >= this.q.length) throw new Error('empty set');
    if (this.head > 4096 && this.head * 2 > this.q.length) {
      this.q.splice(0, this.head);
      this.at.splice(0, this.head);
      this.head = 0;
    }
    return this.q[this.head];
  }
  *[Symbol.iterator](): IterableIterator<number> {
    if (this.q.length - this.head > 2 * this.size + 4096) {
      const q: number[] = [],
        at: number[] = [];
      for (let i = this.head; i < this.q.length; i++) if (this.stamp[this.q[i]] === this.at[i]) (q.push(this.q[i]), at.push(this.at[i]));
      this.q = q;
      this.at = at;
      this.head = 0;
    }
    for (let i = this.head; i < this.q.length; i++) if (this.stamp[this.q[i]] === this.at[i]) yield this.q[i];
  }
}

function first<T>(s: Set<T>): T {
  for (const x of s) return x;
  throw new Error('empty set');
}
