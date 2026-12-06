// strategy.ts — the rules that decide a schedule, and the plan that selects among them (the workbench's
// src/tensor/strategy.ts). Each rule makes a plan, and a pass of schedule.ts applies it:
//   - fusion: `chooseFusion` (the greedy grouping, with fission when it would put a tileable contraction in block
//     mode), `unfused`, or an explicit grouping;
//   - loops: `chooseLoops` gives every pointwise kernel with a tileable contraction variant 0 (one thread per output)
//     and one tiled variant per entry of `tiles`, with the launch rule `selection`; or none;
//   - warps: `chooseWarps` gives warp lanes to every one-statement kernel with an outermost split reduction; or none.
// The workbench chose among these by measured GPU time (its autotuner); without a GPU the rules are the choice, and
// every alternative stays selectable by option.
import { decideFusion, fusionEligible, fusionPlan, unfusedChoice, type FusionChoice } from './fusion.ts';
import { statements, loadsOf, loadName, type TixFn } from './ir.ts';
import type { Affine } from './affine.ts';
import {
  contractionForm,
  contractionOf,
  dimsInOrder,
  fusePass,
  kernelValues,
  tilePass,
  unfused,
  warpPass,
  warpViolation,
  type Bind,
  type Dim,
  type KernelLoops,
  type KernelsModule,
  type LaunchSelect,
  type Loop,
  type LoopPlan,
  type Variant,
  type VariantArm,
} from './schedule.ts';
import type { FusionGroup } from './fusion.ts';

/** Tile configurations, from the workbench's probes on the GB10 (block tile bm x bn x bk, per thread tm x tn). */
export const tiles = [
  { bm: 128, bn: 64, bk: 8, tm: 8, tn: 4 },
  { bm: 32, bn: 32, bk: 8, tm: 4, tn: 4 },
  { bm: 32, bn: 32, bk: 8, tm: 2, tn: 2 },
];
/** The launch rule over blocks per SM and terms per output (measured on the GB10; the workbench's IRWB-033-D). */
export const selection: LaunchSelect<VariantArm> = [
  { variant: 1, minBlocks: 16 },
  { variant: 2, minBlocks: 2, minTerms: 256 },
  { variant: 3, minBlocks: 1 },
  { variant: 0, minBlocks: 0 },
];
/** The launch rule of a split contraction, whose term count is its lanes per chunk. */
export const splitSelection: LaunchSelect<VariantArm> = [
  { variant: 1, minBlocks: 16 },
  { variant: 2, minBlocks: 2, minTerms: 64 },
  { variant: 3, minBlocks: 1 },
  { variant: 0, minBlocks: 0 },
];

/** The greedy grouping; when it puts a tileable contraction in a block-mode kernel, the grouping without that. */
export function chooseFusion(fn: TixFn, options: { split?: boolean } = {}): FusionChoice {
  const greedy = decideFusion(fn);
  const tileable = new Set(
    statements(fn)
      .filter(s => typeof contractionForm(s, new Set([s.name]), options) !== 'string')
      .map(s => s.name),
  );
  const blocked = fusionPlan(fn, greedy).groups.some(g => g.mapping === 'block' && g.statements.some(n => tileable.has(n)));
  return blocked ? decideFusion(fn, { noBlock: tileable }) : greedy;
}

/** The dim whose innermost axis the operand's last index steps by 1: consecutive threads copy along it. */
function fastDim(fn: TixFn, contraction: string, dims: Record<Dim, string[]>, tensor: string, operand: 'm' | 'n'): Dim {
  const s = statements(fn).find(t => t.name === contraction)!;
  const load = loadsOf(s.expr).find(e => loadName(e) === tensor)!;
  const indices = load.attrs.indices as Affine[];
  const last = indices[indices.length - 1];
  const unit = (d: Dim) => last.terms.some(([n, c]) => n === dims[d][dims[d].length - 1] && c === 1);
  return unit(operand) ? operand : unit('r') ? 'r' : operand;
}

const loop = (dim: Dim, level: number, factor: number | null, bind: Bind): Loop => ({
  id: `${dim}.${level}`,
  dim,
  level,
  factor,
  bind,
});
/** The loop decision: variant 0 and one tiled variant per tile, for every pointwise kernel with a tileable contraction. */
export function chooseLoops(mod: KernelsModule, tix: TixFn, options: { split?: boolean } = {}): LoopPlan {
  const f = mod.fn(tix.name);
  const kernels: KernelLoops[] = [];
  for (const k of kernelValues(f)) {
    const name = (k.attrs.group as FusionGroup).kernel;
    const found = contractionOf(f, tix, name, options);
    if (typeof found === 'string') continue;
    const { statement, form } = found;
    const plainVariant: Variant = {
      loops: dimsInOrder.map(dim => loop(dim, 0, null, dim === 'r' ? 'serial' : 'thread')),
      stages: [],
    };
    const tiled = tiles.map(
      (t): Variant => ({
        loops: [
          loop('b', 0, null, 'block.z'),
          loop('m', 0, null, 'block.y'),
          loop('n', 0, null, 'block.x'),
          loop('m', 1, t.bm / t.tm, 'thread.y'),
          loop('n', 1, t.bn / t.tn, 'thread.x'),
          loop('r', 0, null, 'serial'),
          loop('r', 1, t.bk, 'unroll'),
          loop('m', 2, t.tm, 'unroll'),
          loop('n', 2, t.tn, 'unroll'),
        ],
        stages: (['m', 'n'] as const).map(operand => ({
          operand,
          at: 'r.0',
          scope: 'shared' as const,
          fast: fastDim(tix, statement, form.dims, form.operands[operand], operand),
        })),
      }),
    );
    kernels.push({
      kernel: name,
      variants: [plainVariant, ...tiled],
      select: form.split ? splitSelection : selection,
      ...(form.split && { split: true }),
    });
  }
  return { kernels };
}

/** Every one-statement kernel with an outermost split reduction gets warp lanes. */
export function chooseWarps(mod: KernelsModule, tix: TixFn): string[] {
  const f = mod.fn(tix.name);
  return kernelValues(f)
    .map(k => (k.attrs.group as FusionGroup).kernel)
    .filter(name => warpViolation(f, tix, name) === undefined);
}

/**
 * The schedule a lowering is given. Each field names a decision's value or its rule; a field left out takes the
 * rule. `split` selects the split-aware decisions (a split sum is a contraction; warp lanes).
 */
export interface SchedulePlan {
  /** `'rule'` is `chooseFusion`, `'unfused'` one kernel per statement, or an explicit grouping */
  readonly fusion?: FusionChoice | 'rule' | 'unfused';
  /** `'rule'` is `chooseLoops`; `'none'` leaves every kernel one thread per output element */
  readonly loops?: 'rule' | 'none';
  /** `'rule'` is `chooseWarps`; `'none'` prints none (the default without `split`) */
  readonly warps?: 'rule' | 'none';
  readonly split?: boolean;
}
/** The workbench's "stage 2": one kernel per statement, nothing tiled. */
export const STAGE2: SchedulePlan = { fusion: 'unfused', loops: 'none', warps: 'none' };

/** The stages of scheduling one function, each a module of the kernels IR (for the CLI's --print). */
export interface Scheduled {
  unfused: KernelsModule;
  fused: KernelsModule;
  tiled: KernelsModule;
  warped: KernelsModule;
}
/** Schedule a function: the unfused module, then fusion, loops and warps as the plan says, each on a clone. */
export function schedule(tix: TixFn, plan: SchedulePlan = {}): Scheduled {
  const { fusion = 'rule', loops = 'rule', split = false, warps = split ? 'rule' : 'none' } = plan;
  const start = unfused(tix);
  const choice = fusion === 'rule' ? chooseFusion(tix, { split }) : fusion === 'unfused' ? unfusedChoice(tix) : fusion;
  if (typeof fusion === 'object') {
    const ok = fusionEligible(tix, fusion);
    if (!ok.ok) throw Error('fusion plan: ' + ok.reason);
  }
  const fused = start.clone().apply(fusePass(tix, choice));
  const tiled = loops === 'rule' ? fused.clone().apply(tilePass(tix, chooseLoops(fused, tix, { split }))) : fused;
  const warped = warps === 'rule' ? tiled.clone().apply(warpPass(tix, chooseWarps(tiled, tix))) : tiled;
  return { unfused: start, fused, tiled, warped };
}
