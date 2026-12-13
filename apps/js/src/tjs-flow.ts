import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue as V, Block, Fn } from '@go-go-golems/compiler-toolkit';

// A state leaves at its instruction. Whole-block dominance and heap facts must
// use the ordinary CFG. Copying code needs the additional resume destinations.
export const statesFor = (block: Block): V[] => (block.values() as V[]).filter(v => v.kind === 'bailout_state');
export const resumeOf = (s: V): Block => s.fn.block(s.attrs.to as string);

export function extendedOrder(f: Fn<any>): Block[] {
  return tk.std.depthFirst(tk.view.graph({
    entry: f.entry as Block,
    nodes: f.blocks as Block[],
    succ: (block: Block) => [...block.succs, ...statesFor(block).map(resumeOf)],
  })).rpo;
}

// Rebuild after any rewrite which replaces a state or redirects its target.
export function incomingStates(f: Fn<any>): Map<Block, V[]> {
  const by = new Map<Block, V[]>();
  for (const state of f.values('bailout_state') as V[]) {
    const to = resumeOf(state);
    const states = by.get(to);
    if (states) states.push(state);
    else by.set(to, [state]);
  }
  return by;
}

export function forwardResumeArgument(state: V, value: V, pending: Set<V>): void {
  const resume = resumeOf(state);
  state.args.forEach((arg, i) => { if (arg === value) pending.add(resume.params[i]); });
}
