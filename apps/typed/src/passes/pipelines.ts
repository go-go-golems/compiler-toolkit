// pipelines.ts — the workbench's pipelines: named lists of passes over the `typed` IR, run in order on a copy of the
// program. A pass name appears in PASSES (basic.ts: the O1 and O2 passes; speed.ts; named.ts).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { Pipeline, ReplayOptions } from '@go-go-golems/compiler-toolkit';
import { Typed, type TypedModule } from '../ir.ts';
import type { TypedPass } from './pass.ts';
import { O2_PASSES } from './basic.ts';
import { SPEED_PASSES } from './speed.ts';
import { NAMED_PASSES } from './named.ts';

export type TypedPipeline = Pipeline | string | readonly string[] | { name: string; disabled: readonly string[] };

export interface PassStep<E = undefined> {
  pass: string;
  slot: string;
  changed: boolean;
  evidence: E;
  /** the program after the pass, when it changed (when asked for) */
  text?: string;
}

export const PASSES: Readonly<Record<string, TypedPass>> = Object.fromEntries(
  [...O2_PASSES, ...SPEED_PASSES, ...NAMED_PASSES].map(p => [p.name, p]),
);

function passes(...names: string[]): TypedPass[] {
  return names.map(name => {
    const pass = PASSES[name];
    if (!pass) throw new Error(`no pass "${name}"; passes: ${Object.keys(PASSES).join(', ')}`);
    return pass;
  });
}

const r0 = tk.pipeline('r0', Typed);
export const O1 = r0.derive('O1').use(...passes('cfg', 'fold', 'simplify', 'constprop', 'fold', 'simplify', 'dce', 'cfg'));
export const O2 = O1.derive('O2').use(...passes('licm', 'lvn', 'strength', 'bce', 'subst', 'subst', 'dce', 'cfg'));
export const PIPELINES: Readonly<Record<string, Pipeline>> = {
  r0, O0: r0.derive('O0'), O1, O2,
  'O2+': O2.derive('O2+').use(PASSES.subst),
  speed: r0.derive('speed').use(...passes(
    'inline', 'inline', 'cfg', 'thread', 'fold', 'simplify', 'constprop', 'copies', 'fold', 'simplify', 'dce', 'cfg',
    'licm', 'lvn', 'strength', 'thread', 'guards', 'bce', 'subst-mem', 'subst-mem', 'dce', 'cfg', 'subst-mem',
    'identities', 'rotate', 'cfg',
  )),
  loops: r0.derive('loops').use(...passes('cfg', 'simplify', 'licm', 'lvn', 'subst', 'dce', 'cfg')),
  checks: r0.derive('checks').use(...passes('cfg', 'simplify', 'bce', 'cfg')),
  // Deliberately wrong for negative dividends. Used by the meaning check.
  broken: r0.derive('broken').use(PASSES['div-to-shift']),
};

for (const plan of Object.values(PIPELINES)) plan.seal();

export function resolvePlan(input: TypedPipeline): Pipeline {
  const named = (name: string) => {
    if (!Object.hasOwn(PIPELINES, name)) throw new Error(`no pipeline "${name}"; pipelines: ${Object.keys(PIPELINES).join(', ')}`);
    return PIPELINES[name];
  };
  if (typeof input === 'string') return named(input);
  if ('steps' in input) return input;
  if ('disabled' in input) {
    const plan = named(input.name).derive(input.name);
    const steps = plan.steps();
    for (const id of input.disabled) steps.get(id).disable();
    return plan;
  }
  return r0.derive('custom').use(...passes(...input));
}

export interface OptimizeOptions<E> {
  /** Reusable graphs retain every pass boundary. Set to 0 for one-shot use. */
  keep?: 'all' | 0;
  trace?: boolean;
  capture?: ReplayOptions<TypedModule, E>['capture'];
}

/** One owner per r0. Keep checkpoints while the graph is open for edits. */
export function optimizer<E>(mod: TypedModule, opts: OptimizeOptions<E>) {
  const owner = tk.replay(mod, {
    capture(m, pass, i, run) {
      let changed = false;
      const execute = () => changed = run();
      let evidence = undefined as E;
      if (opts.capture) evidence = opts.capture(m, pass, i, execute);
      else execute();
      return { evidence, text: opts.trace && changed ? String(m) : undefined };
    },
  });
  return (pipeline: TypedPipeline) => {
    const plan = resolvePlan(pipeline);
    const occurrences = plan.steps();
    const { module, steps, reused, executed } = owner.run(plan, { keep: opts.keep ?? 'all' });
    return {
      module, reused, executed, occurrences,
      steps: steps.map(({ slot, name, changed, evidence }): PassStep<E> => ({ slot, pass: name, changed, ...evidence })),
    };
  };
}

export function optimize(mod: TypedModule, pipeline: TypedPipeline, opts: { trace?: boolean } = {}) {
  return optimizer<undefined>(mod, { ...opts, keep: 0 })(pipeline);
}
