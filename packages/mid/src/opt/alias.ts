// opt/alias.ts — the basic alias analysis of design §4.3, for the passes that move or merge memory accesses (licm.ts):
//
//   - an address's root is found by walking `ptr.add` chains back: a static object (`global.addr`, by its symbol), a
//     frame slot (`stack.slot`), a parameter (with its `noalias` fact), or anything else (a load, a call, an integer);
//   - distinct roots that are objects do not alias: two static objects, a static object and a slot, two slots;
//   - a slot whose address does not escape (it only feeds addresses of loads and stores, through `ptr.add`) is written
//     by no call and aliases no address of unknown root;
//   - a `noalias` parameter (C's `restrict`) aliases nothing that is not based on it;
//   - the same root at constant offsets whose byte ranges do not overlap does not alias.
// Anything else may alias. TBAA is not done (design §4.3: deferred).

import { accessWidth } from '../ir.ts';
import { STORES } from '../opcodes.ts';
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
}

export function accessOf(v: V): Access {
  const w = accessWidth(v);
  if (w === undefined) return { root: null, bytes: 0 };
  const r = rootOf(v.args[0] as V);
  return { root: r.offset === null ? r : { ...r, offset: r.offset + (v.attrs.offset as number) }, bytes: w };
}

/** whether two accesses may touch a common byte; `escaping` the function's escaping slots */
export function mayAlias(a: Access, b: Access, fn: AnyFn, escaping: Set<V>): boolean {
  const ra = a.root,
    rb = b.root;
  if (!ra || !rb) {
    // a call or bulk op: it reaches every object whose address escaped
    const r = ra ?? rb;
    return !(r && r.kind === 'slot' && !escaping.has(r.base));
  }
  const object = (r: Root) => r.kind === 'global' || r.kind === 'slot';
  if (ra.base === rb.base || (ra.kind === 'global' && rb.kind === 'global' && ra.base.attrs.sym === rb.base.attrs.sym)) {
    if (ra.offset === null || rb.offset === null) return true;
    return ra.offset < rb.offset + b.bytes && rb.offset < ra.offset + a.bytes;
  }
  if (object(ra) && object(rb)) return false;
  // a slot that does not escape is reached only through its own address
  if ((ra.kind === 'slot' && !escaping.has(ra.base)) || (rb.kind === 'slot' && !escaping.has(rb.base))) return false;
  const noalias = (r: Root) => r.kind === 'param' && !!(fn.meta.paramFacts as ({ noalias?: boolean } | undefined)[] | undefined)?.[r.base.attrs.index]?.noalias;
  if (noalias(ra) || noalias(rb)) return false;
  return true;
}
