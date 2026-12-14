import type { AnyValue, ReplayOptions } from '@go-go-golems/compiler-toolkit';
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

export type OptimizerOptions = Pick<WholeOptions, 'maxCallee' | 'eliminateLoads'> & { disabled?: readonly string[] };

const optional = ['tjs.virtualize', 'tjs.split-accesses', 'tjs.eliminate-loads'];
export function optimizerOptions(input: Record<string, unknown>) {
  const disabled = input.disabled;
  return {
    maxCallee: maxCallee.read(input.maxCallee),
    eliminateLoads: eliminateLoads.read(input.eliminateLoads),
    disabled: optional.filter(name => Array.isArray(disabled) && disabled.includes(name)),
  };
}

type TjsModule = WholeSpeculation['tjs'];
type Stats = Pick<WholeSpeculation, 'inlined' | 'virtual' | 'split' | 'maps'>;
export interface OptimizerInspection<E> {
  capture?: ReplayOptions<TjsModule, E>['capture'];
  inline?: NonNullable<Parameters<typeof inlineHotCalls>[1]>['decide'];
  virtual?: (object: AnyValue, why: string | null) => void;
  reuse?: (load: AnyValue, producer: AnyValue) => void;
}

// One set of definitions for ordinary compilation and replay. Statistics are
// outputs only. No transformation reads a previous pass's counters.
function definitions(plan: WholeSpeculation, publish: (stats: Partial<Stats>) => void, tierUpOnEntry: boolean, inspect: OptimizerInspection<unknown>) {
  const entered = tierUpOnEntry ? (fn: string) => plan.profile?.of.get(fn)?.invocations ?? 0 : undefined;
  const inline = tk.pass('tjs.inline').params({ maxCallee })
    .doc(({ params }) => ({ summary: `Inline hot callees up to ${params.maxCallee} bytecode bytes.`,
      detail: 'Set the budget to zero to retain nonempty calls. This step also cleans up resume states.' }))
    .module((m, p) => publish({ inlined: inlineHotCalls(m, { entered, maxCallee: p.maxCallee, decide: inspect.inline }) }));
  const rest = [
    tk.pass('tjs.virtualize').doc({ summary: 'Replace non-escaping objects with their fields.' })
      .module(m => publish({ virtual: virtualizeAll(m, inspect.virtual) })),
    tk.pass('tjs.split-accesses').doc({ summary: 'Split profiled property accesses into map checks and fixed fields.' })
      .module(m => publish({ split: splitAccesses(m) })),
    tk.pass('tjs.eliminate-loads').doc(eliminateLoads.help())
      .module(m => publish({ maps: eliminateAllLoads(m, inspect.reuse) })),
    tk.pass('tjs.retype').doc({ summary: 'Recompute representations before lowering.' })
      .module(m => { retypeAll(m); }),
  ];
  let budget = MAX_CALLEE;
  let bound = inline;
  return (opts: OptimizerOptions) => {
    const next = maxCallee.read(opts.maxCallee);
    if (budget !== next) {
      bound = inline.with({ maxCallee: next });
      budget = next;
    }
    const all = [bound, ...rest];
    const pipeline = tk.pipeline('profiled', Tjs);
    for (const pass of all) pipeline.step(pass.name, pass);
    for (const step of pipeline.steps()) {
      if ((optional.includes(step.name) && opts.disabled?.includes(step.name))
          || (step.name === 'tjs.eliminate-loads' && !eliminateLoads.read(opts.eliminateLoads))) step.disable();
    }
    return { all, pipeline };
  };
}

export function optimizeTjs(plan: WholeSpeculation, opts: OptimizerOptions, tierUpOnEntry = false): WholeSpeculation {
  if (!plan.specialized) return plan;
  const result = { ...plan };
  const select = definitions(plan, stats => { Object.assign(result, stats); }, tierUpOnEntry, {});
  select(opts).pipeline.applyTo(result.tjs);
  return result;
}

/** A session owns exactly one specialized input. Keep captured counters with
 * their occurrence and rebuild the public plan from the selected steps only. */
export function optimizerSession<E>(plan: WholeSpeculation, inspect: OptimizerInspection<E>) {
  let stats: Partial<Stats> = {};
  const select = definitions(plan, value => { stats = value; }, false, inspect);
  const owner = tk.replay(plan.tjs, {
    capture(module, pass, index, run) {
      stats = {};
      const observation = inspect.capture ? inspect.capture(module, pass, index, run) : (run(), undefined as E);
      return { observation, stats };
    },
  });
  return (opts: OptimizerOptions) => {
    const { all, pipeline } = select(opts);
    const active = plan.specialized ? pipeline : tk.pipeline('unspecialized', Tjs);
    const replay = owner.run(active, { keep: 'all' });
    const result = { ...plan, tjs: replay.module };
    for (const { evidence: { stats: s } } of replay.steps) {
      if (s.inlined) result.inlined = { ...s.inlined, refused: new Map(s.inlined.refused) };
      if (s.virtual) result.virtual = { ...s.virtual, real: new Map(s.virtual.real) };
      if (s.split) result.split = { ...s.split };
      if (s.maps) result.maps = { ...s.maps };
    }
    return {
      result, reused: replay.reused, executed: replay.executed,
      passes: plan.specialized ? all.map(p => ({ name: p.name, help: p.help(), controls: p.controls(), editable: optional.includes(p.name) })) : [],
      steps: replay.steps.map(({ name, slot, changed, evidence }) => ({ name, slot, changed, observation: evidence.observation })),
    };
  };
}
