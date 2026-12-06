// freq.js — from the book's lib/hir/rv32/freq.js (see NOTICE); its graph algorithms are the toolkit's.
//
// How often each machine block runs, estimated without running it: the weights
// the allocator and the block layout use.
//
// A function's entry runs once. Each branch splits its block's frequency
// between its two targets:
//   - by the branch's hint, when the Host IR said `!likely` or `!unlikely`
//     (15/16 and 1/16);
//   - else, an edge that leaves the innermost loop the block is in, and one
//     that stays, get 1/8 and 7/8;
//   - else, by the comparison, as LLVM's heuristics do: `beq` is taken 3/8 of
//     the time and `bne` 5/8; any other, half.
// A jump through a table splits evenly. Blocks are visited in reverse
// postorder, summing what flows in on every edge that is not a back edge; a
// loop's header then runs ten times what enters it (natural loops), so that
// a block in two nested loops weighs about a hundred times one outside them,
// when nothing else is known.
//
//   frequencies(mf) -> { of(label), share(label), edge(from, to), succ(label) }
import { tk } from '@go-go-golems/compiler-toolkit';
import { succOf } from './machine.ts';
import type { MBlock } from './machine.ts';

/** a machine block as freq reads it; selection names the Host IR block it was made for (src) and, for an edge's own
 *  block, the Host IR block the edge goes to (edgeTo) */
export interface FBlock extends MBlock { src?: string; edgeTo?: string }
/** a run's counts: how often each Host IR block ran, and each edge `from>to` was taken */
export interface HirProfile { blocks: Map<string, number>; edges: Map<string, number> }
export interface FFunc { blocks: FBlock[]; profile?: HirProfile }
/** a successor and the probability of going there */
type Prob = [string, number];
export interface Frequencies {
  profiled?: boolean;
  of(l: string): number;
  share(l: string): number;
  edge(u: string, v: string): number;
  succ(l: string): Prob[];
}

const LOOP = 10;

// a block's successors with the probability of each
function probabilities(b: MBlock, inner: Set<string> | undefined): Prob[] {
  const ins = b.insts;
  const last = ins[ins.length - 1],
    prev = ins[ins.length - 2];
  if (!last) return [];
  if (last.op === 'j' && prev && prev.op === 'bcc') {
    const t = prev.target!,
      f = last.target!;
    if (t === f) return [[t, 1]];
    let p: number;
    if (prev.hint) p = prev.hint === 'likely' ? 15 / 16 : 1 / 16;
    else if (inner && inner.has(t) !== inner.has(f)) {
      p = inner.has(t) ? 7 / 8 : 1 / 8;
    } else p = prev.cc === 'beq' ? 3 / 8 : prev.cc === 'bne' ? 5 / 8 : 1 / 2;
    return [
      [t, p],
      [f, 1 - p],
    ];
  }
  const s = succOf(b);
  return s.map((l): Prob => [l, 1 / s.length]);
}

const isTable = (b: MBlock) => {
  const last = b.insts[b.insts.length - 1];
  return !!last && last.op === 'jr';
};

/** a block's label -> the blocks into it, with the probability of each edge */
type Into = Map<string, Prob[]>;

function frequencies(mf: FFunc): Frequencies {
  const blocks = mf.blocks;
  const byLabel = new Map(blocks.map((b) => [b.label, b]));
  const g = {
    nodes: blocks.map((b) => b.label),
    entry: blocks[0].label,
    succ: (l: string) => succOf(byLabel.get(l)!),
  };
  const loops = tk.std.loops(g).all;
  // each block's innermost loop body, and how many loops each header heads
  const inner = new Map<string, Set<string>>(),
    heads = new Map<string, number>();
  for (const lp of loops) {
    const body = new Set(lp.body);
    for (const l of lp.body) {
      const cur = inner.get(l);
      if (!cur || cur.size > body.size) inner.set(l, body);
    }
    heads.set(lp.header, (heads.get(lp.header) || 0) + 1);
  }
  const { dominates } = tk.std.dominators(g);
  const back = (u: string, v: string) => dominates(v, u);
  const probs = new Map<string, Prob[]>();
  for (const b of blocks)
    probs.set(b.label, probabilities(b, inner.get(b.label)));
  const into: Into = new Map(blocks.map((b) => [b.label, []]));
  for (const [u, ps] of probs)
    for (const [v, p] of ps) if (into.has(v)) into.get(v)!.push([u, p]);
  // share: the same flow with every two-way branch passing all of its frequency
  // both ways, and a jump table still splitting evenly: what is left of a
  // block's loop weight once the guesses are set aside
  const freq = new Map<string, number>(),
    share = new Map<string, number>();
  for (const l of tk.std.depthFirst(g).rpo) {
    let f = l === g.entry ? 1 : 0,
      s = f;
    for (const [u, p] of into.get(l)!) {
      if (!freq.has(u) || back(u, l)) continue;
      f += freq.get(u)! * p;
      const n = probs.get(u)!.length;
      s = Math.max(s, share.get(u)! * (isTable(byLabel.get(u)!) ? 1 / n : 1));
    }
    freq.set(l, f * LOOP ** (heads.get(l) || 0));
    share.set(l, s * LOOP ** (heads.get(l) || 0));
  }
  if (mf.profile) {
    const pf = profiled(mf, g, byLabel, into, back);
    if (pf) return pf;
  }
  return {
    of: (l) => Math.max(freq.get(l) || 0, 1e-6),
    share: (l) => share.get(l) || 0,
    edge: (u, v) => {
      const pr = (probs.get(u) || []).find(([to]) => to === v);
      return pr ? (freq.get(u) || 0) * pr[1] : 0;
    },
    succ: (l) => probs.get(l) || [],
  };
}

// With a profile (mf.profile: how often each Host IR block ran and each Host IR
// edge was taken, in a run of the program), the counts replace the guesses. A
// machine block made for a Host IR block runs as often as that block, and an
// edge's own block as often as the edge; one that selection made inside a block
// (a jump table's second half, a search for a switch's key) runs as often as
// what flows into it. A branch to a Host IR block is taken as often as the Host
// IR edge; what is left of the block's count goes to its other successors.
// Frequencies are per entry to the function, as without a profile.
function profiled(mf: FFunc, g: { entry: string; nodes: string[]; succ: (l: string) => string[] }, byLabel: Map<string, FBlock>, into: Into, back: (u: string, v: string) => boolean): Frequencies | null {
  const P = mf.profile!,
    blocks = mf.blocks;
  const entry = P.blocks.get(blocks[0].src!) || 0;
  if (!entry) return null;
  const known = (b: FBlock | undefined) =>
    !b
      ? null
      : b.edgeTo !== undefined
        ? P.edges.get(`${b.src}>${b.edgeTo}`) || 0
        : b.label === b.src
          ? P.blocks.get(b.src) || 0
          : null;
  const count = new Map<string, number>(),
    probs = new Map<string, Prob[]>();
  const edgeCount = (u: FBlock, v: string) => {
    const bv = byLabel.get(v);
    const kv = known(bv);
    if (kv !== null && into.get(v)!.length === 1) return kv;
    if (bv && bv.edgeTo === undefined && bv.label === bv.src && u.src)
      return P.edges.get(`${u.src}>${v}`) || 0;
    return null;
  };
  for (const l of tk.std.depthFirst(g).rpo) {
    const b = byLabel.get(l)!;
    let c = known(b);
    if (c === null) {
      c = 0;
      for (const [u] of into.get(l)!) {
        if (!count.has(u) || back(u, l)) continue;
        const pr = probs.get(u)!.find(([to]) => to === l);
        if (pr) c += count.get(u)! * pr[1];
      }
    }
    count.set(l, c);
    // this block's successors, with the share of its count each takes
    const succ = succOf(b),
      es = succ.map((v) => edgeCount(b, v)),
      sure = es.reduce((a: number, e) => a + (e ?? 0), 0),
      unsure = es.filter((e) => e === null).length,
      rest = unsure ? Math.max(0, c - sure) / unsure : 0;
    probs.set(
      l,
      succ.map((v, k): Prob => [
        v,
        c > 0 ? Math.min(1, (es[k] ?? rest) / c) : 1 / succ.length,
      ]),
    );
  }
  return {
    profiled: true,
    of: (l) => Math.max((count.get(l) || 0) / entry, 1e-6),
    share: (l) => Math.max((count.get(l) || 0) / entry, 1e-6),
    edge: (u, v) => {
      const pr = (probs.get(u) || []).find(([to]) => to === v);
      return pr ? ((count.get(u) || 0) / entry) * pr[1] : 0;
    },
    succ: (l) => probs.get(l) || [],
  };
}

export { frequencies, probabilities };
