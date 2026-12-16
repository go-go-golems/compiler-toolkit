// opt/alias.ts — the basic alias analysis of design §4.3, for the passes that move or merge memory accesses (licm.ts):
//
//   - an address's root is found by walking `ptr.add` chains back: a static object (`global.addr`, by its symbol), a
//     frame slot (`stack.slot`), a parameter (with its `noalias` fact), or anything else (a load, a call, an integer);
//   - distinct roots that are objects do not alias: two static objects, a static object and a slot, two slots;
//   - a slot whose address does not escape (it only feeds addresses of loads and stores, through `ptr.add`) is written
//     by no call and aliases no address of unknown root;
//   - a `noalias` parameter (C's `restrict`) aliases nothing that is not based on it;
//   - the same root at constant offsets whose byte ranges do not overlap does not alias;
//   - in a whole program (OptOptions.wholeProgram, ctk-c), a static object whose address does not escape (in no
//     function does it reach anything but the addresses of loads, stores and bulk ops, through `ptr.add`, and it is in
//     no initializer of static data) aliases no access whose root is not that object: no pointer to it exists. Calls
//     still reach it (the callee may name it). This holds for objects with external linkage too, since nothing outside
//     the module exists; clang without LTO can only say it of `static` ones (CTK-015 phase 4b, doomgeneric's
//     cmap_to_fb re-reading its settings after every pixel store). A call reaches such an object only when the callee
//     or a function it calls stores to it (by name: mod sets per function, over the call graph; an indirect call
//     may reach any; an import none, since the host reaches memory only through the pointers it is given).
// A bulk op (memory.fill, memory.copy) writes at its destination's root, with an unknown extent.
// Anything else may alias. TBAA is not done (design §4.3: deferred).

import { accessWidth } from '../ir.ts';
import { STORES } from '../opcodes.ts';
import { directCall, indirectCall } from '../functions.ts';
import { i32Of } from './util.ts';
import type { AnyFn, V } from './util.ts';

export interface Root {
  /** the value the address is based on: a global.addr, a stack.slot, a param, or another value */
  base: V;
  kind: 'global' | 'slot' | 'param' | 'other';
  /** the constant offset from the base, or null when a part of it is not constant */
  offset: number | null;
}

/** an address's root: ptr.add chains walked back (ptr.fromint/toint are the identity) */
export function rootOf(p: V): Root {
  let offset: number | null = 0;
  for (let i = 0; i < 64; i++) {
    if (p.kind === 'ptr.add') {
      const c = i32Of(p.args[1] as V);
      offset = offset !== null && c !== null ? offset + c : null;
      p = p.args[0] as V;
    } else if (p.kind === 'ptr.fromint' || p.kind === 'ptr.toint') p = p.args[0] as V;
    else break;
  }
  const kind = p.kind === 'global.addr' ? 'global' : p.kind === 'stack.slot' ? 'slot' : p.kind === 'param' ? 'param' : 'other';
  return { base: p, kind, offset };
}

const STORE_KINDS: ReadonlySet<string> = new Set([...STORES, 'v128.store', 'v128.store_lane']);

/** the frame slots of fn whose address escapes: stored, passed, returned, converted, compared, or a bulk op's operand */
export function escapingSlots(fn: AnyFn): Set<V> {
  const out = new Set<V>();
  for (const s of fn.values('stack.slot') as V[]) {
    const work: V[] = [s];
    const seen = new Set<V>();
    while (work.length) {
      const p = work.pop()!;
      if (seen.has(p)) continue;
      seen.add(p);
      for (const u of p.uses as V[]) {
        if (u.kind === 'ptr.add' && u.args[0] === p) work.push(u);
        else if (accessWidth(u) !== undefined && u.args[0] === p && !(STORE_KINDS.has(u.kind) && u.args[1] === p)) continue;
        else {
          out.add(s);
          work.length = 0;
          break;
        }
      }
    }
  }
  return out;
}

/** a memory access as the analysis sees it: its root and the bytes it touches (null: unknown, e.g. a call) */
export interface Access {
  root: Root | null;
  bytes: number;
  /** a call in a whole program: the static objects it may store to by name (GlobalEscapes.mods), null for any */
  mods?: ReadonlySet<string> | null;
}

export function accessOf(v: V): Access {
  const w = accessWidth(v);
  if (v.kind === 'memory.fill' || v.kind === 'memory.copy') return { root: { ...rootOf(v.args[0] as V), offset: null }, bytes: 0 };
  if (w === undefined) return { root: null, bytes: 0 };
  const r = rootOf(v.args[0] as V);
  return { root: r.offset === null ? r : { ...r, offset: r.offset + (v.attrs.offset as number) }, bytes: w };
}

/**
 * The static objects whose address escapes in one function (see the header): the symbols of its `global.addr` values
 * whose address, through `ptr.add`, reaches anything but the address operand of a load, store or bulk op (a block
 * parameter, a select, a call, a store's value, a conversion, a comparison, a return).
 */
export function globalEscapes(fn: AnyFn): Set<string> {
  const out = new Set<string>();
  for (const g of fn.values('global.addr') as V[]) {
    const sym = g.attrs.sym as string;
    if (out.has(sym)) continue;
    const work: V[] = [g];
    const seen = new Set<V>();
    while (work.length) {
      const p = work.pop()!;
      if (seen.has(p)) continue;
      seen.add(p);
      for (const u of p.uses as V[]) {
        if (u.kind === 'ptr.add' && u.args[0] === p && u.args[1] !== p) work.push(u);
        else if (accessWidth(u) !== undefined && u.args[0] === p && !(STORE_KINDS.has(u.kind) && u.args[1] === p)) continue;
        else if (u.kind === 'memory.fill' && u.args[0] === p && u.args[1] !== p && u.args[2] !== p) continue;
        else if (u.kind === 'memory.copy' && u.args[2] !== p) continue;
        else {
          out.add(sym);
          work.length = 0;
          break;
        }
      }
    }
  }
  return out;
}

/**
 * Which static objects of a whole program have escaping addresses, kept up to date while the optimizer changes one
 * function at a time: `escaping(fn)` looks at fn afresh (a pass may have made a new block parameter of an object's
 * address, as strength reduction does) and at the other functions as they were when last looked at, which is how they
 * still are; it returns the test for one symbol.
 */
export class GlobalEscapes {
  declare byFn: Map<AnyFn, Set<string>>;
  declare count: Map<string, number>;
  declare data: ReadonlySet<string>;
  /** by function index: the static objects it or its callees may store to (load from) at their own address; null: any */
  declare mods: Map<number, Set<string> | null>;
  declare refs: Map<number, Set<string> | null>;
  declare types: ModuleTypes | undefined;
  declare table: readonly number[] | undefined;
  /** reach's sets for indirect calls, by set and type */
  declare indirect: Map<string, ReadonlySet<string> | null>;
  constructor(fns: readonly AnyFn[], addressedInData: ReadonlySet<string>, meta?: ModuleTypes, tableFunctions?: readonly number[]) {
    this.byFn = new Map();
    this.count = new Map();
    this.data = addressedInData;
    this.types = meta;
    this.table = tableFunctions;
    this.indirect = new Map();
    for (const f of fns) this.update(f);
    const { writes, reads } = effectSets(fns, meta, tableFunctions);
    this.mods = writes;
    this.refs = reads;
  }
  /** what a call reaches by name in `sets`: a set, or null for anything */
  reach(v: V, sets: Map<number, Set<string> | null>): ReadonlySet<string> | null {
    if (directCall(v)) return sets.has(v.attrs.func) ? sets.get(v.attrs.func)! : NONE;
    if (indirectCall(v) && this.table && this.types) {
      const key = `${sets === this.mods ? 'w' : 'r'}${v.attrs.sig}`;
      if (this.indirect.has(key)) return this.indirect.get(key)!;
      const k = typeKey(this.types.types[v.attrs.sig as number]);
      let out: Set<string> | null = new Set<string>();
      for (const f of this.table) {
        if (typeKey(this.types.funcTypes[f]) !== k || !sets.has(f)) continue;
        const m = sets.get(f)!;
        if (m === null) {
          out = null;
          break;
        }
        for (const x of m) out.add(x);
      }
      this.indirect.set(key, out);
      return out;
    }
    return null;
  }
  /** v's access (accessOf), a call with what it may store to by name */
  access(v: V): Access {
    if (directCall(v) || indirectCall(v)) return { root: null, bytes: 0, mods: this.reach(v, this.mods) };
    return accessOf(v);
  }
  update(fn: AnyFn): void {
    for (const s of this.byFn.get(fn) ?? []) this.count.set(s, this.count.get(s)! - 1);
    const now = globalEscapes(fn);
    for (const s of now) this.count.set(s, (this.count.get(s) ?? 0) + 1);
    this.byFn.set(fn, now);
  }
  escaping(fn: AnyFn): (sym: string) => boolean {
    this.update(fn);
    return sym => this.data.has(sym) || (this.count.get(sym) ?? 0) > 0;
  }
}

const NONE: ReadonlySet<string> = new Set();
/** a function type, as a key */
const typeKey = (t: { params: readonly string[]; results: readonly string[] } | undefined): string => (t ? `${t.params.join(',')}->${t.results.join(',')}` : '?');

/**
 * What each function may store to (`writes`) and load from (`reads`) at a static object's own address, its callees'
 * accesses included (a fixpoint over the call graph). These sets only shrink while the optimizer runs (it removes
 * accesses, copies them within a function, and makes none to new objects), so sets made after inlining stay valid; an
 * object whose address escapes later is reached by every call anyway. A function that is not in `fns` (an import)
 * reaches none. An indirect call reaches what the table's functions of its type reach, given the table
 * (`tableFunctions`), otherwise any (null).
 */
function effectSets(fns: readonly AnyFn[], meta: ModuleTypes | undefined, tableFunctions: readonly number[] | undefined): { writes: Map<number, Set<string> | null>; reads: Map<number, Set<string> | null> } {
  const writes = new Map<number, Set<string> | null>();
  const reads = new Map<number, Set<string> | null>();
  const calls = new Map<number, number[]>();
  const byType = new Map<string, number[]>();
  if (tableFunctions && meta)
    for (const f of tableFunctions) {
      const k = typeKey(meta.funcTypes[f]);
      if (!byType.has(k)) byType.set(k, []);
      byType.get(k)!.push(f);
    }
  for (const f of fns) {
    const w = new Set<string>();
    const r = new Set<string>();
    const callees: number[] = [];
    let any = false;
    for (const v of f.values() as V[]) {
      if (directCall(v)) callees.push(v.attrs.func as number);
      else if (indirectCall(v)) {
        if (tableFunctions && meta) callees.push(...(byType.get(typeKey(meta.types[v.attrs.sig as number])) ?? []));
        else any = true;
      } else if (STORE_KINDS.has(v.kind) || v.kind === 'memory.fill' || v.kind === 'memory.copy') {
        const root = rootOf(v.args[0] as V);
        if (root.kind === 'global') w.add(root.base.attrs.sym as string);
        if (v.kind === 'memory.copy') {
          const src = rootOf(v.args[1] as V);
          if (src.kind === 'global') r.add(src.base.attrs.sym as string);
        }
      } else if (accessWidth(v) !== undefined) {
        const root = rootOf(v.args[0] as V);
        if (root.kind === 'global') r.add(root.base.attrs.sym as string);
      }
    }
    writes.set(f.meta.index as number, any ? null : w);
    reads.set(f.meta.index as number, any ? null : r);
    calls.set(f.meta.index as number, callees);
  }
  for (const sets of [writes, reads])
    for (let changed = true; changed; ) {
      changed = false;
      for (const [i, cs] of calls) {
        const m = sets.get(i)!;
        if (m === null) continue;
        for (const c of cs) {
          if (!sets.has(c)) continue; // an import
          const mc = sets.get(c)!;
          if (mc === null) {
            sets.set(i, null);
            changed = true;
            break;
          }
          for (const x of mc)
            if (!m.has(x)) {
              m.add(x);
              changed = true;
            }
        }
      }
    }
  return { writes, reads };
}

/** the parts of a module's description effectSets reads */
export interface ModuleTypes {
  types: readonly { params: readonly string[]; results: readonly string[] }[];
  funcTypes: readonly { params: readonly string[]; results: readonly string[] }[];
}

/**
 * whether two accesses may touch a common byte; `escaping` the function's escaping slots, `globalEscapes` (a whole
 * program only) the test of whether a static object's address escapes
 */
export function mayAlias(a: Access, b: Access, fn: AnyFn, escaping: Set<V>, globalEscapes?: (sym: string) => boolean): boolean {
  const ra = a.root,
    rb = b.root;
  if (!ra || !rb) {
    // a call or another write of unknown extent: it reaches every object whose address escaped, and a call those
    // static objects it may store to by name
    const r = ra ?? rb;
    const w = ra ? b : a;
    if (r && r.kind === 'slot' && !escaping.has(r.base)) return false;
    if (r && r.kind === 'global' && globalEscapes && w.mods && !globalEscapes(r.base.attrs.sym) && !w.mods.has(r.base.attrs.sym)) return false;
    return true;
  }
  const object = (r: Root) => r.kind === 'global' || r.kind === 'slot';
  if (ra.base === rb.base || (ra.kind === 'global' && rb.kind === 'global' && ra.base.attrs.sym === rb.base.attrs.sym)) {
    if (ra.offset === null || rb.offset === null) return true;
    return ra.offset < rb.offset + b.bytes && rb.offset < ra.offset + a.bytes;
  }
  if (object(ra) && object(rb)) return false;
  // a static object no pointer reaches is accessed only at its own address
  if (globalEscapes && ((ra.kind === 'global' && !globalEscapes(ra.base.attrs.sym)) || (rb.kind === 'global' && !globalEscapes(rb.base.attrs.sym)))) return false;
  // a slot that does not escape is reached only through its own address
  if ((ra.kind === 'slot' && !escaping.has(ra.base)) || (rb.kind === 'slot' && !escaping.has(rb.base))) return false;
  const noalias = (r: Root) => r.kind === 'param' && !!(fn.meta.paramFacts as ({ noalias?: boolean } | undefined)[] | undefined)?.[r.base.attrs.index]?.noalias;
  if (noalias(ra) || noalias(rb)) return false;
  return true;
}
