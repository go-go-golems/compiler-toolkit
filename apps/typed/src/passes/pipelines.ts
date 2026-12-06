// pipelines.ts — the workbench's pipelines: named lists of passes over the `typed` IR. (Step 3: r0 only.)

import type { TypedModule } from '../ir.ts';

export interface PassStep {
  pass: string;
  changed: boolean;
  /** the program after the pass, when it changed */
  text?: string;
}

export const PIPELINES: Readonly<Record<string, readonly string[]>> = { r0: [], O0: [] };

/** run a pipeline (a name or a list of pass names) on a copy of `mod` */
export function optimize(mod: TypedModule, pipeline: string | readonly string[]): { module: TypedModule; steps: PassStep[] } {
  const names = typeof pipeline === 'string' ? PIPELINES[pipeline] : pipeline;
  if (!names) throw new Error(`no pipeline "${pipeline}"; pipelines: ${Object.keys(PIPELINES).join(', ')}`);
  const out = mod.clone() as TypedModule;
  return { module: out, steps: [] };
}
