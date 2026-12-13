// Liveness for block-argument SSA. A terminator's args already contain its
// outgoing edge operands. A block's parameters are definitions at entry.
import type { Block, Fn } from '../function.ts';
import type { AnyValue as V } from '../types.ts';
import { dataflow } from './dataflow.ts';
import { sets } from './lattice.ts';

type B = Block<any>;

export interface LivenessOptions {
  coverage?: 'reachable' | 'all';
  uses?: (v: V) => readonly V[];
  tracked?: (v: V) => boolean;
}

export interface Liveness {
  iterations: number;
  liveIn(block: B): V[];
  /** Position among operations excluding block parameters. */
  before(block: B, index: number): V[];
  /** Values spanning the selected instructions, excluding their results. */
  across(selected: ReadonlySet<V>): Map<V, V[]>;
}

export function liveness(fn: Fn<any>, opts: LivenessOptions = {}): Liveness {
  const uses = opts.uses ?? ((v: V) => v.args as V[]);
  const tracked = opts.tracked;
  const scan = (b: B, out: Set<V>, index: number, selected?: ReadonlySet<V>, records?: Map<V, V[]>) => {
    const live = new Set(out);
    const vs = b.values() as V[];
    for (let i = vs.length - 1; i >= b.params.length + index; i--) {
      const v = vs[i];
      live.delete(v);
      if (selected?.has(v)) records!.set(v, [...live]);
      for (const x of uses(v)) if (!tracked || tracked(x)) live.add(x);
    }
    return live;
  };
  const visited = new Set<B>();
  const facts = dataflow<Set<V>>(fn, {
    ...sets, dir: 'backward', coverage: opts.coverage,
    // Each new fact adds a member from the finite set of operands.
    max: Infinity,
    transfer(b, out) {
      visited.add(b);
      const live = scan(b, out, 0);
      for (const p of b.params) live.delete(p);
      return live;
    },
  });
  return {
    iterations: facts.iterations,
    liveIn: block => [...facts.in(block)],
    before: (block, index) => [...scan(block, facts.out(block), index)],
    across(selected) {
      const records = new Map<V, V[]>();
      for (const block of visited) scan(block, facts.out(block), 0, selected, records);
      return records;
    },
  };
}
