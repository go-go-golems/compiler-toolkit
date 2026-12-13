// opt/licm.ts — loop-invariant code motion on mid (design §7.1: ctk-c's tree licm.ts, rewritten on SSA with natural
// loops and preheaders).
//
// Every natural loop gets a preheader (a block of its own between the loop and its outside predecessors, made when
// there is none). Then, innermost loops first, a value of the loop moves to the preheader when its operands are
// defined outside the loop (or moved already) and:
//
//   - it is pure and has operands (constants stay where they are: the backends fold them into instructions and do not
//     rematerialize one that lives across a loop; a constant operand of a value that moves is copied with it);
//   - or it is a load that is not volatile, its address invariant, no store or call in the loop may write what it
//     reads (alias.ts), and it may run where it did not before: it is `nontrap`, or an access out of bounds is
//     undefined behaviour (OptOptions.memoryUB, C) and the load's block dominates every block the loop leaves from,
//     so it runs whenever the loop is left: a program in which the moved load would fault had undefined behaviour
//     already; or it reads inside a static object at a constant offset (`global.addr` plus constants within its
//     size), which cannot fault, so it moves out of a block the loop does not always run (speculatively: doomgeneric's
//     cmap_to_fb reads its scaling factor in one arm of an if).
//   In a whole program a store through a pointer does not write a static object whose address does not escape
//     (alias.ts), so such loads also move out of loops that store through pointers.
//
// Values that may trap (divisions) do not move: the loop might not have reached them. Pure values with facts may
// move: a violated `nsw` makes POISON, which reaches nothing it did not reach before.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, Loop } from '@go-go-golems/compiler-toolkit';
import { typedParams } from '../ir.ts';
import type { MidType } from '../ir.ts';
import { LOADS } from '../opcodes.ts';
import { accessOf, escapingSlots, mayAlias } from './alias.ts';
import type { Access } from './alias.ts';
import { copyValue, edgesOf, incomingEdges, paramType } from './util.ts';
import type { AnyBlock, AnyFn, OptOptions, V } from './util.ts';

const LOAD_KINDS: ReadonlySet<string> = new Set(LOADS);
/** a pure value without operands: a constant, a static object's or a function's address */
const constLike = (v: V): boolean => v.pure && !v.args.length;

/** an access inside a static object at a constant offset: it cannot fault */
const inObject = (a: Access): boolean =>
  a.root?.kind === 'global' && a.root.offset !== null && a.root.offset >= 0 && a.root.offset + a.bytes <= (a.root.base.attrs.size as number);

/** give every loop a preheader; whether any was made */
export function ensurePreheaders(fn: AnyFn): boolean {
  let made = false;
  const loops = fn.get(tk.std.loops) as { all: Loop<AnyBlock>[] };
  const headers = loops.all.filter(L => !L.preheader).map(L => ({ H: L.header, body: new Set(L.body) }));
  if (!headers.length) return false;
  const inc = incomingEdges(fn);
  for (const { H, body } of headers) {
    const outside = inc.get(H)!.filter(([t]) => !body.has(t.block as AnyBlock));
    if (!outside.length) continue;
    const P = fn.addBlock(`${H.name}.ph`, { before: H === fn.entry ? undefined : H });
    const b = fn.builder(P) as unknown as AnyBuilder;
    const ps = typedParams(b, P, (H.params as V[]).map(p => paramType(p) as MidType));
    for (const [t, k] of outside) t.setEdge(k, P.to(...edgesOf(t)[k]!.args));
    b.jump(H.to(...ps));
    made = true;
  }
  return made;
}

/** move the invariant values of fn's loops to their preheaders; the number moved */
export function licmFunction(fn: AnyFn, opts: OptOptions = {}): number {
  if (fn.entry.preds.length) return 0; // the entry is a loop header: no block can come before it
  ensurePreheaders(fn);
  const loops = fn.get(tk.std.loops) as { innermostFirst(): Loop<AnyBlock>[] };
  const dom = tk.std.dominators(fn);
  const { rpo } = tk.std.depthFirst(fn) as { rpo: AnyBlock[] };
  const order = new Map(rpo.map((b, i) => [b, i]));
  let escaping: Set<V> | null = null;
  const globals = opts.globals?.escaping(fn);
  let moved = 0;
  for (const L of loops.innermostFirst()) {
    const P = L.preheader;
    if (!P) continue;
    const body = new Set(L.body);
    const blocks = [...L.body].sort((a, b) => order.get(a)! - order.get(b)!);
    // what the loop may write: its stores, bulk ops and calls (a call reaches only slots whose address escapes, and in
    // a whole program the static objects it may store to by name)
    const writes: Access[] = [];
    for (const B of blocks)
      for (const v of B.values() as V[]) {
        const e = v.spec.effect;
        if (e === 'call' || (e === 'write' && v.kind !== 'stack.slot' && v.kind !== 'frame.enter' && v.kind !== 'global.set'))
          writes.push(opts.globals ? opts.globals.access(v) : accessOf(v));
      }
    const exiting = blocks.filter(B => (B.succs as AnyBlock[]).some(s => !body.has(s)));
    const inside = (x: V) => !!x.block && body.has(x.block as AnyBlock);
    const pb = () => fn.builder(P.terminator as V) as unknown as AnyBuilder;
    for (const B of blocks)
      for (const v of [...(B.values() as V[])]) {
        if (v.erased || !v.args.length || v.kind === 'arg' || v.op.terminator) continue;
        let ok = v.pure;
        if (!ok && LOAD_KINDS.has(v.kind) && !v.attrs.volatile) {
          const a = accessOf(v);
          if (v.attrs.nontrap || inObject(a) || (opts.memoryUB && exiting.length && exiting.every(E => dom.dominates(B, E)))) {
            escaping ??= escapingSlots(fn);
            ok = writes.every(w => !mayAlias(a, w, fn, escaping!, globals));
          }
        }
        if (!ok) continue;
        const args = v.args as V[];
        if (args.some(a => inside(a) && !constLike(a))) continue;
        // constant operands inside the loop (constants, static addresses): copies in the preheader
        args.forEach((a, i) => {
          if (inside(a)) v.setArg(i, copyValue(pb(), a, x => x));
        });
        v.moveTo(P);
        moved++;
      }
  }
  return moved;
}

export const licm = (opts: OptOptions = {}) =>
  tk
    .pass('licm')
    .doc({ summary: 'loop-invariant values (and loads nothing in the loop writes) to the loop preheaders' })
    .run(fn => void licmFunction(fn as AnyFn, opts));
