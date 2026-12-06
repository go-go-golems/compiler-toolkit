// edges.ts — what the backend does with tk.frag.edges' block parameters, target-independently:
//   - splitCriticalEdges: an edge with arguments from a block with several successors to a block with several
//     incoming edges gets a block of its own, so its copies have a place (before allocation);
//   - edgeCopyPlace: where the copies of an edge go after allocation (the end of the predecessor, or the start of the
//     successor);
//   - sequentialize: a parallel copy as a sequence of moves, with a scratch register to break cycles.

import type { AnyBuilder, AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';

type AnyFn = Fn<any>;
type AnyBlock = Block<any>;
interface EdgeOf {
  block: AnyBlock;
  args: AnyValue[];
}

/** the incoming edges of every block, as (terminator, edge index) */
export function incomingEdges(fn: AnyFn): Map<AnyBlock, { t: AnyValue; k: number }[]> {
  const m = new Map<AnyBlock, { t: AnyValue; k: number }[]>(fn.blocks.map(b => [b, []]));
  for (const b of fn.blocks) {
    const t = b.terminator as AnyValue | null;
    if (!t || !t.targets) continue;
    t.targets.forEach((s: AnyBlock, k: number) => m.get(s)!.push({ t, k }));
  }
  return m;
}

/**
 * Whether the copies of the edges into `s` can go at the start of `s`: every incoming edge comes from the same
 * terminator and passes the same arguments (one predecessor, or a switch whose cases share a target).
 */
function oneSource(ins: { t: AnyValue; k: number }[]): boolean {
  if (!ins.length) return false;
  const t = ins[0].t;
  if (ins.some(e => e.t !== t)) return false;
  const edges = t.edges as EdgeOf[];
  const a = edges[ins[0].k].args;
  return ins.every(e => {
    const b = edges[e.k].args;
    return b.length === a.length && b.every((x, i) => x === a[i]);
  });
}

/** Split the critical edges that pass arguments; `jump(b, edge)` builds an unconditional branch (tk.frag.edges' jump). */
export function splitCriticalEdges(fn: AnyFn, jump: (b: AnyBuilder, edge: EdgeOf) => void = (b, e) => void b.jump(e)): number {
  const incoming = incomingEdges(fn);
  let n = 0;
  for (const b of [...fn.blocks]) {
    const t = b.terminator as AnyValue | null;
    if (!t || !t.targets || t.targets.length < 2) continue;
    const edges = t.edges as EdgeOf[];
    edges.forEach((e, k) => {
      if (!e.args.length) return;
      if (oneSource(incoming.get(e.block)!)) return;
      const mid = fn.addBlock(`${b.name}.${e.block.name}`, { after: b });
      jump(fn.builder(mid) as unknown as AnyBuilder, { block: e.block, args: [...e.args] });
      t.setEdge(k, mid.to());
      n++;
    });
  }
  return n;
}

/** where the copies of edge k of block b go: 'end' of b (b has one successor) or 'start' of the target */
export function edgeCopyPlace(b: AnyBlock, incoming: Map<AnyBlock, { t: AnyValue; k: number }[]>, k: number): 'end' | 'start' {
  const t = b.terminator as AnyValue;
  if (t.targets!.length === 1) return 'end';
  const s = t.targets![k];
  if (oneSource(incoming.get(s)!)) return 'start';
  throw new Error(`edge ${b.name} -> ${s.name} passes arguments and is critical: splitCriticalEdges first`);
}

/** one step of a sequentialized parallel copy: dst <- src */
export interface Move {
  dst: string;
  src: string;
}

/**
 * A parallel copy (every destination gets its source's old value) as a sequence of moves. Destinations must be
 * distinct. A cycle is broken by saving one destination in `scratch` first.
 */
export function sequentialize(copies: readonly Move[], scratch: string): Move[] {
  const pending = copies.filter(c => c.dst !== c.src).map(c => ({ ...c }));
  const dsts = new Set(pending.map(c => c.dst));
  if (dsts.size !== pending.length) throw new Error(`parallel copy writes a register twice: ${pending.map(c => `${c.dst}<-${c.src}`).join(' ')}`);
  const out: Move[] = [];
  while (pending.length) {
    const i = pending.findIndex(c => !pending.some(o => o.src === c.dst));
    if (i >= 0) {
      out.push(pending[i]);
      pending.splice(i, 1);
      continue;
    }
    // only cycles are left: save one destination, then read it from the scratch register
    const d = pending[0].dst;
    out.push({ dst: scratch, src: d });
    for (const c of pending) if (c.src === d) c.src = scratch;
  }
  return out;
}
