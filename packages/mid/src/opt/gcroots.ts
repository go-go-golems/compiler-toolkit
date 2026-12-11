// opt/gcroots.ts — roots for a conservative garbage collector that scans the shadow stack (CTK-024; the design doc of
// ticket CTK-024, §3).
//
// A conservative GC (MicroPython's, Boehm's) finds the objects a C program still holds by scanning its stack for words
// that look like pointers. Compiled to Wasm or to native code from mid, most of a function's values are not in that
// stack: a value lives in a Wasm local, a register or a native spill slot, which the program cannot read. The shadow
// stack (`__stack_pointer`, the frames' slots) holds only addressable locals. So an object referred to only from such
// a value is invisible to the scan and gets freed while it is in use.
//
// The pass makes the values visible where it matters: a collection can only happen inside a call (one that reaches the
// collector), and while it runs every frame of the program is suspended at a call. So before each call that may reach a
// collector, every value that is live across the call (used after it) and may hold a pointer is stored into the
// caller's frame, in a slot area of its own on the shadow stack: the scan, which covers the shadow stack from the
// collector's frame up to its top, sees each of them. The GC does not move objects, so the values are only copied out,
// never reloaded. The stores are volatile, so no later pass removes them as dead.
//
//   which calls     `collectors` names the functions that collect (MicroPython's gc_collect); a direct call may reach
//                   one when its callee is one or calls one, transitively; an indirect call may always; an import (the
//                   host) never. Without collectors every call may.
//   which values    those live after the call (a block parameter or a value defined before it, used after it on some
//                   path), of a type that can hold a pointer: ptr, i32, and i64 (two words, both scanned). Not:
//                   constants, addresses of static objects and functions, the frame's own addresses (frame.enter,
//                   stack.slot and ptr.add chains from them), floats and v128s (C code reaches a pointer in one only
//                   through memory, which the scan covers).
//   where           the slot area of a frame of the pass's own around the whole function (frame.enter first,
//                   frame.leave before each ret): word k of it holds the call's k-th value. Each call writes its own
//                   values just before it, so a frame suspended at that call shows them, and clears the words it does
//                   not use (an older value left there would keep its object alive: safe, but a finalizer or a weak
//                   reference would never see the object die).
//
// The scan must cover the slot areas: from the collector's frame up to a top above every function suspended at a
// collecting call. A frame of the pass's own is entered first, so it lies above the function's locals: a top recorded
// as the address of a local of a function that itself holds roots would leave that function's area out. Record the
// top in a function that calls the program and holds nothing across that call (MicroPython's main calls main_).
// The collector's own frame lies between the scan's start and its callers' frames: words there left by older, deeper
// frames are scanned too (safe, but they keep dead objects alive; MicroPython's port fills that frame first).
//
// What the scan sees are the values the code holds, which may be pointers into an object rather than to its start (an
// address the optimizer computed early, an induction variable walking an array): the collector's scan must treat a
// pointer into an object as a reference to it (MicroPython's port does that for the shadow stack, gccollect.c).
//
// Run it last (the conservative mode): after the optimizer (which could otherwise move or merge the stores, or add values live across calls
// by inlining) and before the targets, whose pipelines (legalizeMid lays out the slot area) keep the stores.
//
// ---------------------------------------------------------------- the precise mode (CTK-JS-005 design-doc/01 §5.3)
//
// A moving, precise collector (compiled JavaScript's Cheney collector) needs more: it must know which words are tagged
// values, and the code must use the values it updated. `keepGcRoots(ir, { mode: 'precise', … })`:
//
//   which values    those live after a collecting call that the front end marked as roots (`isRoot`, by default the
//                   side table GC_ROOT), closed under block parameters (a parameter one of whose incoming arguments is
//                   a root is one) and `select`; never constants. Every word the collector reads is a root or zero.
//   where           the root stack, a region of linear memory from global `sp` (its top) up: a function whose
//                   largest call keeps n values reserves n 8-byte words of it in its entry (base = sp; sp = base + 8n)
//                   and gives them back before every way out (ret, a tail call, exn.propagate). A reservation past
//                   global `limit` first calls `overflow` with the new top, which makes room (raises `limit`) and
//                   returns, or does not return; without `overflow` it traps. Each root has a home word, the same at
//                   every call that keeps it (a greedy colouring: roots kept by one call get different words). Before
//                   a collecting call each value it keeps is stored into its home word (volatile, i64.store for an
//                   i64, i32.store for an i32 or ptr), unless the word holds that value already on every path to the
//                   call (see "redundant saves" below), and nothing else is stored.
//   the contract    the other words keep what they hold: an older call's value, or what a returned frame left there.
//                   The collector scans every word below `sp`, so each word of the root stack must always be zero or a
//                   valid tagged value. A collector keeps that by clearing, after each collection, the words from `sp`
//                   up to the highest top reached since the last one; `limit` can be that mark (every word at or above
//                   it zero, `overflow` raising it, the collection lowering it to `sp`: apps/js, CTK-JS-017 §2.2). No
//                   store is spent on unused words on the hot path. A stale word keeps its object alive until it is
//                   overwritten or cleared (unobservable without weak references).
//   after the call  each value is reloaded (a volatile load of its word), and every use the call dominates on some path
//                   uses the reload: an SSA repair with mid's SsaBuilder as an updater, each saved value a variable
//                   defined at its definition and at each reload (block parameters where paths with and without a
//                   reload meet). The stores before a later call are uses too, so they store the latest reload.
//   redundant saves after the repair, a forward must-dataflow over the blocks says what each word holds: a save
//                   sets its word to the stored value, a reload to the reload, a collecting call forgets every word
//                   (the collector rewrites them), and where paths meet a word keeps a value they agree on or the
//                   block parameter whose arguments are what each path's word holds. A save whose word holds its
//                   value goes, and then the reloads and repair parameters nothing reads. A block's state only ever
//                   narrows (the parameter rule is not monotone; without that a loop's states can cycle).
//   derived values  under TK_CHECKS, a value live across a collecting call that is computed from a root by
//                   i32.wrap_i64, i32.add or i32.sub (an untagged address into an object) and is not a root itself is
//                   an error naming the function and the value: after a move it would point into the old copy.
//
// Run it first, right after lowering to mid and before the optimizer: afterwards nothing used after a collecting call
// refers to a value defined before it (the reload is a new value, so GVN cannot merge an address computed from the old
// value with one from the new; volatile loads are neither forwarded from the stores nor hoisted), and an inlined
// callee brings its own reservation, saves, reloads and release. The collectors keep their names with
// keepCollectorsCalled, as in the conservative mode.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { COLD } from '../ir.ts';
import type { MidIR, ModuleMeta } from '../ir.ts';
import { SsaBuilder } from '../ssa.ts';
import { removeDeadParams } from './util.ts';
import type { AnyBlock, AnyFn, V } from './util.ts';

/** the values a front end marks as holding a tagged value (a GC root), for the precise mode */
export const GC_ROOT = tk.attr<true>('mid.gc-root');

export interface GcRootsOptions {
  /** the functions that collect, by name (meta.fnNames); none: every call may collect */
  collectors?: string[];
  /** 'conservative' (the default): every value that may hold a pointer, stored into a frame slot area, never reloaded;
   * 'precise': the roots only, on a root stack, reloaded after each collecting call (the header) */
  mode?: 'conservative' | 'precise';
  /** precise: the values that hold roots (closed under block parameters and select by the pass); default GC_ROOT */
  isRoot?: (v: V) => boolean;
  /** precise: the root stack, by its globals (i32 addresses): `sp` its top, `limit` the end of the part a reservation
   * may take without asking; `overflow` names a function (i32 new top) → () called when a reservation would pass
   * `limit`: it raises `limit` to at least the new top and returns, or does not return (none: the reservation traps).
   * Words a call does not keep are not written: the collector keeps every word zero or valid (the header) */
  rootStack?: { sp: number; limit: number; overflow?: string };
}

export interface GcRootsStats {
  /** calls that may reach a collector, and the stores made before them */
  calls: number;
  stores: number;
  /** functions that got a slot area, and the largest one, in bytes */
  functions: number;
  maxBytes: number;
  /** precise: the reloads made after the calls */
  reloads: number;
}

/** the types of the values that may hold a pointer, and their size in the slot area */
const BYTES: Record<string, number> = { ptr: 4, i32: 4, i64: 8 };
const NO_POINTER = new Set(['i32.const', 'i64.const', 'global.addr', 'func.addr', 'frame.enter', 'stack.slot']);
const CALLS = new Set(['call', 'call_indirect']);

/** whether v is an address in the frame (or a constant, a static address): never a heap pointer */
function frameOrStatic(v: V, memo: Map<V, boolean>): boolean {
  let r = memo.get(v);
  if (r !== undefined) return r;
  memo.set(v, false);
  r = NO_POINTER.has(v.kind) || (v.kind === 'ptr.add' && frameOrStatic(v.args[0] as V, memo) && (v.args[1] as V).kind === 'i32.const');
  memo.set(v, r);
  return r;
}

/** the function indices that may reach a collector (direct calls; call_indirect handled by the caller) */
function reaching(ir: ModuleOf<MidIR>, collectors: string[]): Set<number> {
  const meta = ir.meta as ModuleMeta;
  const fns = ir.fns as AnyFn[];
  const byIndex = new Map<number, AnyFn>(fns.map(f => [f.meta.index as number, f]));
  const callers = new Map<number, Set<number>>(); // callee → callers
  const indirect = new Set<number>(); // functions with an indirect call
  for (const f of fns)
    for (const v of f.values() as V[]) {
      if (v.kind === 'call') {
        const s = callers.get(v.attrs.func) ?? new Set<number>();
        s.add(f.meta.index);
        callers.set(v.attrs.func, s);
      } else if (v.kind === 'call_indirect') indirect.add(f.meta.index);
    }
  const out = new Set<number>();
  const work: number[] = [];
  const add = (i: number) => {
    if (!out.has(i) && byIndex.has(i)) (out.add(i), work.push(i));
  };
  meta.fnNames.forEach((n, i) => collectors.includes(n) && add(i));
  for (const i of indirect) add(i);
  while (work.length) for (const c of callers.get(work.pop()!) ?? []) add(c);
  return out;
}

/** whether a call may reach a collector: an indirect call always, an import never, a direct call when its callee
 * reaches one of `collectors` (any, when none is named) */
function collecting(ir: ModuleOf<MidIR>, collectors: string[]): (c: V) => boolean {
  const reach = collectors.length ? reaching(ir, collectors) : null;
  const meta = ir.meta as ModuleMeta;
  return c => {
    if (c.kind === 'call_indirect') return true;
    const f = c.attrs.func as number;
    return f >= meta.imports && (reach === null || reach.has(f));
  };
}

/** the values live after each call in `calls` (block-parameter SSA liveness, to a fixpoint over the blocks) */
function liveAcross(fn: AnyFn, calls: Set<V>): Map<V, V[]> {
  const blocks = fn.blocks as AnyBlock[];
  const liveIn = new Map<AnyBlock, Set<V>>(blocks.map(b => [b, new Set<V>()]));
  const scan = (b: AnyBlock, record: Map<V, V[]> | null): Set<V> => {
    const live = new Set<V>();
    for (const s of b.succs as AnyBlock[]) {
      const params = new Set(s.params as V[]);
      for (const x of liveIn.get(s)!) if (!params.has(x)) live.add(x);
    }
    const vs = b.values() as V[];
    for (let i = vs.length - 1; i >= 0; i--) {
      const v = vs[i];
      if (v.kind === 'arg') break;
      if (record && calls.has(v)) record.set(v, [...live].filter(x => x !== v));
      live.delete(v);
      for (const a of v.args as V[]) live.add(a);
    }
    return live;
  };
  // a worklist of blocks, last first; a block whose live-in grew queues its predecessors again (M4: not every block
  // per round until nothing changes)
  const work = [...blocks].reverse();
  const queued = new Set(work);
  for (let i = 0; i < work.length; i++) {
    const b = work[i];
    queued.delete(b);
    const now = scan(b, null);
    const old = liveIn.get(b)!;
    if (now.size === old.size && [...now].every(x => old.has(x))) continue;
    liveIn.set(b, now);
    for (const p of b.preds as AnyBlock[])
      if (!queued.has(p)) {
        queued.add(p);
        work.push(p);
      }
  }
  const out = new Map<V, V[]>();
  for (const b of blocks) scan(b, out);
  return out;
}

/**
 * a frame of the pass's own around the whole function: frame.enter before the entry block's first value, frame.leave
 * before each ret. Not a frame.enter the function already has: after inlining that may be an inlined callee's, entered
 * after the function's first calls and left before its last ones (CTK-024: MicroPython's reader, with wasi-libc's read
 * inlined, stored its roots into such a slot before the frame existed and after it was left).
 */
function outerFrame(fn: AnyFn): V {
  const entry = fn.entry as AnyBlock;
  const first = (entry.values() as V[]).find(v => v.kind !== 'arg')!;
  const fp = (fn.builder(first) as unknown as AnyBuilder)['frame.enter']() as V;
  for (const b of fn.blocks as AnyBlock[]) {
    const t = b.terminator as V | null;
    if (t?.kind === 'ret') (fn.builder(t) as unknown as AnyBuilder)['frame.leave'](fp);
  }
  return fp;
}

/**
 * Keep the named collectors out of the inliner's reach: run before the optimizer when `keepGcRoots` will name them.
 * The pass finds the calls that may collect by the collectors' names; a collector small enough to inline (a wrapper
 * around the scan) would otherwise be inlined into its callers and removed, and no call would reach a name the pass
 * knows (PR #22 review). Its callers may still be inlined: their calls to the collector stay calls.
 */
export function keepCollectorsCalled(ir: ModuleOf<MidIR>, collectors: string[]): void {
  const names = (ir.meta as ModuleMeta).fnNames;
  for (const f of ir.fns as AnyFn[]) if (collectors.includes(names[f.meta.index as number])) f.meta.noinline = true;
}

/**
 * Store the values live across every call that may reach a collector into the caller's frame (the header). Changes
 * `ir` in place; returns what it did.
 */
export function keepGcRoots(ir: ModuleOf<MidIR>, opts: GcRootsOptions = {}): GcRootsStats {
  if (opts.mode === 'precise') return keepPreciseRoots(ir, opts);
  const stats: GcRootsStats = { calls: 0, stores: 0, functions: 0, maxBytes: 0, reloads: 0 };
  const mayCollect = collecting(ir, opts.collectors ?? []);
  for (const fn of ir.fns as AnyFn[]) {
    const calls = new Set((fn.values() as V[]).filter(v => CALLS.has(v.kind) && mayCollect(v)));
    if (!calls.size) continue;
    const memo = new Map<V, boolean>();
    const across = liveAcross(fn, calls);
    const plans: [V, V[]][] = [];
    let bytes = 0;
    for (const [c, live] of across) {
      // (a call with nothing to keep still clears the area below, when the function has one)
      const keep = live.filter(x => BYTES[x.type as string] !== undefined && !frameOrStatic(x, memo));
      // i64s first, so that every value is aligned to its size
      keep.sort((a, b) => BYTES[b.type as string] - BYTES[a.type as string] || (a.id ?? 0) - (b.id ?? 0));
      plans.push([c, keep]);
      bytes = Math.max(bytes, keep.reduce((n, x) => n + BYTES[x.type as string], 0));
    }
    if (!bytes) continue;
    const fp = outerFrame(fn);
    const after = (fp.block!.values() as V[])[(fp.block!.values() as V[]).indexOf(fp) + 1];
    const area = (fn.builder(after) as unknown as AnyBuilder)['stack.slot'](fp, { size: bytes, align: 8 }) as V;
    for (const [c, keep] of plans) {
      const b = fn.builder(c) as unknown as AnyBuilder;
      let off = 0;
      for (const x of keep) {
        const n = BYTES[x.type as string];
        if (n === 8) b['i64.store'](area, x, { offset: off, align: 3, volatile: true });
        else b['i32.store'](area, x.type === 'ptr' ? b['ptr.toint'](x) : x, { offset: off, align: 2, volatile: true });
        off += n;
        stats.stores++;
      }
      // the words this call does not use are cleared: an earlier call's value left there would keep its object alive
      // as long as the frame is suspended (safe, but a finalizer or weak reference would never see it die)
      if (off < bytes) {
        const zero = b['i32.const']({ value: 0 }) as V;
        for (; off < bytes; off += 4, stats.stores++) b['i32.store'](area, zero, { offset: off, align: 2, volatile: true });
      }
      stats.calls++;
    }
    stats.functions++;
    stats.maxBytes = Math.max(stats.maxBytes, bytes);
  }
  return stats;
}

// ---------------------------------------------------------------- the precise mode

/** the exits of a function, before which its root-stack words are given back */
const EXITS = new Set(['ret', 'tail.call', 'tail.call_indirect', 'exn.propagate']);
const CONSTANT = new Set(['i32.const', 'i64.const']);

/** the roots of a function: the values `isRoot` accepts, then every block parameter that receives a root on some edge
 * and every select of a root, to a fixpoint; never a constant */
function rootsOf(fn: AnyFn, isRoot: (v: V) => boolean): Set<V> {
  const roots = new Set<V>();
  for (const v of [...(fn.params as V[]), ...(fn.values() as V[])]) if (!CONSTANT.has(v.kind) && isRoot(v)) roots.add(v);
  for (let changed = true; changed; ) {
    changed = false;
    for (const blk of fn.blocks as AnyBlock[]) {
      const t = blk.terminator as V | null;
      if (t?.edges)
        for (const e of t.edges as { block: AnyBlock; args: V[] }[])
          e.args.forEach((a, i) => {
            const p = e.block.params[i] as V;
            if (roots.has(a) && !roots.has(p)) (roots.add(p), (changed = true));
          });
      for (const v of blk.values() as V[])
        if (v.kind === 'select' && !roots.has(v) && (roots.has(v.args[0] as V) || roots.has(v.args[1] as V))) (roots.add(v), (changed = true));
    }
  }
  return roots;
}

/** the untagged addresses computed from roots: i32.wrap_i64 of a root, i32.add or i32.sub of one of them (or of an i32
 * root, with the narrow tagging) */
function derivedFrom(fn: AnyFn, roots: Set<V>): Set<V> {
  const derived = new Set<V>();
  const from = (x: V) => roots.has(x) || derived.has(x);
  for (let changed = true; changed; ) {
    changed = false;
    for (const v of fn.values() as V[]) {
      if (derived.has(v) || roots.has(v)) continue;
      const hit =
        (v.kind === 'i32.wrap_i64' && roots.has(v.args[0] as V)) ||
        ((v.kind === 'i32.add' || v.kind === 'i32.sub') && (v.args as V[]).some(from));
      if (hit) (derived.add(v), (changed = true));
    }
  }
  return derived;
}

/**
 * Reserve `words` root-stack words in the entry: the entry's values move to a block of their own, and the entry
 * computes base and the new top, goes to a cold overflow block past `limit` (which calls `overflow` with the new top and
 * goes on, or traps without it), else sets `sp` and goes on. Before every exit, `sp` goes back to base. Returns base.
 */
function reserve(fn: AnyFn, words: number, rs: { sp: number; limit: number; overflow?: string }, overflowFn: number | null): V {
  const entry = fn.entry as AnyBlock;
  const body = fn.addBlock('roots_reserved') as AnyBlock;
  for (const v of [...(entry.values() as V[])]) if (v.kind !== 'param' && v.kind !== 'arg') v.moveTo(body);
  const over = fn.addBlock('root_stack_overflow') as AnyBlock;
  COLD.set(over, true);
  const b = (fn.builder(entry) as unknown as AnyBuilder & Record<string, any>).at(entry) as AnyBuilder & Record<string, any>;
  const base = b['global.get']({ global: rs.sp, ty: 'i32' }) as V;
  const top = b['i32.add'](base, b['i32.const'](8 * words));
  b.br(b['i32.gt_u'](top, b['global.get']({ global: rs.limit, ty: 'i32' })), over.to(), body.to());
  b.at(over);
  if (overflowFn === null) b.unreachable();
  else {
    b.call(top, { func: overflowFn, ty: '' });
    b.jump(body.to());
  }
  (fn.builder(body.values()[0] as V) as unknown as Record<string, any>)['global.set'](top, { global: rs.sp });
  for (const blk of fn.blocks as AnyBlock[])
    for (const v of [...(blk.values() as V[])]) if (EXITS.has(v.kind)) (fn.builder(v) as unknown as Record<string, any>)['global.set'](base, { global: rs.sp });
  return base;
}

/** what a value of the root stack is stored and loaded as */
const wide = (x: V): boolean => x.type === 'i64';

function keepPreciseRoots(ir: ModuleOf<MidIR>, opts: GcRootsOptions): GcRootsStats {
  const stats: GcRootsStats = { calls: 0, stores: 0, functions: 0, maxBytes: 0, reloads: 0 };
  const rs = opts.rootStack;
  if (!rs) throw new Error("keepGcRoots: the precise mode needs a root stack ({ rootStack: { sp, limit } })");
  const isRoot = opts.isRoot ?? ((v: V) => GC_ROOT.has(v));
  const meta = ir.meta as ModuleMeta;
  const overflowFn = rs.overflow === undefined ? null : meta.fnNames.indexOf(rs.overflow);
  if (overflowFn === -1) throw new Error(`keepGcRoots: no function ${rs.overflow} (the root stack's overflow)`);
  const mayCollect = collecting(ir, opts.collectors ?? []);
  for (const fn of ir.fns as AnyFn[]) {
    const calls = new Set((fn.values() as V[]).filter(v => CALLS.has(v.kind) && mayCollect(v)));
    if (!calls.size) continue;
    const roots = rootsOf(fn, isRoot);
    const across = liveAcross(fn, calls);
    const derived = tk.checks() ? derivedFrom(fn, roots) : null;
    const plans: [V, V[]][] = [];
    let words = 0;
    for (const [c, live] of across) {
      if (derived)
        for (const x of live)
          if (derived.has(x))
            throw new Error(`keepGcRoots: in ${fn.name}, ${x.ref} (${x.kind}) is an address computed from a root and is live across the collecting call ${c.ref}: after a collection moves the object it points into the old copy`);
      const keep = live.filter(x => roots.has(x)).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
      plans.push([c, keep]);
      words = Math.max(words, keep.length);
    }
    if (!words) continue;
    // each root's home word, the same at every call that keeps it (D2)
    const home = homeWords(plans);
    words = Math.max(...home.values()) + 1;
    const base = reserve(fn, words, rs, overflowFn);
    // the definitions of each saved value: the value itself, then a reload after each call that keeps it
    const reloads = new Map<V, V[]>();
    // the stores and reloads made, by their word: the stored value is the store's second operand (through ptr.toint)
    const saves = new Map<V, number>();
    const loaded = new Map<V, number>();
    for (const [c, keep] of plans) {
      // the stores are made for the call (their origin, which a trace follows: a profile or trace-repl charges them to
      // the call's source position)
      const b = (fn.builder(c) as unknown as AnyBuilder).origin(c) as unknown as Record<string, any>;
      for (const x of keep) {
        const i = home.get(x)!;
        const st = wide(x)
          ? b['i64.store'](base, x, { offset: 8 * i, align: 3, volatile: true })
          : b['i32.store'](base, x.type === 'ptr' ? b['ptr.toint'](x) : x, { offset: 8 * i, align: 2, volatile: true });
        saves.set(st as V, i);
      }
      // after the call: the reloads, in the call's block right after it
      const blk = c.block as AnyBlock;
      const next = (blk.values() as V[])[(blk.values() as V[]).indexOf(c) + 1];
      const a = fn.builder(next) as unknown as AnyBuilder & Record<string, any>;
      for (const x of keep) {
        const i = home.get(x)!;
        // a reload stands for x, and is made for the call: both are its origin, the call first
        a.origin(c, x);
        let r: V;
        if (wide(x)) r = a['i64.load'](base, { offset: 8 * i, align: 3, volatile: true });
        else {
          r = a['i32.load'](base, { offset: 8 * i, align: 2, volatile: true });
          if (x.type === 'ptr') r = a['ptr.fromint'](r);
        }
        loaded.set(r, i);
        const list = reloads.get(x) ?? [];
        list.push(r);
        reloads.set(x, list);
      }
      stats.calls++;
    }
    repairUses(fn, reloads);
    dropRedundantSaves(fn, calls, saves, loaded);
    stats.stores += saves.size;
    stats.reloads += loaded.size;
    stats.functions++;
    stats.maxBytes = Math.max(stats.maxBytes, 8 * words);
  }
  return stats;
}

/**
 * D2: each root's home word, the same at every call that keeps it, so that a root saved, reloaded and saved again is
 * stored into the word that holds it already. Roots kept by one call take different words: a greedy colouring of the
 * roots, in the order of their first call, by the calls they are kept across.
 */
function homeWords(plans: [V, V[]][]): Map<V, number> {
  const callsOf = new Map<V, V[][]>();
  for (const [, keep] of plans) for (const x of keep) (callsOf.get(x) ?? (callsOf.set(x, []), callsOf.get(x)!)).push(keep);
  const home = new Map<V, number>();
  for (const [x, keeps] of callsOf) {
    const taken = new Set<number>();
    for (const keep of keeps) for (const y of keep) if (home.has(y)) taken.add(home.get(y)!);
    let w = 0;
    while (taken.has(w)) w++;
    home.set(x, w);
  }
  return home;
}

/** the value a save stores: its operand, or the pointer its ptr.toint converts */
const savedValue = (st: V): V => {
  const x = st.args[1] as V;
  return x.kind === 'ptr.toint' ? (x.args[0] as V) : x;
};

/**
 * D2: the saves that store into a word the value it holds on every path to them go, and then the reloads and the
 * repair's block parameters nothing reads. What a word holds is a forward must-dataflow over the blocks: a save sets it,
 * a reload sets it to the reload (the word holds what was loaded), a collecting call forgets every word (the collector
 * rewrites them; the reloads after it set those the call kept), and where paths meet a word keeps a value all of them
 * agree on, or the block parameter whose arguments are the values each of them holds. `saves` and `loaded` lose what
 * goes.
 */
function dropRedundantSaves(fn: AnyFn, calls: Set<V>, saves: Map<V, number>, loaded: Map<V, number>): void {
  type State = Map<number, V>;
  const blocks = fn.blocks as AnyBlock[];
  const outs = new Map<AnyBlock, State>();
  const step = (st: State, v: V): void => {
    if (calls.has(v)) st.clear();
    const w = saves.get(v);
    if (w !== undefined) st.set(w, savedValue(v));
    const r = loaded.get(v);
    if (r !== undefined) st.set(r, v);
  };
  const entryState = (b: AnyBlock): State => {
    if (b === fn.entry) return new Map();
    const incoming: { args: V[]; st: State }[] = [];
    for (const p of b.preds as AnyBlock[]) {
      const st = outs.get(p);
      if (!st) continue; // not reached yet: no constraint (the fixpoint below revisits it)
      for (const e of ((p.terminator as V | null)?.edges ?? []) as { block: AnyBlock; args: V[] }[]) if (e.block === b) incoming.push({ args: e.args, st });
    }
    const out: State = new Map();
    if (!incoming.length) return out;
    const params = b.params as V[];
    for (const [w, v0] of incoming[0].st) {
      if (incoming.every(e => e.st.get(w) === v0)) {
        out.set(w, v0);
        continue;
      }
      const j = incoming[0].args.indexOf(v0);
      for (let k = j; k >= 0 && k < params.length; k = incoming[0].args.indexOf(v0, k + 1))
        if (incoming.every(e => e.st.has(w) && e.args[k] === e.st.get(w))) {
          out.set(w, params[k]);
          break;
        }
    }
    return out;
  };
  const same = (a: State, b: State) => a.size === b.size && [...a].every(([w, v]) => b.get(w) === v);
  // to a fixpoint, blocks in order, a changed one queueing its successors
  const work = [...blocks];
  const queued = new Set(work);
  while (work.length) {
    const b = work.shift()!;
    queued.delete(b);
    const st = entryState(b);
    for (const v of b.values() as V[]) step(st, v);
    // a block's out only loses words (it keeps what its last one and this one agree on): the meet of the block
    // parameters' rule is not monotone, and without this a loop's states can cycle
    const old = outs.get(b);
    if (old) for (const [w, v] of st) if (old.get(w) !== v) st.delete(w);
    if (old && same(old, st)) continue;
    outs.set(b, st);
    for (const s of b.succs as AnyBlock[]) if (!queued.has(s)) (queued.add(s), work.push(s));
  }
  // the saves to drop, by the state before each
  const drop: V[] = [];
  for (const b of blocks) {
    const st = entryState(b);
    for (const v of b.values() as V[]) {
      const w = saves.get(v);
      if (w !== undefined && st.get(w) === savedValue(v)) drop.push(v);
      step(st, v);
    }
  }
  for (const v of drop) {
    const x = v.args[1] as V;
    v.erase();
    saves.delete(v);
    if (x.kind === 'ptr.toint' && !x.uses.length) x.erase();
  }
  if (!drop.length) return;
  // the repair's parameters nothing reads any more, and the reloads nothing reads (a reload is volatile: no later pass
  // removes it)
  removeDeadParams(fn);
  for (const [r] of [...loaded]) {
    if (r.erased || r.uses.length) continue;
    const ld = r.kind === 'ptr.fromint' ? (r.args[0] as V) : null;
    r.erase();
    if (ld && !ld.uses.length) ld.erase();
    loaded.delete(r);
  }
}

/**
 * The SSA repair: every use of a saved value reads its latest definition (the value or a reload) on the path to it,
 * with block parameters where paths with different definitions meet (mid's SsaBuilder as an updater).
 */
function repairUses(fn: AnyFn, reloads: Map<V, V[]>): void {
  const s = SsaBuilder.updater(fn);
  // a value's place in its block, from a map made once per block (M4: not an indexOf per query). The repair adds only
  // block parameters, which come first: the order of the other values does not change.
  const at = new Map<V, number>();
  const indexed = new Set<AnyBlock>();
  const pos = (v: V): number => {
    if (v.kind === 'arg' || !v.block) return -1;
    const b = v.block as AnyBlock;
    if (!indexed.has(b)) {
      indexed.add(b);
      (b.values() as V[]).forEach((x, i) => at.set(x, i));
    }
    return at.get(v)!;
  };
  for (const [x, rs] of reloads) {
    const ty = (x.type === 'ptr' ? 'ptr' : x.type) as 'i32' | 'i64' | 'ptr';
    const k = s.addVar(ty as never);
    // the definitions of each block, in order
    const defs = new Map<AnyBlock, V[]>();
    for (const d of [x, ...rs]) {
      // a function's parameter is defined where its entry begins
      const blk = (d.block ?? fn.entry) as AnyBlock;
      const list = defs.get(blk) ?? [];
      list.push(d);
      defs.set(blk, list);
    }
    for (const [blk, list] of defs) {
      list.sort((a, b) => pos(a) - pos(b));
      s.writeVar(k, blk, list[list.length - 1]);
    }
    /** the variable's value where a block begins: memoized for a block that defines it (others the builder memoizes) */
    const entryValues = new Map<AnyBlock, V>();
    const atEntry = (blk: AnyBlock): V => {
      if (!defs.has(blk)) return s.readVar(k, blk);
      let v = entryValues.get(blk);
      if (v) return s.resolve(v);
      const edges = s.incoming.get(blk)!;
      const preds = new Set(edges.map(e => e.t.block as AnyBlock));
      if (preds.size === 1) v = s.readVar(k, [...preds][0]);
      else {
        const p = s.newVarParam(blk, k);
        entryValues.set(blk, p);
        s.incompleteSet.add(p);
        for (const e of edges) {
          const a = s.readVar(k, e.t.block as AnyBlock);
          const edge = e.t.edges[e.k];
          e.t.setEdge(e.k, blk.to(...edge.args, a));
        }
        s.incompleteSet.delete(p);
        v = s.tryRemoveTrivial(p);
      }
      entryValues.set(blk, v);
      return v;
    };
    /** the definition that reaches value u (a use in its block) */
    const reaching = (u: V): V => {
      const blk = u.block as AnyBlock;
      if (u.spec.terminator) return s.readVar(k, blk);
      const list = defs.get(blk);
      if (list) {
        const at = pos(u);
        let best: V | null = null;
        for (const d of list) if (pos(d) < at) best = d;
        if (best) return best;
      }
      return atEntry(blk);
    };
    for (const u of [...(x.uses as V[])]) {
      if (u.erased || rs.includes(u)) continue;
      const r = s.resolve(reaching(u));
      if (r === x) continue;
      (u.args as V[]).forEach((a, i) => {
        if (a === x) u.setArg(i, r);
      });
    }
  }
}
