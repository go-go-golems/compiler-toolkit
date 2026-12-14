// opt/util.ts — what the optimizer's passes share: constants, copying a value, edges and predecessors, and the
// cleanup of a function's control flow after a pass changed it (blocks nothing reaches, block parameters every edge
// gives the same value, blocks a jump alone reaches, blocks that only forward a jump).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { ARG_TYPE, accessWidth } from '../ir.ts';
import { LOADS, STORES } from '../opcodes.ts';
import type { GlobalEscapes } from './alias.ts';

export type V = AnyValue;
export type AnyBlock = Block<any>;
export type AnyFn = Fn<any>;
export interface EdgeOf {
  block: AnyBlock;
  args: V[];
}

export const CONSTS: ReadonlySet<string> = new Set(['i32.const', 'i64.const', 'f32.const', 'f64.const']);
export const isConst = (v: V): boolean => CONSTS.has(v.kind);
/** an i32 constant's value, or null */
export const i32Of = (v: V): number | null => (v.kind === 'i32.const' ? (v.attrs.value as number) : null);
/** an i64 constant's value, or null */
export const i64Of = (v: V): bigint | null => (v.kind === 'i64.const' ? BigInt(v.attrs.value as bigint) : null);
/** an integer constant's value as a BigInt (i32 sign-extended), or null */
export const intOf = (v: V): bigint | null => (v.kind === 'i32.const' ? BigInt(v.attrs.value as number) : i64Of(v));
/** a constant's run-time value (bits for floats), as the evals take it */
export const constValue = (v: V): unknown => (v.kind === 'i32.const' || v.kind === 'i64.const' ? v.attrs.value : v.attrs.bits);

/** a constant of type t with the run-time value r (an eval's result), or null for a type without one */
export function makeConst(b: AnyBuilder, t: string, r: unknown): V | null {
  switch (t) {
    case 'i32':
      return b['i32.const']((r as number) | 0);
    case 'i64':
      return b['i64.const'](BigInt.asIntN(64, r as bigint));
    case 'f32':
      return b['f32.const']((r as number) >>> 0);
    case 'f64':
      return b['f64.const'](BigInt.asUintN(64, r as bigint));
  }
  return null;
}
/** an integer constant of width w ('i32' or 'i64') */
export const intConst = (b: AnyBuilder, w: string, n: number | bigint): V =>
  w === 'i32' ? b['i32.const'](Number(BigInt.asIntN(32, BigInt(n)))) : b['i64.const'](BigInt.asIntN(64, BigInt(n)));

/** the attributes of v that are set */
export function attrsOf(v: V): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const n of v.op.attrNames as string[]) if ((v.attrs as Record<string, unknown>)[n] !== undefined) out[n] = (v.attrs as Record<string, unknown>)[n];
  return out;
}
/** a copy of v (not a terminator) made with b, its operands mapped */
export function copyValue(b: AnyBuilder, v: V, map: (x: V) => V, attrs: Record<string, unknown> = attrsOf(v)): V {
  const args = (v.args as V[]).map(map);
  return Object.keys(attrs).length ? (b as any)[v.kind](...args, attrs) : (b as any)[v.kind](...args);
}

/**
 * A copy of terminator t made with b: its edges go to `target(block)` with their arguments mapped; a `ret` becomes what
 * `ret` makes of its mapped operands (by default a `ret` of them).
 */
export function copyTerminator(b: AnyBuilder, t: V, target: (blk: AnyBlock) => AnyBlock, map: (x: V) => V, ret?: (args: V[]) => void): void {
  const edges = edgesOf(t).map(e => target(e.block).to(...e.args.map(map)));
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
      if (ret) ret((t.args as V[]).map(map));
      else b.ret(...(t.args as V[]).map(map));
      break;
    case 'unreachable':
      (b as any).unreachable();
      break;
    case 'trap':
      b.trap();
      break;
    default:
      throw new Error(`no copy for terminator ${t.kind}`);
  }
}

/** a terminator's edges */
export const edgesOf = (t: V | null): EdgeOf[] => ((t?.edges as EdgeOf[] | undefined) ?? []);

/** the incoming edges of every block: [terminator, edge index] */
export function incomingEdges(fn: AnyFn): Map<AnyBlock, [V, number][]> {
  const m = new Map<AnyBlock, [V, number][]>();
  for (const b of fn.blocks as AnyBlock[]) m.set(b, []);
  for (const b of fn.blocks as AnyBlock[]) edgesOf(b.terminator as V | null).forEach((e, k) => m.get(e.block)!.push([b.terminator as V, k]));
  return m;
}

/** the blocks the entry reaches, in reverse postorder */
export const reachable = (fn: AnyFn): AnyBlock[] => tk.std.depthFirst(fn).rpo as AnyBlock[];

/** remove the blocks the entry does not reach, and put the others in reverse postorder; whether any went */
export function removeUnreachable(fn: AnyFn): boolean {
  const rpo = reachable(fn);
  if (rpo.length === fn.blocks.length) {
    if (rpo.some((b, i) => fn.blocks[i] !== b)) fn.orderBlocks(rpo);
    return false;
  }
  const seen = new Set(rpo);
  const dead = (fn.blocks as AnyBlock[]).filter(b => !seen.has(b));
  // a value of a dead block may be an operand of another dead block's value only (live blocks are dominated by none)
  fn.removeBlocks(dead);
  fn.orderBlocks(rpo);
  return true;
}

/** replace terminator t by a jump along its edge k */
export function jumpAlong(fn: AnyFn, t: V, k: number): void {
  const e = edgesOf(t)[k]!;
  (fn.builder(t) as unknown as AnyBuilder).jump(e.block.to(...e.args));
  t.erase();
}

/** remove parameter j of block B: every incoming edge drops its argument j, and p's uses read `by` */
export function removeParam(B: AnyBlock, j: number, by: V, inc: [V, number][]): void {
  const p = (B.params as V[])[j]!;
  for (const [t, k] of inc) {
    const args = edgesOf(t)[k]!.args.slice();
    args.splice(j, 1);
    t.setEdge(k, B.to(...args));
  }
  p.replaceUses(by);
  p.erase();
}

/** a value without the refines around it (values.ts: a refine is its operand with facts; a parameter that is a value on
 * some edges and a refine of it on others is the value) */
const unrefined = (v: V): V => {
  while (v.kind === 'refine') v = v.args[0] as V;
  return v;
};

/**
 * Block parameters that do not need to be: a parameter every incoming edge gives the same value (or itself), and the
 * redundant groups of parameters (Braun et al. §3.2: parameters that only pass each other around and one value from
 * outside); two parameters that every edge gives the same value (or each itself); parameters nothing reads but other
 * dead parameters. Returns the number removed.
 */
export function removeRedundantParams(fn: AnyFn): number {
  let removed = 0;
  for (let again = true; again; ) {
    again = false;
    const inc = incomingEdges(fn);
    for (const B of fn.blocks as AnyBlock[]) {
      if (B === fn.entry) continue;
      const edges = inc.get(B)!;
      const ps = B.params as V[];
      for (let j = ps.length - 1; j >= 0; j--) {
        const p = ps[j]!;
        // the one value every edge gives (or the parameter itself); failing that, the one value under refines
        const one = (strip: boolean): V | null => {
          let same: V | null = null;
          for (const [t, k] of edges) {
            const a0 = edgesOf(t)[k]!.args[j]!;
            const a = strip ? unrefined(a0) : a0;
            if (a === p || a === same) continue;
            if (same) return null;
            same = a;
          }
          return same;
        };
        const same = one(false) ?? one(true);
        if (!same) continue;
        removeParam(B, j, same, edges);
        removed++;
        again = true;
      }
      // two parameters every edge gives the same value (or each itself) are one value: by induction over the edges
      // taken, they are equal on every entry (CTK-045: the specializer's copy of a local in a stack slot)
      const qs = B.params as V[];
      if (qs.length < 2 || qs.length > 256 || !edges.length) continue;
      const seen = new Map<string, number>();
      for (let j = 0; j < qs.length; j++) {
        const p = qs[j]!;
        const key = edges.map(([t, k]) => {
          const a = unrefined(edgesOf(t)[k]!.args[j]!);
          return a === p ? 'self' : String(a.id);
        }).join(',');
        const i = seen.get(key);
        if (i === undefined) {
          seen.set(key, j);
          continue;
        }
        removeParam(B, j, qs[i]!, edges);
        removed++;
        again = true;
        break;
      }
    }
  }
  removed += removeDeadParams(fn);
  return removed;
}

/** parameters that only feed other dead parameters (or nothing): removed, with their arguments; the count */
export function removeDeadParams(fn: AnyFn): number {
  // live: read by anything but an edge, or passed to a live parameter
  const param = new Map<V, [AnyBlock, number]>();
  for (const B of fn.blocks as AnyBlock[]) (B.params as V[]).forEach((p, j) => param.set(p, [B, j]));
  if (!param.size) return 0;
  const live = new Set<V>();
  const work: V[] = [];
  const mark = (p: V) => {
    if (!live.has(p)) {
      live.add(p);
      work.push(p);
    }
  };
  // edge arguments by the parameter they feed
  const feeds = new Map<V, V[]>();
  for (const B of fn.blocks as AnyBlock[]) {
    const t = B.terminator as V | null;
    if (!t) continue;
    for (const e of edgesOf(t))
      e.args.forEach((a, j) => {
        if (!param.has(a)) return;
        const q = (e.block.params as V[])[j]!;
        let l = feeds.get(q);
        if (!l) feeds.set(q, (l = []));
        l.push(a);
      });
  }
  for (const [p] of param) {
    for (const u of p.uses as V[]) {
      if (!u.op.terminator) {
        mark(p);
        break;
      }
      // a terminator's own operand (a branch condition, a returned value) reads it
      if ((u.own as V[] | undefined)?.includes(p) || u.kind === 'ret') {
        mark(p);
        break;
      }
    }
  }
  while (work.length) {
    const q = work.pop()!;
    for (const a of feeds.get(q) ?? []) mark(a);
  }
  const dead = [...param.keys()].filter(p => !live.has(p));
  if (!dead.length) return 0;
  const inc = incomingEdges(fn);
  const byBlock = new Map<AnyBlock, number[]>();
  for (const p of dead) {
    const [B, j] = param.get(p)!;
    let l = byBlock.get(B);
    if (!l) byBlock.set(B, (l = []));
    l.push(j);
  }
  for (const [B, js] of byBlock) {
    const drop = new Set(js);
    for (const [t, k] of inc.get(B)!) {
      const e = edgesOf(t)[k]!;
      t.setEdge(k, B.to(...e.args.filter((_, j) => !drop.has(j))));
    }
  }
  fn.eraseAll(dead);
  return dead.length;
}

/**
 * Straighten and thread: a block that jumps to a block only it reaches becomes one block with it; an edge to a block
 * that has no values but its parameters and a jump goes on to that jump's target. Returns whether anything changed.
 */
export function simplifyCfg(fn: AnyFn): boolean {
  let changed = false;
  // forwarding blocks: B(params) { jump C(args) }, the args B's params or values from elsewhere (which dominate B, so
  // they dominate each predecessor of B too)
  const inc = incomingEdges(fn);
  for (const B of fn.blocks as AnyBlock[]) {
    if (B === fn.entry) continue;
    const vs = B.values() as V[];
    const t = vs[vs.length - 1]!;
    if (t.kind !== 'jump' || vs.length !== (B.params as V[]).length + 1) continue;
    const e = edgesOf(t)[0]!;
    if (e.block === B) continue;
    const ps = B.params as V[];
    // a parameter of B must not be used outside B's jump (it is not, once B is skipped, defined there)
    if (ps.some(p => (p.uses as V[]).some(u => u !== t))) continue;
    const into = inc.get(B)!;
    if (!into.length) continue;
    const C = e.block;
    for (const [s, k] of into) {
      const args = edgesOf(s)[k]!.args;
      s.setEdge(k, C.to(...e.args.map(a => (ps.includes(a) ? args[ps.indexOf(a)]! : a))));
      inc.get(C)!.push([s, k]);
    }
    inc.set(B, []);
    inc.set(C, inc.get(C)!.filter(([s]) => s !== t));
    changed = true;
  }
  if (removeUnreachable(fn)) changed = true;
  // straighten
  const count = new Map<AnyBlock, number>();
  for (const B of fn.blocks as AnyBlock[]) for (const e of edgesOf(B.terminator as V | null)) count.set(e.block, (count.get(e.block) ?? 0) + 1);
  const gone = new Set<AnyBlock>();
  for (const B of fn.blocks as AnyBlock[]) {
    if (gone.has(B)) continue;
    for (;;) {
      const t = B.terminator as V | null;
      if (!t || t.kind !== 'jump') break;
      const { block: next, args } = edgesOf(t)[0]!;
      if (next === B || next === fn.entry || count.get(next) !== 1) break;
      const passed = [...args];
      t.erase();
      (next.params as V[]).forEach((p, i) => p.replaceWith(passed[i]!));
      for (const v of next.values() as V[]) v.moveTo(B);
      gone.add(next);
      changed = true;
    }
  }
  if (gone.size) fn.removeBlocks(gone);
  return changed;
}

/** the type of a block parameter */
export const paramType = (p: V): string => ARG_TYPE.get(p) as string;

/** what the source language makes undefined, which some transformations need */
export interface OptOptions {
  /**
   * an access outside every object is undefined behaviour (C), not a trap the program may rely on (Wasm): a load
   * nothing uses may be removed. Without it only loads marked `nontrap` may.
   */
  memoryUB?: boolean;
  /**
   * no object of the program lies below this address (ctk-c: its static data starts at 1024, the stack and the heap
   * above it). An address in an object is then at least this, so `p + x + c` in an object, minus c ≤ this, does not
   * wrap: simplify splits a constant c off an index (`ptr.add(p, x + c)` as `ptr.add(ptr.add(p, x), c) {nuw}`) so it
   * can join an access's offset.
   */
  lowestObject?: number;
  /**
   * the module is the whole program (ctk-c): nothing outside it holds an address of a static object, so an object whose
   * address the code never lets escape is reached only at its own address (alias.ts). `addressedInData`: the symbols
   * (`global.addr`'s sym) of the objects whose address an initializer of static data holds; `tableFunctions`: the
   * functions in the table (indices), which an indirect call of their type may reach (without it, any function).
   */
  wholeProgram?: { addressedInData: ReadonlySet<string>; tableFunctions?: readonly number[] };
  /** set by mid.standard.run from wholeProgram, for the passes it runs: the static objects whose address escapes */
  globals?: GlobalEscapes;
  /**
   * simplify: called for each value it replaced because value facts (values.ts) decided it, with the values whose facts
   * it read (CTK-045 §6.3: the facts that removed checks, to be validated)
   */
  onFact?: (folded: V, factsFrom: V[]) => void;
  /** mid.standard.run: where what the optimizer could not do as asked is reported (an always_inline call left as a call) */
  log?: (message: string) => void;
}

const LOAD_SET: ReadonlySet<string> = new Set([...LOADS, 'v128.load', 'v128.load_extend', 'v128.load_splat', 'v128.load_zero', 'v128.load_lane']);
/** whether v, unused, may be removed: a pure value, a read of a global or of a size, or a load (see OptOptions) */
export function removable(v: V, opts: OptOptions): boolean {
  if (v.uses.length || !v.hasResult || v.kind === 'arg' || v.kind === 'param') return false;
  if (v.pure) return true;
  const k = v.kind;
  // a refine nothing reads: its facts describe nothing any more
  if (k === 'refine') return true;
  if (k === 'global.get' || k === 'memory.size' || k === 'table.size') return true;
  return LOAD_SET.has(k) && !v.attrs.volatile && (!!opts.memoryUB || !!v.attrs.nontrap);
}

/** remove the values nothing uses that may go (removable); the count */
export function dce(fn: AnyFn, opts: OptOptions): number {
  const work: V[] = [];
  for (const b of fn.blocks as AnyBlock[]) for (const v of b.values() as V[]) if (removable(v, opts)) work.push(v);
  let n = 0;
  while (work.length) {
    const v = work.pop()!;
    if (v.erased || !removable(v, opts)) continue;
    const args = [...(v.args as V[])];
    v.erase();
    n++;
    for (const a of args) if (removable(a, opts)) work.push(a);
  }
  return n;
}

const SLOT_STORES: ReadonlySet<string> = new Set([...STORES, 'v128.store', 'v128.store_lane']);
/**
 * Frame slots that are only written: every use of the slot's address (through `ptr.add`) is the address of a store
 * that is not volatile, or the destination of a bulk op. Nothing reads them, so the writes and the slot go (a struct
 * copied into a local whose fields GVN then took from the copied word). Returns the number of slots removed.
 *
 * A write that may trap must stay unless memory is UB (`memoryUB`: an access outside every object is undefined, so it
 * may be assumed not to happen). Without it a write goes only when it provably lands inside the slot: a store at a
 * constant offset, a fill of a constant length; never a copy, whose source may lie outside memory (PR #18 review).
 */
export function deadSlots(fn: AnyFn, opts: { memoryUB?: boolean } = {}): number {
  let n = 0;
  for (const s of [...(fn.values('stack.slot') as V[])]) {
    const writes: V[] = [];
    const addrs: V[] = [];
    const size = s.attrs.size as number;
    // each address's constant offset from the slot, or null when it is not constant
    const off = new Map<V, number | null>([[s, 0]]);
    const inside = (p: V, from: number, bytes: number | null): boolean => {
      if (opts.memoryUB) return true;
      const o = off.get(p);
      return o !== null && o !== undefined && bytes !== null && o + from >= 0 && o + from + bytes <= size;
    };
    const work: V[] = [s];
    let live = false;
    while (work.length && !live) {
      const p = work.pop()!;
      for (const u of p.uses as V[]) {
        if (u.kind === 'ptr.add' && u.args[0] === p && u.args[1] !== p) {
          const c = i32Of(u.args[1] as V);
          const o = off.get(p);
          off.set(u, c !== null && o !== null && o !== undefined ? o + c : null);
          addrs.push(u);
          work.push(u);
        } else if (SLOT_STORES.has(u.kind) && u.args[0] === p && u.args[1] !== p && !u.attrs.volatile && accessWidth(u) !== undefined && inside(p, (u.attrs.offset as number) ?? 0, accessWidth(u)!))
          writes.push(u);
        else if (u.kind === 'memory.fill' && u.args[0] === p && u.args[1] !== p && u.args[2] !== p && inside(p, 0, i32Of(u.args[2] as V)))
          writes.push(u);
        else if (u.kind === 'memory.copy' && u.args[0] === p && u.args[1] !== p && u.args[2] !== p && opts.memoryUB) writes.push(u);
        else {
          live = true;
          break;
        }
      }
    }
    if (live) continue;
    for (const w of new Set(writes)) w.erase();
    for (const a of addrs.reverse()) if (!a.erased && !a.uses.length) a.erase();
    if (!s.uses.length) s.erase();
    n++;
  }
  return n;
}
