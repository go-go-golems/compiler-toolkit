// pipelines.ts — the workbench's pipelines: named lists of passes over the `typed` IR, run in order on a copy of the
// program. A pass name appears in PASSES (basic.ts: the O1 and O2 passes; speed.ts; named.ts).

import type { TypedModule } from '../ir.ts';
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

const O1 = ['cfg', 'fold', 'simplify', 'constprop', 'fold', 'simplify', 'dce', 'cfg'];
const O2 = [...O1, 'licm', 'lvn', 'strength', 'bce', 'subst', 'subst', 'dce', 'cfg'];
export const PIPELINES: Readonly<Record<string, readonly string[]>> = {
  r0: [],
  O0: [],
  O1,
  O2,
  /** O2 and one more subst (a copy left by O2's last dce has one reader) */
  'O2+': [...O2, 'subst'],
  /** two levels of inlining, O2+ with the guard passes and subst-mem, loop rotation */
  speed: [
    'inline', 'inline', 'cfg', 'thread', 'fold', 'simplify', 'constprop', 'copies', 'fold', 'simplify', 'dce', 'cfg',
    'licm', 'lvn', 'strength', 'thread', 'guards', 'bce', 'subst-mem', 'subst-mem', 'dce', 'cfg', 'subst-mem',
    'identities', 'rotate', 'cfg',
  ],
  loops: ['cfg', 'simplify', 'licm', 'lvn', 'subst', 'dce', 'cfg'],
  checks: ['cfg', 'simplify', 'bce', 'cfg'],
  /** deliberately wrong (x / 2^k = x >> k for every x): what a meaning check catches */
  broken: ['div-to-shift'],
};

/** run a pipeline (a name or a list of pass names) on a copy of `mod` */
export function optimize(
  mod: TypedModule,
  pipeline: string | readonly string[],
  opts: { trace?: boolean } = {},
): { module: TypedModule; steps: PassStep[] } {
  const names = typeof pipeline === 'string' ? PIPELINES[pipeline] : pipeline;
  if (!names) throw new Error(`no pipeline "${pipeline}"; pipelines: ${Object.keys(PIPELINES).join(', ')}`);
  const out = mod.clone() as TypedModule;
  const steps: PassStep[] = [];
  for (const name of names) {
    const p = PASSES[name];
    if (!p) throw new Error(`no pass "${name}"; passes: ${Object.keys(PASSES).join(', ')}`);
    const changed = p.apply(out);
    steps.push({ pass: name, changed, ...(opts.trace && changed ? { text: String(out) } : {}) });
  }
  return { module: out, steps };
}
