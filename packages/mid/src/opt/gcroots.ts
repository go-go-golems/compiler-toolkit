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
// Run it last: after the optimizer (which could otherwise move or merge the stores, or add values live across calls
// by inlining) and before the targets, whose pipelines (legalizeMid lays out the slot area) keep the stores.

import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import type { MidIR, ModuleMeta } from '../ir.ts';
import type { AnyBlock, AnyFn, V } from './util.ts';

export interface GcRootsOptions {
  /** the functions that collect, by name (meta.fnNames); none: every call may collect */
  collectors?: string[];
}

export interface GcRootsStats {
  /** calls that may reach a collector, and the stores made before them */
  calls: number;
  stores: number;
  /** functions that got a slot area, and the largest one, in bytes */
  functions: number;
  maxBytes: number;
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
  // blocks in postorder, repeated until nothing changes
  const order = [...blocks].reverse();
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of order) {
      const now = scan(b, null);
      const old = liveIn.get(b)!;
      if (now.size !== old.size || [...now].some(x => !old.has(x))) (liveIn.set(b, now), (changed = true));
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
  const stats: GcRootsStats = { calls: 0, stores: 0, functions: 0, maxBytes: 0 };
  const collectors = opts.collectors ?? [];
  const reach = collectors.length ? reaching(ir, collectors) : null;
  const meta = ir.meta as ModuleMeta;
  const mayCollect = (c: V): boolean => {
    if (c.kind === 'call_indirect') return true;
    const f = c.attrs.func as number;
    return f >= meta.imports && (reach === null || reach.has(f));
  };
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
