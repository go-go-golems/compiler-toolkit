// pipelines.ts — the workbench's pipelines: named lists of passes over the `typed` IR, run in order on a copy of the
// program. A pass name appears in PASSES (basic.ts: the O1 and O2 passes; speed.ts; named.ts).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { Pipeline } from '@go-go-golems/compiler-toolkit';
import { Typed, type TypedModule } from '../ir.ts';
import type { TypedPass } from './pass.ts';
import { O2_PASSES } from './basic.ts';
import { SPEED_PASSES } from './speed.ts';
import { NAMED_PASSES } from './named.ts';

export interface PassStep {
  pass: string;
  changed: boolean;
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
const O1 = r0.derive('O1').use(...passes('cfg', 'fold', 'simplify', 'constprop', 'fold', 'simplify', 'dce', 'cfg'));
const O2 = O1.derive('O2').use(...passes('licm', 'lvn', 'strength', 'bce', 'subst', 'subst', 'dce', 'cfg'));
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

/** run a pipeline (a name or a list of pass names) on a copy of `mod` */
export function optimize(
  mod: TypedModule,
  pipeline: string | readonly string[],
  opts: { trace?: boolean } = {},
): { module: TypedModule; steps: PassStep[] } {
  const plan = typeof pipeline === 'string' ? PIPELINES[pipeline] : r0.derive('custom').use(...passes(...pipeline));
  if (!plan) throw new Error(`no pipeline "${pipeline}"; pipelines: ${Object.keys(PIPELINES).join(', ')}`);
  const out = mod.clone() as TypedModule;
  const steps: PassStep[] = [];
  plan.applyTo(out, ({ name }, changed) => {
    steps.push({ pass: name, changed, ...(opts.trace && changed ? { text: String(out) } : {}) });
  });
  return { module: out, steps };
}
