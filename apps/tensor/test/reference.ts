// reference.ts — the configurations the workbench reference was made with (CTK-004 script 01), as this port's
// passes and schedule plans, and the canonical JSON both sides are compared in.
import { STAGE2, type SchedulePlan } from '../src/strategy.ts';

export interface Config {
  passes: string[];
  plan: SchedulePlan;
}
/** Script 01's configurations; the workbench's `fuse: false` is stage 2, its `schedule` fields are the plan's. */
export const CONFIGS: Record<string, Config> = {
  stage2: { passes: [], plan: STAGE2 },
  fused: { passes: [], plan: {} },
  'unfused-tiled': { passes: [], plan: { fusion: 'unfused' } },
  'fused-untiled': { passes: [], plan: { loops: 'none' } },
  'inline-split-sum': { passes: ['inline', 'split-sum'], plan: {} },
  'inline-split-sum-stage2': { passes: ['inline', 'split-sum'], plan: STAGE2 },
  contract: { passes: ['contract'], plan: {} },
  'split-k4': { passes: ['split-k:4', 'split-max:4'], plan: { split: true } },
  'split-k4-unsplit-schedule': { passes: ['split-k:4', 'split-max:4'], plan: {} },
  'contract-split-k4': { passes: ['contract', 'split-k:4'], plan: { split: true } },
};

/** JSON with every object's keys sorted, so two structures compare by value (the workbench stores it so). */
export function canonical(value: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sort)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .filter(k => (v as Record<string, unknown>)[k] !== undefined)
              .map(k => [k, sort((v as Record<string, unknown>)[k])]),
          )
        : v;
  return JSON.stringify(sort(value));
}
