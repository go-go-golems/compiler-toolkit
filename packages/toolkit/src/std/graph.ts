// std/graph.ts — graph algorithms over any view { nodes, entry, succ } (a function's blocks, a call graph, anything).
// Ported from the workbench's stdlib (src/stdlib/graph/: orders, dominators, loops, scc), same algorithms and
// conventions: dominators (the entry is its own immediate dominator; Lengauer-Tarjan since CTK-JS-016, Cooper-Harvey-
// Kennedy before), natural loops grouped by
// header with the single-outside-predecessor preheader rule. Each takes a view of nodes N, or a function (whose nodes
// are its blocks).

import { TkError, describe } from '../diag.ts';
import type { Block, Fn, GraphView } from '../function.ts';
import type { Value } from '../value.ts';
import type { AnyValue, Val } from '../types.ts';

/** a function, or a view; a view's entry defaults to its first node */
export function asGraph<N>(x: GraphView<N>, opts?: { root?: N }): GraphView<N> & { entry: N };
export function asGraph(x: Fn<any>, opts?: { root?: Block<any> }): GraphView<Block<any>> & { entry: Block<any> };
export function asGraph(x: any, opts: { root?: unknown } = {}): any {
  if (x && x.graph && x.blocks) x = x.graph;
  if (!x || !Array.isArray(x.nodes) || typeof x.succ !== 'function')
    throw new TypeError(`expected a function or a graph view { nodes, succ, entry? }, got ${describe(x)}`);
  return { nodes: x.nodes, succ: x.succ, entry: opts.root ?? x.entry ?? x.nodes[0] };
}

/** what depthFirst gives */
export interface DepthFirst<N> {
  postorder: N[];
  rpo: N[];
  retreating: { from: N; to: N }[];
}

/** postorder, reverse postorder and the retreating edges of a depth-first walk from the entry */
export function depthFirst<N>(view: GraphView<N>): DepthFirst<N>;
export function depthFirst(view: Fn<any>): DepthFirst<Block<any>>;
export function depthFirst(view: any): DepthFirst<unknown> {
  const g = asGraph(view as GraphView<unknown>);
  const post: unknown[] = [];
  const retreating: { from: unknown; to: unknown }[] = [];
  const state = new Map<unknown, number>(); // 1 on the stack, 2 done
  if (g.entry === undefined) return { postorder: [], rpo: [], retreating };
  const stack: [unknown, number, unknown[]][] = [[g.entry, 0, g.succ(g.entry)]];
  state.set(g.entry, 1);
  while (stack.length) {
    const top = stack[stack.length - 1];
    const [n, i, succ] = top;
    if (i < succ.length) {
      top[1]++;
      const s = succ[i];
      const st = state.get(s);
      if (st === 1) retreating.push({ from: n, to: s });
      else if (!st) {
        state.set(s, 1);
        stack.push([s, 0, g.succ(s)]);
      }
    } else {
      stack.pop();
      state.set(n, 2);
      post.push(n);
    }
  }
  return { postorder: post, rpo: [...post].reverse(), retreating };
}

function predecessors<N>(g: GraphView<N>, within?: Set<N>): Map<N, N[]> {
  const preds = new Map<N, N[]>(g.nodes.map(n => [n, []]));
  for (const n of g.nodes) for (const s of g.succ(n)) if (!within || within.has(s)) preds.get(s)?.push(n);
  return preds;
}

/** what dominators gives */
export interface Dominators<N> {
  /** each node's immediate dominator (the entry's is itself) */
  idom: Map<N, N>;
  rpo: N[];
  dominates(a: N, b: N): boolean;
  /** a node's children in the dominator tree */
  children(n: N): N[];
  /** a node's immediate dominator, null for the entry */
  idomOf(n: N): N | null;
}

/** immediate dominators; dominates(a, b); the tree as children lists. An analysis on the control flow (on: 'cfg'). */
export function dominators<N>(view: GraphView<N>, opts?: { root?: N }): Dominators<N>;
export function dominators(fn: Fn<any>, opts?: { root?: Block<any> }): Dominators<Block<any>>;
export function dominators(view: any, opts: { root?: unknown } = {}): Dominators<unknown> {
  const g = asGraph(view as GraphView<unknown>, opts);
  const { rpo } = depthFirst(g);
  const preds = predecessors(g);
  const entry = rpo[0];
  const idom = new Map<unknown, unknown>(entry === undefined ? [] : [[entry, entry]]);
  if (entry !== undefined) {
    // Lengauer and Tarjan's algorithm with path compression (O(E log V)), not Cooper, Harvey and Kennedy's iteration,
    // whose meet walks up the tree from every predecessor: a block of many predecessors far apart (a shared exit, an
    // inline cache's slow paths) made it quadratic (CTK-JS-016). Same tree: immediate dominators are unique.
    const num = new Map<unknown, number>();
    const vertex: unknown[] = [entry];
    const parent: number[] = [-1];
    num.set(entry, 0);
    const walk: [unknown, number, unknown[]][] = [[entry, 0, g.succ(entry)]];
    while (walk.length) {
      const top = walk[walk.length - 1];
      if (top[1] < top[2].length) {
        const s = top[2][top[1]++];
        if (!num.has(s)) {
          num.set(s, vertex.length);
          parent.push(num.get(top[0])!);
          vertex.push(s);
          walk.push([s, 0, g.succ(s)]);
        }
      } else walk.pop();
    }
    const n = vertex.length;
    const semi = new Int32Array(n),
      best = new Int32Array(n),
      anc = new Int32Array(n),
      dom = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      semi[i] = i;
      best[i] = i;
      anc[i] = -1;
    }
    const bucket: number[][] = vertex.map(() => []);
    const path: number[] = [];
    // the vertex of least semidominator on v's path in the forest, the path compressed (iteratively: a deep tree)
    const evaluate = (v: number): number => {
      if (anc[v] < 0) return v;
      let x = v;
      while (anc[anc[x]] >= 0) {
        path.push(x);
        x = anc[x];
      }
      while (path.length) {
        const y = path.pop()!;
        const a = anc[y];
        if (semi[best[a]] < semi[best[y]]) best[y] = best[a];
        anc[y] = anc[a];
      }
      return best[v];
    };
    for (let w = n - 1; w >= 1; w--) {
      for (const p of preds.get(vertex[w])!) {
        const v = num.get(p);
        if (v === undefined) continue; // a predecessor the entry does not reach
        const u = evaluate(v);
        if (semi[u] < semi[w]) semi[w] = semi[u];
      }
      bucket[semi[w]].push(w);
      const pw = parent[w];
      anc[w] = pw;
      for (const v of bucket[pw]) {
        const u = evaluate(v);
        dom[v] = semi[u] < semi[v] ? u : pw;
      }
      bucket[pw].length = 0;
    }
    for (let w = 1; w < n; w++) {
      if (dom[w] !== semi[w]) dom[w] = dom[dom[w]];
      idom.set(vertex[w], vertex[dom[w]]);
    }
  }
  // the tree's children lists, in reverse postorder, and its pre- and postorder numbers: dominates(a, b) in O(1)
  // (CTK-JS-016 T2), children(n) without a walk over every node
  const kids = new Map<unknown, unknown[]>();
  for (const n of rpo) kids.set(n, []);
  for (const n of rpo) if (n !== entry && idom.has(n)) kids.get(idom.get(n))!.push(n);
  const pre = new Map<unknown, number>(),
    post = new Map<unknown, number>();
  if (entry !== undefined) {
    let clock = 0;
    const stack: [unknown, number][] = [[entry, 0]];
    pre.set(entry, clock++);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const ks = kids.get(top[0])!;
      if (top[1] < ks.length) {
        const c = ks[top[1]++];
        pre.set(c, clock++);
        stack.push([c, 0]);
      } else {
        post.set(top[0], clock++);
        stack.pop();
      }
    }
  }
  const dominates = (a: unknown, b: unknown) => {
    if (a === b) return true;
    const pa = pre.get(a),
      pb = pre.get(b);
    return pa !== undefined && pb !== undefined && pa <= pb && post.get(b)! <= post.get(a)!;
  };
  const children = (n: unknown) => (kids.get(n) ?? []).slice();
  return {
    idom,
    rpo,
    dominates,
    children,
    idomOf: (n: unknown) => (idom.get(n) === n ? null : (idom.get(n) ?? null)),
  };
}
dominators.on = 'cfg' as const;

/** strongly connected components (Tarjan), each SCC after every SCC it reaches: callees before callers */
export function scc<N>(view: GraphView<N>): N[][];
export function scc(view: Fn<any>): Block<any>[][];
export function scc(view: any): unknown[][] {
  const g = asGraph(view as GraphView<unknown>);
  const index = new Map<unknown, number>();
  const low = new Map<unknown, number>();
  const on = new Set<unknown>();
  const stack: unknown[] = [];
  const out: unknown[][] = [];
  let next = 0;
  for (const root of g.nodes) {
    if (index.has(root)) continue;
    const work: [unknown, number, unknown[]][] = [[root, 0, g.succ(root)]];
    index.set(root, next);
    low.set(root, next++);
    stack.push(root);
    on.add(root);
    while (work.length) {
      const top = work[work.length - 1];
      const [n, i, succ] = top;
      if (i < succ.length) {
        top[1]++;
        const s = succ[i];
        if (!index.has(s)) {
          index.set(s, next);
          low.set(s, next++);
          stack.push(s);
          on.add(s);
          work.push([s, 0, g.succ(s)]);
        } else if (on.has(s)) low.set(n, Math.min(low.get(n)!, index.get(s)!));
      } else {
        work.pop();
        if (work.length) {
          const p = work[work.length - 1][0];
          low.set(p, Math.min(low.get(p)!, low.get(n)!));
        }
        if (low.get(n) === index.get(n)) {
          const comp: unknown[] = [];
          let x: unknown;
          do {
            x = stack.pop();
            on.delete(x);
            comp.push(x);
          } while (x !== n);
          out.push(comp.reverse());
        }
      }
    }
  }
  return out;
}

/** a natural loop */
export interface Loop<N> {
  header: N;
  latches: N[];
  body: N[];
  exits: N[];
  /** the single outside predecessor of the header that has the header as its only successor, if there is one */
  preheader: N | null;
  /** nesting depth: 1 for an outermost loop */
  depth: number;
  /** a block of the loop, or a value defined in one */
  contains(x: N | Value<any>): boolean;
  /** the values in the loop's blocks (loops of a function only) */
  values(): (N extends Block<infer S> ? Val<S> : AnyValue)[];
}
/** what loops gives */
export interface Loops<N> {
  all: Loop<N>[];
  innermostFirst(): Loop<N>[];
  /** the innermost loop a block is in */
  of(block: N): Loop<N> | null;
  depthOf(block: N): number;
}

/**
 * natural loops, one per header (all its latches), innermost first. An analysis on the control flow (on: 'cfg'). In
 * O(B + E + the loops' bodies): a loop's parent is the smallest larger loop that holds its header (natural loops of
 * different headers are disjoint or nested), its depth one more than its parent's, and of(block) and depthOf(block)
 * read the innermost loop of each block (CTK-JS-016 T3).
 */
export function loops<N>(view: GraphView<N>): Loops<N>;
export function loops(fn: Fn<any>): Loops<Block<any>>;
export function loops(view: any): Loops<unknown> {
  const isFn = !!(view && view.blocks);
  const g = asGraph(view as GraphView<unknown>);
  const { dominates } = dominators(g as GraphView<unknown>);
  const preds = predecessors(g);
  const latches = new Map<unknown, unknown[]>();
  for (const b of g.nodes)
    for (const s of g.succ(b))
      if (dominates(s, b)) {
        const l = latches.get(s) ?? [];
        if (!l.includes(b)) l.push(b);
        latches.set(s, l);
      }
  const all: Loop<unknown>[] = [];
  for (const [header, group] of latches) {
    const body = new Set<unknown>([header]);
    const work = [...group];
    while (work.length) {
      const x = work.pop();
      if (body.has(x)) continue;
      body.add(x);
      work.push(...preds.get(x)!);
    }
    const outside = preds.get(header)!.filter(q => !body.has(q));
    const preheader = outside.length === 1 && g.succ(outside[0]).length === 1 ? outside[0] : null;
    const exits = new Set<unknown>();
    for (const x of body) for (const y of g.succ(x)) if (!body.has(y)) exits.add(y);
    // depth is set below, once every loop is known
    all.push({
      header,
      latches: group,
      body: [...body],
      exits: [...exits],
      preheader,
      contains: (x: any) => body.has(x && typeof x === 'object' && 'kind' in x ? x.block : x),
      values: () => {
        if (!isFn) throw new TkError('loop.values() needs the loops of a function, not of a view');
        return [...body].flatMap(b => (b as Block<any>).values()) as any;
      },
    } as Loop<unknown>);
  }
  all.sort((a, b) => a.body.length - b.body.length);
  // outermost first: each block's innermost loop so far is the smallest loop seen yet that holds it
  const innermost = new Map<unknown, Loop<unknown>>();
  for (let i = all.length - 1; i >= 0; i--) {
    const l = all[i];
    const parent = innermost.get(l.header);
    l.depth = parent ? parent.depth + 1 : 1;
    for (const b of l.body) innermost.set(b, l);
  }
  return {
    all,
    innermostFirst: () => [...all],
    of: block => innermost.get(block) ?? null,
    depthOf: block => innermost.get(block)?.depth ?? 0,
  };
}
loops.on = 'cfg' as const;
