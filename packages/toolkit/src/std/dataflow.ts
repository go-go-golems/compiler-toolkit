// std/dataflow.ts — a worklist solver for monotone dataflow problems over any graph view, in either direction. Ported
// from the workbench's stdlib (src/stdlib/flow/solve.ts) without its round-robin schedule; the lattice is the
// caller's: { bottom(), join(a, b), equal(a, b) } (tk.lattice.sets is one), plus an optional widen at loop heads.

import { TkError } from '../diag.ts';
import type { Block, Fn, GraphView } from '../function.ts';
import { asGraph, depthFirst } from './graph.ts';

/** a dataflow problem over nodes N with facts L */
export interface Problem<N, L> {
  dir?: 'forward' | 'backward';
  coverage?: 'reachable' | 'all';
  bottom: () => L;
  join: (a: L, b: L) => L;
  equal: (a: L, b: L) => boolean;
  /** the fact after a node (forward) or before it (backward), from the fact on its other side */
  transfer: (n: N, x: L) => L;
  /** the fact at the entry (forward) or at the exits (backward); default bottom() */
  boundary?: L;
  /** at a loop head: from the old fact and the new one, a fact that makes the iteration stop */
  widen?: (before: L, x: L, n: N) => L;
  /** the most node visits before giving up */
  max?: number;
}
/** the solution: the fact on each side of each node */
export interface Solution<N, L> {
  in: (n: N) => L;
  out: (n: N) => L;
  iterations: number;
}

export function dataflow<N, L>(view: GraphView<N>, problem: Problem<N, L>): Solution<N, L>;
export function dataflow<L>(view: Fn<any>, problem: Problem<Block<any>, L>): Solution<Block<any>, L>;
export function dataflow(view: any, problem: Problem<any, any>): Solution<any, any> {
  const { dir = 'forward', bottom, join, equal, transfer, boundary, widen, max = 100_000 } = problem;
  for (const [k, f] of Object.entries({ bottom, join, equal, transfer }))
    if (typeof f !== 'function')
      throw new TypeError(`dataflow: '${k}' is a function (spread a lattice such as tk.lattice.sets)`);
  const g = asGraph(view as GraphView<unknown>);
  const fwd = dir === 'forward';
  if (!fwd && dir !== 'backward') throw new TypeError(`dataflow: dir is 'forward' or 'backward', got '${dir}'`);
  const { postorder, retreating } = depthFirst(g);
  const heads = new Set(retreating.map(e => e.to));
  const preds = new Map<unknown, unknown[]>(g.nodes.map(n => [n, []]));
  for (const n of g.nodes) for (const s of g.succ(n)) preds.get(s)?.push(n);
  const IN = new Map<unknown, unknown>();
  const OUT = new Map<unknown, unknown>();
  for (const n of g.nodes) {
    IN.set(n, bottom());
    OUT.set(n, bottom());
  }
  const order = fwd ? [...postorder].reverse() : postorder;
  const reach = new Set(postorder);
  if (problem.coverage === 'all') {
    for (const n of g.nodes) if (!reach.has(n)) {
      reach.add(n);
      order.push(n);
    }
  }
  const work = [...order];
  const queued = new Set(work);
  let iterations = 0;
  for (let cursor = 0; cursor < work.length; cursor++) {
    if (++iterations > max)
      throw new TkError(`dataflow: no fixpoint after ${max} visits (is transfer monotone? does the lattice need widen?)`);
    const n = work[cursor];
    queued.delete(n);
    const sources = (fwd ? preds.get(n)! : g.succ(n)).filter(x => reach.has(x));
    let x = fwd ? (n === g.entry ? (boundary ?? bottom()) : bottom()) : sources.length ? bottom() : (boundary ?? bottom());
    for (const s of sources) x = join(x, fwd ? OUT.get(s) : IN.get(s));
    const before = fwd ? IN.get(n) : OUT.get(n);
    if (widen && heads.has(n)) x = widen(before, x, n);
    if (fwd) IN.set(n, x);
    else OUT.set(n, x);
    const y = transfer(n, x);
    const old = fwd ? OUT.get(n) : IN.get(n);
    if (!equal(old, y)) {
      if (fwd) OUT.set(n, y);
      else IN.set(n, y);
      for (const t of fwd ? g.succ(n) : preds.get(n)!)
        if (reach.has(t) && !queued.has(t)) {
          work.push(t);
          queued.add(t);
        }
    }
  }
  return { in: n => IN.get(n), out: n => OUT.get(n), iterations };
}
