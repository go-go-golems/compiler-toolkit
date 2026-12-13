// opt/sr.ts — strength reduction of induction-variable addresses on mid (design §7.1: ctk-c's tree sr.ts, on SSA). In
// `do i++; while (v[i] < pivot);` the address `v + (i << 2)` is a shift and an add in every iteration; walking a
// pointer instead (`p += 4`) is one add, and the access reads p itself.
//
// A loop header's i32 parameter i is an induction variable when every back edge passes i itself or `i + c` (c a
// constant, per edge). An address of the loop `ptr.add(X, z)` with X invariant (defined outside the loop, or a
// constant-like value copied with it) and z one of i, i + d, i << k, (i + d) << k (k ≤ 3, d a constant) becomes the
// header's new parameter p plus d << k, where p enters as `X + (i0 << k)` from the preheader and each back edge passes
// `p + (c << k)`. Exact in wrapping arithmetic: p = X + (i << k) on every entry of the header (shifting and adding are
// linear modulo 2^32), so p + (d << k) = X + ((i + d) << k) everywhere in the loop. One pointer per (X, k) and
// induction variable, at most MAX_POINTERS per loop (each is a register through the whole loop).
//
// Only where the loop reads i nowhere else (as ctk-c's sr.ts): apart from those addresses, i and its sums i + d may
// only feed the back edges (as i's next value) and the edges that leave the loop. The targets' check passes derive the
// range of an index a loop's condition bounds and drop the address's bounds check; a pointer walked in its place has
// no such range (sha256's schedule loop lost 12% on RV32 that way), and a counted loop's vectorizer and unroller want
// the index. The new values carry no facts, but `p + (d << k)` for an address that was `inbounds` is `nuw` when
// 0 < d << k ≤ OptOptions.lowestObject (the address is in an object, which lies at or above that).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, Loop } from '@go-go-golems/compiler-toolkit';
import { typedParams } from '../ir.ts';
import { ensurePreheaders } from './licm.ts';
import { copyValue, edgesOf, i32Of, incomingEdges, paramType } from './util.ts';
import type { AnyBlock, AnyFn, OptOptions, V } from './util.ts';

/** at most this many pointers made per loop */
export const MAX_POINTERS = 4;

interface Address {
  /** the ptr.add */
  q: V;
  X: V;
  k: number;
  d: number;
}

/** strength-reduce the addresses of fn's loops; the number of addresses replaced */
export function srFunction(fn: AnyFn, opts: OptOptions = {}): number {
  if (fn.entry.preds.length) return 0;
  ensurePreheaders(fn);
  const loops = fn.get(tk.std.loops) as { innermostFirst(): Loop<AnyBlock>[] };
  const lowest = opts.lowestObject ?? 0;
  let replaced = 0;
  for (const L of loops.innermostFirst()) {
    const H = L.header,
      P = L.preheader;
    if (!P || (P.terminator as V).kind !== 'jump') continue;
    const body = new Set(L.body);
    const inside = (x: V) => !!x.block && body.has(x.block as AnyBlock);
    const invariant = (x: V) => !inside(x) || (x.pure && !x.args.length);
    const inc = incomingEdges(fn).get(H)!;
    const back = inc.filter(([t]) => body.has(t.block as AnyBlock));
    let made = 0;
    for (const [j, i] of (H.params as V[]).entries()) {
      if (made >= MAX_POINTERS) break;
      if (paramType(i) !== 'i32') continue;
      // the step of each back edge
      const steps: number[] = [];
      for (const [t, k] of back) {
        const a = edgesOf(t)[k]!.args[j]!;
        const c = a === i ? 0 : a.kind === 'i32.add' && a.args[0] === i ? i32Of(a.args[1] as V) : null;
        if (c === null) break;
        steps.push(c);
      }
      if (steps.length !== back.length) continue;
      const found = addresses(i, j, H, body, inside, invariant);
      if (!found?.length) continue;
      // one pointer per (X, k)
      const groups = new Map<string, Address[]>();
      for (const a of found) {
        const key = `${a.X.id}/${a.k}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(a);
      }
      for (const g of groups.values()) {
        if (made >= MAX_POINTERS) break;
        made++;
        const { X, k } = g[0]!;
        const [p] = typedParams(fn.builder(H) as unknown as AnyBuilder, H, ['ptr']);
        // the entry: X + (i0 << k), in the preheader
        const pt = P.terminator as V;
        const pb = fn.builder(pt) as unknown as AnyBuilder;
        const i0 = edgesOf(pt)[0]!.args[j]!;
        const x0 = inside(X) ? copyValue(pb, X, y => y) : X;
        const p0 = pb['ptr.add'](x0, k ? pb['i32.shl'](i0, pb['i32.const'](k)) : i0);
        for (const [t, e] of inc) {
          const edge = edgesOf(t)[e]!;
          let next: V = p0;
          if (body.has(t.block as AnyBlock)) {
            const c = steps[back.findIndex(([u, f]) => u === t && f === e)]!;
            const b = fn.builder(t) as unknown as AnyBuilder;
            next = c ? b['ptr.add'](p, b['i32.const']((c << k) | 0)) : p;
          }
          t.setEdge(e, H.to(...edge.args, next));
        }
        // the addresses
        for (const a of g) {
          const off = (a.d << k) | 0;
          let r: V = p;
          if (off) {
            const b = fn.builder(a.q) as unknown as AnyBuilder;
            r = b['ptr.add'](p, b['i32.const'](off), a.q.attrs.inbounds && off > 0 && off <= lowest ? { nuw: true } : {});
          }
          a.q.replaceWith(r);
          replaced++;
        }
      }
    }
  }
  return replaced;
}

/**
 * The addresses `ptr.add(X, z)` of the loop that read the header's parameter i (at index j), if i is read nowhere
 * else in the loop (the header); null when it is.
 */
function addresses(i: V, j: number, H: AnyBlock, body: Set<AnyBlock>, inside: (x: V) => boolean, invariant: (x: V) => boolean): Address[] | null {
  const out: Address[] = [];
  // a terminator's use of x: only as an argument of the back edge at i's index, or of an edge that leaves the loop
  const edgeUse = (t: V, x: V): boolean => {
    const own = t.kind === 'ret' ? (t.args as V[]) : ((t.own as V[] | undefined) ?? []);
    if (own.includes(x)) return false;
    return edgesOf(t).every(e => (e.block === H ? e.args.every((a, n) => a !== x || n === j) : !body.has(e.block) || !e.args.includes(x)));
  };
  // every use of z (i, i + d, or one of them shifted by k) in the loop is allowed
  const ok = (z: V, k: number, d: number): boolean => {
    for (const u of z.uses as V[]) {
      if (!inside(u)) continue;
      if (u.kind === 'ptr.add' && u.args[1] === z && u.args[0] !== z && invariant(u.args[0] as V)) out.push({ q: u, X: u.args[0] as V, k, d });
      else if (k === 0 && u.kind === 'i32.shl' && u.args[0] === z) {
        const s = i32Of(u.args[1] as V);
        if (s === null || s < 1 || s > 3 || !ok(u, s, d)) return false;
      } else if (z === i && u.kind === 'i32.add' && u.args[0] === i && i32Of(u.args[1] as V) !== null) {
        if (!ok(u, 0, i32Of(u.args[1] as V)!)) return false;
      } else if (u.op.terminator) {
        if (!edgeUse(u, z)) return false;
      } else return false;
    }
    return true;
  };
  return ok(i, 0, 0) ? out : null;
}

export const sr = (opts: OptOptions = {}) =>
  tk
    .pass('sr')
    .doc({ summary: 'addresses X + (i << k) of an induction variable i walked as pointers' })
    .run(fn => void srFunction(fn as AnyFn, opts));
