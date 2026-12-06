// dpccp.ts — the csg-cmp pairs of a connected graph (Moerkotte and Neumann, "Analysis of two existing and one new
// dynamic programming algorithm for the generation of optimal bushy join trees without cross products", VLDB 2006).
// Vertices are numbered 0..n-1 (breadth first from 0 for the enumeration to be complete), sets are bit masks, and
// `adj[v]` is the mask of v's neighbours. Every pair (S1, S2) of disjoint connected subgraphs with an edge between
// them is emitted once (as (S1, S2) or (S2, S1)).

const lowest = (mask: number) => 31 - Math.clz32(mask & -mask);

/** The neighbours of a vertex set, outside it. */
export function neighbours(adj: readonly number[], set: number): number {
  let n = 0;
  for (let m = set; m; m &= m - 1) n |= adj[lowest(m)];
  return n & ~set;
}
function* subsets(set: number): Generator<number> {
  for (let s = set; s; s = (s - 1) & set) yield s;
}

/** Every csg-cmp pair of the graph. */
export function csgCmpPairs(adj: readonly number[]): (readonly [number, number])[] {
  const n = adj.length,
    out: (readonly [number, number])[] = [];
  const csgRec = (s: number, x: number, emit: (s: number) => void) => {
    const nb = neighbours(adj, s) & ~x;
    for (const t of subsets(nb)) emit(s | t);
    for (const t of subsets(nb)) csgRec(s | t, x | nb, emit);
  };
  const cmp = (s1: number) => {
    const x = s1 | ((1 << (lowest(s1) + 1)) - 1);
    const nb = neighbours(adj, s1) & ~x;
    for (let v = n - 1; v >= 0; v--)
      if (nb & (1 << v)) {
        out.push([s1, 1 << v]);
        csgRec(1 << v, x | (nb & ((1 << (v + 1)) - 1)), s2 => out.push([s1, s2]));
      }
  };
  for (let i = n - 1; i >= 0; i--) {
    cmp(1 << i);
    csgRec(1 << i, (1 << (i + 1)) - 1, cmp);
  }
  return out;
}
