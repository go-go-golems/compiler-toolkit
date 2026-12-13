import { tk } from '@go-go-golems/compiler-toolkit';
import { inlineHotCalls, MAX_CALLEE } from '../inline.ts';
import { virtualizeAll } from '../virtual.ts';
import { splitAccesses } from '../access.ts';
import { eliminateAllLoads } from '../maps.ts';
import { retypeAll } from '../retype.ts';
import { Tjs } from '../tjs.ts';
import type { WholeSpeculation } from './plan.ts';
import type { WholeOptions } from './program.ts';

export const maxCallee = tk.param('maxCallee').integer().min(0).default(MAX_CALLEE)
  .doc({ summary: 'Inline budget', detail: 'Largest eligible hot callee in bytecode bytes. Zero excludes nonempty callees.' });
export const eliminateLoads = tk.param('eliminateLoads').boolean().default(true)
  .doc({ summary: 'Eliminate redundant loads', detail: 'Reuse a field value only while its heap facts still hold. Compare the reads before and after tjs.eliminate-loads.' });

export type OptimizerOptions = Pick<WholeOptions, 'maxCallee' | 'eliminateLoads'>;

export function optimizerOptions(input: Record<string, unknown>) {
  return { maxCallee: maxCallee.read(input.maxCallee), eliminateLoads: eliminateLoads.read(input.eliminateLoads) };
}

// Only this invocation owns the statistics. A skipped pass leaves its slot empty.
export function optimizeTjs(plan: WholeSpeculation, opts: OptimizerOptions, tierUpOnEntry = false): WholeSpeculation {
  if (!plan.specialized) return plan;
  const result = { ...plan };
  const entered = tierUpOnEntry ? (fn: string) => plan.profile?.of.get(fn)?.invocations ?? 0 : undefined;
  const inline = tk.pass('tjs.inline').params({ maxCallee })
    .doc(({ params }) => ({ summary: `Inline hot callees up to ${params.maxCallee} bytecode bytes.` }))
    .module((m, p) => { result.inlined = inlineHotCalls(m, { entered, maxCallee: p.maxCallee }); });
  const pipeline = tk.pipeline('profiled', Tjs).use(
    inline.with({ maxCallee: opts.maxCallee ?? MAX_CALLEE }),
    tk.pass('tjs.virtualize').module(m => { result.virtual = virtualizeAll(m); }),
    tk.pass('tjs.split-accesses').module(m => { result.split = splitAccesses(m); }),
    tk.pass('tjs.eliminate-loads').module(m => { result.maps = eliminateAllLoads(m); }),
    tk.pass('tjs.retype').module(m => { retypeAll(m); }),
  );
  const selected = eliminateLoads.read(opts.eliminateLoads) ? pipeline : pipeline.derive('keep-loads').remove('tjs.eliminate-loads');
  selected.applyTo(result.tjs);
  return result;
}
