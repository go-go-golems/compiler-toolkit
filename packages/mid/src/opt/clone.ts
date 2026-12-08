// opt/clone.ts — copying a loop of a function on tk.frag.edges (mid), for loop versioning.
//
// A copy of a loop has a copy of each of its blocks and values; edges between the loop's blocks go between the copies,
// edges that leave the loop go to the same exit blocks with the copies' arguments. Values of the loop that are used
// outside it then have two definitions; `cloneLoop` makes them parameters of the loop's single exit block (each edge
// passes its own copy), which is possible when every predecessor of that block is in the loop. Otherwise it refuses.

import type { AnyBuilder, AnyValue, Block, Fn, Loop } from '@go-go-golems/compiler-toolkit';
import { ARG_TYPE, typedParams } from '../ir.ts';
import type { ValType } from '../module.ts';

type V = AnyValue;
type AnyBlock = Block<any>;
interface EdgeOf {
  block: AnyBlock;
  args: V[];
}

/** a block's terminator edges */
const edgesOf = (b: AnyBlock): EdgeOf[] => ((b.terminator as V | null)?.edges as EdgeOf[] | undefined) ?? [];

/**
 * The loop's preheader: the single block outside the loop that branches to its header, with a jump. Made when missing:
 * a new block takes over every entering edge (with the header's parameters as its own) and jumps to the header.
 */
export function ensurePreheader(fn: Fn<any>, L: Loop<AnyBlock>): AnyBlock {
  if (L.preheader && (L.preheader.terminator as V).kind === 'jump') return L.preheader;
  const H = L.header;
  const P = fn.addBlock(`${H.name}.pre`, { before: H });
  const types = (H.params as V[]).map(p => ARG_TYPE.get(p) as ValType);
  const ps = typedParams(fn.builder(P) as unknown as AnyBuilder, P, types);
  for (const b of [...fn.blocks]) {
    if (L.body.includes(b) || b === P) continue;
    const t = b.terminator as V | null;
    if (!t || !t.targets) continue;
    (t.edges as EdgeOf[]).forEach((e, k) => {
      if (e.block === H) t.setEdge(k, P.to(...e.args));
    });
  }
  (fn.builder(P) as unknown as AnyBuilder).jump(H.to(...ps));
  return P;
}

export interface LoopCopy {
  /** original block → its copy */
  blocks: Map<AnyBlock, AnyBlock>;
  /** original value → its copy (every value but terminators, also those without a result) */
  values: Map<V, V>;
  header: AnyBlock;
}

/** the values of the loop with a use outside it (other than as arguments of the loop's own edges) */
function usedOutside(L: Loop<AnyBlock>): V[] {
  const out: V[] = [];
  for (const b of L.body)
    for (const v of b.values() as V[]) if (v.uses.some((u: V) => !L.body.includes(u.block!))) out.push(v);
  return out;
}

/** whether cloneLoop can copy this loop (see the file's header) */
export function canClone(L: Loop<AnyBlock>): boolean {
  const outside = usedOutside(L);
  if (!outside.length) return true;
  if (L.exits.length !== 1) return false;
  if (outside.some(v => !['i32', 'i64', 'f32', 'f64', 'v128', 'funcref', 'externref', 'exnref'].includes(v.type))) return false;
  return L.exits[0].preds.every((p: AnyBlock) => L.body.includes(p));
}

/** build a copy of v at b with mapped arguments (not a terminator) */
function copyValue(b: AnyBuilder, v: V, map: (x: V) => V): V {
  const args = (v.args as V[]).map(map);
  const names = v.op.attrNames as string[];
  const attrs: Record<string, unknown> = {};
  for (const n of names) if ((v.attrs as Record<string, unknown>)[n] !== undefined) attrs[n] = (v.attrs as Record<string, unknown>)[n];
  return names.length ? (b as any)[v.kind](...args, attrs) : (b as any)[v.kind](...args);
}

/** copy a terminator with mapped operands and mapped targets */
function copyTerminator(b: AnyBuilder, t: V, map: (x: V) => V, target: (blk: AnyBlock) => AnyBlock): void {
  const edges = (t.edges as EdgeOf[]).map(e => target(e.block).to(...e.args.map(map)));
  const own = (t.own as V[]).map(map);
  switch (t.kind) {
    case 'jump':
      return void b.jump(edges[0]);
    case 'br':
      return void b.br(own[0], edges[0], edges[1]);
    case 'switch': {
      const cases: number[] = t.attrs.cases;
      return void b.switch(own[0], cases.map((k, i) => [k, edges[i]]), edges[edges.length - 1]);
    }
    case 'ret':
      return void b.ret(...(t.args as V[]).map(map));
    case 'unreachable':
      return void (b as any).unreachable();
  }
  throw new Error(`cloneLoop: no copy for terminator ${t.kind}`);
}

/** Copy loop L (canClone(L) must hold). The copy is not reached from anywhere yet: the caller branches to its header. */
export function cloneLoop(fn: Fn<any>, L: Loop<AnyBlock>, rpo: AnyBlock[]): LoopCopy {
  const order = rpo.filter(b => L.body.includes(b));
  const blocks = new Map<AnyBlock, AnyBlock>();
  const values = new Map<V, V>();
  let last = order[order.length - 1];
  for (const b of order) {
    const c = fn.addBlock(`${b.name}.v`, { after: last });
    last = c;
    blocks.set(b, c);
  }
  const map = (x: V): V => values.get(x) ?? x;
  const target = (b: AnyBlock): AnyBlock => blocks.get(b) ?? b;
  // parameters first: back edges pass values defined later in the loop
  for (const b of order) {
    const c = blocks.get(b)!;
    const ps = b.params as V[];
    const cs = typedParams(fn.builder(c) as unknown as AnyBuilder, c, ps.map(p => ARG_TYPE.get(p) as ValType));
    ps.forEach((p, i) => values.set(p, cs[i]));
  }
  const pending: [V, AnyBuilder][] = [];
  for (const b of order) {
    const bb = fn.builder(blocks.get(b)!) as unknown as AnyBuilder;
    for (const v of b.values() as V[]) {
      if (v.kind === 'arg') continue;
      if (v.op.terminator) {
        pending.push([v, bb]);
        continue;
      }
      values.set(v, copyValue(bb, v, map));
    }
  }
  for (const [t, bb] of pending) copyTerminator(bb, t, map, target);

  // values used outside the loop: parameters of the single exit block, one argument per edge
  const outside = usedOutside(L);
  if (outside.length) {
    const E = L.exits[0];
    const types = outside.map(v => v.type as ValType);
    const ps = typedParams(fn.builder(E) as unknown as AnyBuilder, E, types);
    outside.forEach((v, i) => {
      for (const u of [...new Set(v.uses as V[])]) {
        if (L.body.includes(u.block!) || [...blocks.values()].includes(u.block!)) continue;
        (u.args as V[]).forEach((a, j) => a === v && u.setArg(j, ps[i]));
      }
    });
    for (const b of [...L.body, ...blocks.values()]) {
      const t = b.terminator as V;
      (t.edges as EdgeOf[]).forEach((e, k) => {
        if (e.block !== E) return;
        const inCopy = [...blocks.values()].includes(b);
        const extra = outside.map(v => (inCopy ? map(v) : v));
        // the edge's arguments: the old ones (the copy's are mapped already), then those of the new parameters
        t.setEdge(k, E.to(...e.args, ...extra));
      });
    }
  }
  return { blocks, values, header: blocks.get(L.header)! };
}
