// opt/promote.ts — scalar promotion of static objects in loops (CTK-015 phase 4b; LLVM's LICM promotion, GCC's store
// motion): a loop that loads and stores one word of a static object, which nothing else in the loop can reach, keeps
// the word in a value instead: one load before the loop (in the preheader), the loop's loads and stores as SSA values
// (block parameters where paths meet, at the header for the next iteration), and one store on each edge that leaves
// the loop.
//
// Doom's renderer keeps its state in globals: R_RenderSegLoop steps rw_x, rw_scale, topfrac and bottomfrac for every
// column, and loaded and stored each of them several times per column; GCC keeps them in registers (with type-based
// aliasing; here the whole-program rule of alias.ts says the same for objects whose address does not escape).
//
// A location qualifies (only in a whole program, OptOptions.wholeProgram) when:
//   - it is a static object whose address does not escape (alias.ts), at a constant offset, read and written in the
//     loop only by plain (not volatile) loads and stores of one full-width kind (i32, i64, f32 or f64) at exactly that
//     offset, and no other access of the loop names the object (another offset, another width, a bulk op);
//   - at least one of the loop's stores writes it (a loop that only reads it is LICM's);
//   - no other write of the loop may alias it, and no call of the loop may store to it or load from it (alias.ts's read
//     and write sets: a callee that reads the object must see it in memory).
// The load before the loop cannot fault (the location is inside its object). Each exit block gets the store; an exit
// block that the loop does not own (it has predecessors outside the loop) gets a block of its own on each edge from
// the loop first. On a path that did not store, the store writes back the value loaded.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, Loop } from '@go-go-golems/compiler-toolkit';
import { typedParams } from '../ir.ts';
import type { MidType } from '../ir.ts';
import { SsaBuilder } from '../ssa.ts';
import { accessOf, escapingSlots, mayAlias, rootOf } from './alias.ts';
import type { Access, GlobalEscapes } from './alias.ts';
import { ensurePreheaders } from './licm.ts';
import { edgesOf, paramType } from './util.ts';
import type { AnyBlock, AnyFn, OptOptions, V } from './util.ts';

/** the full-width scalar loads and stores, by the type they move */
const PAIRS: Record<string, { load: string; store: string }> = {
  i32: { load: 'i32.load', store: 'i32.store' },
  i64: { load: 'i64.load', store: 'i64.store' },
  f32: { load: 'f32.load', store: 'f32.store' },
  f64: { load: 'f64.load', store: 'f64.store' },
};
const TYPE_OF: Record<string, string> = Object.fromEntries(Object.entries(PAIRS).flatMap(([t, p]) => [[p.load, t], [p.store, t]]));
/** at most this many locations promoted per loop */
const PROMOTE_MAX = 8;

interface Location {
  sym: string;
  /** byte offset from the object's address */
  off: number;
  type: string;
  base: V;
  loads: V[];
  stores: V[];
  bad: boolean;
}

/** promote the qualifying locations of fn's loops (see the header); the number promoted */
export function promoteFunction(fn: AnyFn, opts: OptOptions = {}): number {
  const globals = opts.globals;
  if (!globals || fn.entry.preds.length) return 0;
  ensurePreheaders(fn);
  let promoted = 0;
  // loops change as locations are promoted (exit blocks are made): one loop at a time, innermost first
  for (let again = true, guard = 0; again && guard < 64; guard++) {
    again = false;
    const loops = (fn.get(tk.std.loops) as { innermostFirst(): Loop<AnyBlock>[] }).innermostFirst();
    for (const L of loops) {
      const n = promoteLoop(fn, L, globals);
      if (n) {
        promoted += n;
        again = true;
        break;
      }
    }
  }
  return promoted;
}

/** the access of a value that may write or call (alias.ts, with call sets) */
function writeAccess(v: V, globals: GlobalEscapes): Access | null {
  const e = v.spec.effect;
  if (e === 'call') return globals.access(v);
  if (e === 'write' && v.kind !== 'stack.slot' && v.kind !== 'frame.enter' && v.kind !== 'global.set') return accessOf(v);
  return null;
}

function promoteLoop(fn: AnyFn, L: Loop<AnyBlock>, globals: GlobalEscapes): number {
  const P = L.preheader;
  if (!P || (P.terminator as V).kind !== 'jump') return 0;
  const body = new Set(L.body);
  const escapes = globals.escaping(fn);
  // the static objects the loop names, by location
  const locs = new Map<string, Location>();
  const bySym = new Map<string, Location[]>();
  const writes: { v: V; acc: Access }[] = [];
  const calls: V[] = [];
  for (const B of L.body)
    for (const v of B.values() as V[]) {
      const w = writeAccess(v, globals);
      if (w) writes.push({ v, acc: w });
      if (v.spec.effect === 'call') calls.push(v);
      const isAccess = TYPE_OF[v.kind] !== undefined || /load|store|memory\.(fill|copy)/.test(v.kind);
      if (!isAccess || !v.args.length) continue;
      for (const a of v.kind === 'memory.copy' ? [v.args[0], v.args[1]] : [v.args[0]]) {
        const r = rootOf(a as V);
        if (r.kind !== 'global') continue;
        const sym = r.base.attrs.sym as string;
        const off = r.offset === null ? null : r.offset + ((v.attrs.offset as number | undefined) ?? 0);
        const plain = TYPE_OF[v.kind] !== undefined && !v.attrs.volatile && a === v.args[0] && !(v.kind.endsWith('store') && v.args[1] === a);
        const key = `${sym}|${off}|${TYPE_OF[v.kind]}`;
        let loc = locs.get(key);
        if (!loc) {
          loc = { sym, off: off ?? 0, type: TYPE_OF[v.kind] ?? '', base: r.base, loads: [], stores: [], bad: false };
          locs.set(key, loc);
          if (!bySym.has(sym)) bySym.set(sym, []);
          bySym.get(sym)!.push(loc);
        }
        if (!plain || off === null) loc.bad = true;
        else if (v.kind.endsWith('store')) loc.stores.push(v);
        else loc.loads.push(v);
      }
    }
  const escaping = escapingSlots(fn);
  const chosen: Location[] = [];
  for (const [sym, ls] of bySym) {
    if (ls.length !== 1 || escapes(sym)) continue; // one location of the object, of one kind
    const loc = ls[0]!;
    if (loc.bad || !loc.stores.length || loc.off < 0 || loc.off + (loc.type.endsWith('64') ? 8 : 4) > (loc.base.attrs.size as number)) continue;
    const acc: Access = { root: { base: loc.base, kind: 'global', offset: loc.off }, bytes: loc.type.endsWith('64') ? 8 : 4 };
    const own = new Set(loc.stores);
    if (writes.some(w => !own.has(w.v) && mayAlias(acc, w.acc, fn, escaping, escapes))) continue;
    if (calls.some(c => {
      const m = globals.reach(c, globals.mods), r = globals.reach(c, globals.refs);
      return m === null || r === null || m.has(sym) || r.has(sym);
    })) continue;
    chosen.push(loc);
    if (chosen.length >= PROMOTE_MAX) break;
  }
  if (!chosen.length) return 0;

  // exits the loop owns: an edge to a block with predecessors outside the loop goes through a block of its own
  for (const E of [...L.exits]) {
    if ((E.preds as AnyBlock[]).every(p => body.has(p))) continue;
    for (const B of L.body) {
      const t = B.terminator as V;
      edgesOf(t).forEach((e, k) => {
        if (e.block !== E) return;
        const X = fn.addBlock(`${E.name}.x`, { before: E });
        const bx = fn.builder(X) as unknown as AnyBuilder;
        const ps = typedParams(bx, X, (E.params as V[]).map(p => paramType(p) as MidType));
        bx.jump(E.to(...ps));
        t.setEdge(k, X.to(...e.args));
      });
    }
  }
  const loops = fn.get(tk.std.loops) as { all: Loop<AnyBlock>[] };
  const L2 = loops.all.find(l => l.header === L.header)!;
  const region = new Set<AnyBlock>([...L2.body, ...L2.exits]);
  const { rpo } = tk.std.depthFirst(fn) as { rpo: AnyBlock[] };
  const order = rpo.filter(b => region.has(b));

  // the SSA updater, with blocks sealed as their predecessors are filled (Braun et al.): the loop's header waits for
  // its latches
  const s = SsaBuilder.updater(fn);
  s.sealed.clear();
  s.sealed.add(P);
  const filled = new Set<AnyBlock>([P]);
  const pb = fn.builder(P.terminator as V) as unknown as AnyBuilder;
  const vars = chosen.map(loc => {
    const x = s.addVar(loc.type as MidType);
    const ga = pb['global.addr']({ ...loc.base.attrs });
    s.writeVar(x, P, pb[PAIRS[loc.type]!.load](ga, { offset: loc.off, align: loc.type.endsWith('64') ? 3 : 2 }));
    return x;
  });
  const sealIfReady = (B: AnyBlock) => {
    if (!s.sealed.has(B) && (B.preds as AnyBlock[]).every(p => filled.has(p))) s.seal(B);
  };
  const exits = new Set(L2.exits);
  for (const B of order) {
    sealIfReady(B);
    if (exits.has(B)) {
      // the stores the loop no longer makes, at the start of its exit
      const first = (B.values() as V[]).find(v => v.kind !== 'arg')!;
      const bb = fn.builder(first) as unknown as AnyBuilder;
      chosen.forEach((loc, i) => {
        const val = s.readVar(vars[i]!, B);
        bb[PAIRS[loc.type]!.store](bb['global.addr']({ ...loc.base.attrs }), val, { offset: loc.off, align: loc.type.endsWith('64') ? 3 : 2 });
      });
    } else {
      const loadsHere = new Map<V, number>();
      const storesHere = new Map<V, number>();
      chosen.forEach((loc, i) => {
        for (const l of loc.loads) if (l.block === B) loadsHere.set(l, i);
        for (const st of loc.stores) if (st.block === B) storesHere.set(st, i);
      });
      for (const v of [...(B.values() as V[])]) {
        const li = loadsHere.get(v);
        if (li !== undefined) v.replaceWith(s.readVar(vars[li]!, B));
        const si = storesHere.get(v);
        if (si !== undefined) {
          s.writeVar(vars[si]!, B, v.args[1] as V);
          v.erase();
        }
      }
    }
    filled.add(B);
    for (const S of (B.succs as AnyBlock[])) if (region.has(S)) sealIfReady(S);
  }
  return chosen.length;
}
