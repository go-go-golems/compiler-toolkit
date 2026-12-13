// schedule.ts — the schedule of a Tix function's kernels, as a second toolkit IR.
//
// A schedule function has the Tix function's parameters, one value per CUDA kernel, in launch order, and an `out`
// value for each tensor a kernel writes to global memory; a kernel's arguments are the tensors it reads from global
// memory (parameters, or earlier kernels' `out`s), and `ret` returns the result. Three ops are the three kinds of
// kernel (the workbench's src/tensor/schedule.ts):
//   - pointwise: one thread per element, the members in registers;
//   - rows: block mode, one block per point of the block domain (fusion.ts), with a launch gate when it has members
//     to run one by one instead;
//   - contraction: a pointwise group whose one reduction is a tileable contraction, with loop-nest variants over the
//     flattened dims b (batch), m and n (output axes only one operand reads) and r (the reduction axes in the
//     meaning's order), and a launch rule that picks a variant.
// The schedule starts as one pointwise kernel per statement (`unfused`); the passes `fuse`, `tile` and `warp` change it
// as a plan says, with the toolkit's mutations, so every kernel's history says which pass made it (strategy.ts makes
// the plans).
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, FnOf, ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';
import { add, constant, direction, distanceVector, orderViolation, stripMine, variable, type Direction } from './affine.ts';
import { fusionPlan, gate, unfusedPlan, type FusionChoice, type FusionGroup, type FusionPlan } from './fusion.ts';
import {
  isReduce,
  loadName,
  metaOf,
  outerReductions,
  reductions,
  statements,
  type Statement,
  type TixFn,
} from './ir.ts';

export type Dim = 'b' | 'm' | 'n' | 'r';
export const dimsInOrder: readonly Dim[] = ['b', 'm', 'n', 'r'];
export type Bind = 'serial' | 'thread' | 'block.x' | 'block.y' | 'block.z' | 'thread.x' | 'thread.y' | 'unroll';
const binds: readonly Bind[] = ['serial', 'thread', 'block.x', 'block.y', 'block.z', 'thread.x', 'thread.y', 'unroll'];
export interface Loop {
  /** `<dim>.<level>`; level 0 is the outermost part of the dim */
  id: string;
  dim: Dim;
  level: number;
  /** iterations; null (level 0 only) is the rest: the extent ceil-divided by the inner levels' product */
  factor: number | null;
  bind: Bind;
}
export interface Stage {
  /** the operand whose tile is copied: the one that varies with m, or with n */
  operand: 'm' | 'n';
  /** the loop at whose every iteration the tile is copied (an r loop) */
  at: string;
  scope: 'shared';
  /** the dim whose consecutive elements are adjacent in global memory; consecutive threads copy along it */
  fast: Dim;
}
export interface Variant {
  loops: Loop[];
  stages: Stage[];
}
/** A contraction kernel's launch rule: the first accepting arm wins; variant 0 is the unconditional plain kernel. */
export interface VariantArm {
  variant: number;
  minBlocks: number;
  minTerms?: number;
}
export interface GateGuard {
  fullRow: number;
  smallGrid: number;
  heavyLanes: readonly [number, number];
  heavy: readonly string[];
}
export type GateArm = { gate: 'fused'; guard: GateGuard } | { gate: 'unfused' };
export type GateSelect = readonly [Extract<GateArm, { gate: 'fused' }>, Extract<GateArm, { gate: 'unfused' }>];
export type LaunchSelect<Arm = GateArm | VariantArm> = readonly Arm[];

export interface ContractionKernel {
  name: string;
  kind: 'contraction';
  group: FusionGroup;
  contraction: string;
  dims: Record<Dim, string[]>;
  operands: { m: string; n: string };
  variants: Variant[];
  select: LaunchSelect<VariantArm>;
  /** a split contraction: the chunk is the last batch dim, and phase 2 folds the partials in chunk order */
  split?: { chunk: string; fold: 'serial' };
}
export type ScheduleKernel =
  | { name: string; kind: 'pointwise'; group: FusionGroup; warp?: true }
  | { name: string; kind: 'rows'; group: FusionGroup; select?: GateSelect; warp?: true }
  | ContractionKernel;
/** What the emitter reads: the Tix function and its kernels in launch order. */
export interface Schedule {
  fn: TixFn;
  kernels: ScheduleKernel[];
}

// ---- the schedule IR ----

const groupText = (v: AnyValue) => {
  const g = v.attrs.group as FusionGroup;
  return `[${g.statements.join(', ')}] depth ${g.depth}${v.attrs.warp ? ' warp' : ''}`;
};
const readsText = (v: AnyValue) => v.args.map(a => a.ref).join(', ');
export const Kernels = tk
  .ir('kernels')
  .use(tk.frag.cfg)
  .op('pointwise', {
    args: '*',
    effect: 'launch',
    attrs: { group: 'any', warp: 'bool?' },
    format: v => `pointwise ${groupText(v)} reads ${readsText(v)}`,
  })
  .op('rows', {
    args: '*',
    effect: 'launch',
    attrs: { group: 'any', select: 'any?', warp: 'bool?' },
    format: v =>
      `rows ${groupText(v)}${v.attrs.select ? ' gated' : ''} stores ${(v.attrs.group as FusionGroup).stored.join(', ')} reads ${readsText(v)}`,
  })
  .op('contraction', {
    args: '*',
    effect: 'launch',
    attrs: {
      group: 'any',
      contraction: 'str',
      dims: 'any',
      operands: 'any',
      variants: 'any',
      select: 'any',
      split: 'any?',
    },
    format: v => {
      const d = v.attrs.dims as Record<Dim, string[]>;
      return (
        `contraction ${groupText(v)} of ${v.attrs.contraction} b=(${d.b}) m=(${d.m}) n=(${d.n}) r=(${d.r}) ` +
        `${(v.attrs.variants as Variant[]).length} variants${v.attrs.split ? ' split' : ''} reads ${readsText(v)}`
      );
    },
  })
  .op('out', { args: 1, attrs: { tensor: 'str' }, format: v => `out ${v.arg(0).ref} ${v.attrs.tensor}` });

export type KernelsIR = typeof Kernels;
export type KernelValue = ValueOf<KernelsIR>;
export type KernelsFn = FnOf<KernelsIR>;
export type KernelsModule = ModuleOf<KernelsIR>;
const KINDS = ['pointwise', 'rows', 'contraction'];
export const isKernel = (v: AnyValue) => KINDS.includes(v.kind);
export const kernelValues = (f: KernelsFn) => f.values().filter(isKernel);

/** The schedule a kernels function describes, as the emitter reads it. */
export function scheduleOf(f: KernelsFn, tix: TixFn): Schedule {
  return {
    fn: tix,
    kernels: kernelValues(f).map((v): ScheduleKernel => {
      const a = v.attrs as any;
      const name = (a.group as FusionGroup).kernel;
      if (v.kind === 'contraction')
        return {
          name,
          kind: 'contraction',
          group: a.group,
          contraction: a.contraction,
          dims: a.dims,
          operands: a.operands,
          variants: a.variants,
          select: a.select,
          ...(a.split && { split: a.split }),
        };
      return {
        name,
        kind: v.kind as 'pointwise' | 'rows',
        group: a.group,
        ...(a.select && { select: a.select }),
        ...(a.warp && { warp: true as const }),
      };
    }),
  };
}

/** The kind and launch rule of a fusion group's kernel: block-mode groups are rows kernels, the others pointwise. */
function kernelAttrs(group: FusionGroup): { kind: 'pointwise' | 'rows'; select?: GateSelect } {
  if (group.mapping !== 'block') return { kind: 'pointwise' };
  if (group.statements.length === 1) return { kind: 'rows' };
  const [numerator, denominator] = gate.heavyLanes;
  return {
    kind: 'rows',
    select: [
      { gate: 'fused', guard: { ...gate, heavyLanes: [numerator, denominator], heavy: group.heavy } },
      { gate: 'unfused' },
    ],
  };
}

/**
 * Build the kernels of a fusion plan at the builder's place: for each group, a kernel reading what it needs from
 * global memory, and an `out` for each member it stores. `tensors` maps tensor names to the values that hold them, and
 * is updated with the new outs.
 */
function buildGroups(b: any, tix: TixFn, groups: FusionGroup[], tensors: Map<string, AnyValue>) {
  const byName = new Map(statements(tix).map(s => [s.name, s]));
  const made: AnyValue[] = [];
  for (const group of groups) {
    const inGroup = new Set(group.statements);
    const reads = new Set<string>();
    for (const n of group.statements)
      for (const e of tensorsRead(byName.get(n)!)) if (!inGroup.has(e)) reads.add(e);
    const { kind, select } = kernelAttrs(group);
    const args = [...reads].map(r => tensors.get(r)!);
    const k = (kind === 'pointwise' ? b.pointwise(...args, { group }) : b.rows(...args, { group, ...(select && { select }) })).named(
      group.kernel,
    );
    made.push(k);
    for (const n of group.stored) tensors.set(n, b.out(k, { tensor: n }).named(n));
  }
  return made;
}
/** The tensors a statement reads, in first-read order. */
function tensorsRead(s: Statement): string[] {
  const names: string[] = [];
  const walk = (e: AnyValue) => {
    if (e.kind === 'load') {
      if (!names.includes(loadName(e))) names.push(loadName(e));
      return;
    }
    for (const c of isReduce(e) ? [e.arg(0)] : e.args) walk(c);
  };
  walk(s.expr);
  return names;
}

/** The unscheduled function: one pointwise kernel per statement (the workbench's "stage 2"). */
export function unfused(tix: TixFn): KernelsModule {
  const mod = Kernels.module();
  const m = metaOf(tix);
  mod.fn(
    tix.name,
    m.params.map(p => p.name),
    (b, ...params) => {
      const tensors = new Map<string, AnyValue>(m.params.map((p, i) => [p.name, params[i]]));
      buildGroups(b, tix, unfusedPlan(tix).groups, tensors);
      b.ret(tensors.get(m.result)! as any);
    },
  );
  return mod;
}

/**
 * Fusion: regroup the kernels as the choice says (legal by `fusionEligible`). Each new kernel is built before the
 * first kernel of its statements; the outs of the old kernels pass their uses to the new outs; the old kernels and
 * outs are erased together.
 */
export function fusePass(tix: TixFn, choice: FusionChoice) {
  return tk.pass('fuse').doc({ summary: 'group the statements into kernels as the fusion plan says' }).run(fn => {
    const f = fn as KernelsFn;
    if (f.values('contraction').length) throw Error('fuse: a contraction kernel is already scheduled');
    const plan: FusionPlan = fusionPlan(tix, choice);
    const old = kernelValues(f);
    const oldOuts = f.values('out');
    const tensors = new Map<string, AnyValue>(f.params.map(p => [p.name!, p]));
    const kernelOf = new Map<string, AnyValue>();
    for (const k of old) for (const n of (k.attrs.group as FusionGroup).statements) kernelOf.set(n, k);
    for (const group of plan.groups) {
      const b = f.builder(kernelOf.get(group.statements[0])! as any);
      buildGroups(b, tix, [group], tensors);
    }
    for (const o of oldOuts) {
      const now = tensors.get(o.attrs.tensor);
      if (now && now !== o) o.replaceUses(now as any);
    }
    f.eraseAll([...old, ...oldOuts] as any);
  });
}

// ---- contraction forms and loop legality ----

/**
 * The split of a contraction, when `split` is allowed and `r` is `sum(c in blocks) sum(l in tail(c))` over one axis
 * each: the chunk axis and the inner reduction (whose body is then the contraction's body).
 */
function splitOf(r: AnyValue, split: boolean): { chunk: string; inner: AnyValue } | undefined {
  const inner = r.arg(0);
  const axes = r.attrs.axes as import('./ir.ts').Axis[];
  if (!split || r.kind !== 'reduce.sum' || axes.length !== 1 || axes[0].extent.kind !== 'blocks') return undefined;
  if (inner.kind !== 'reduce.sum' || inner.attrs.axes.length !== 1) return undefined;
  const lane = inner.attrs.axes[0].extent;
  return lane.kind === 'tail' && lane.block === axes[0].id ? { chunk: axes[0].id, inner } : undefined;
}

/** The contraction form of a statement (the "tileable contraction"), or why it has none. */
export function contractionForm(
  s: Statement,
  members: ReadonlySet<string> = new Set([s.name]),
  options: { split?: boolean } = {},
): { dims: Record<Dim, string[]>; operands: { m: string; n: string }; reduce: AnyValue; split?: { chunk: string } } | string {
  const all = reductions(s.expr),
    outer = outerReductions(s.expr);
  const splitting = outer.length === 1 ? splitOf(outer[0], options.split === true) : undefined;
  if (all.length !== (splitting ? 2 : 1) || outer.length !== 1) return 'it does not have exactly one reduction';
  const r = splitting ? splitting.inner : outer[0];
  if (r.kind !== 'reduce.sum') return 'its reduction is a max';
  if ((r.attrs.axes as import('./ir.ts').Axis[]).some(a => a.extent.kind !== (splitting ? 'tail' : 'dim')))
    return 'a reduction extent is not a dimension (split-sum)';
  const body = r.arg(0);
  if (body.kind !== 'mul' || body.args.some(a => a.kind !== 'load'))
    return 'the reduction body is not a product of two loads';
  const [x, y] = body.args;
  if (members.has(loadName(x)) || members.has(loadName(y))) return 'an operand is computed in the same kernel';
  const uses = (l: AnyValue) =>
    new Set((l.attrs.indices as import('./affine.ts').Affine[]).flatMap(a => a.terms.map(([n]) => n)));
  const ux = uses(x),
    uy = uses(y);
  const out = s.axes.map(a => a.id);
  const m = out.filter(a => ux.has(a) && !uy.has(a)),
    n = out.filter(a => uy.has(a) && !ux.has(a));
  if (!m.length || !n.length) return 'no output axis is read by one operand only, so a tile has no reuse';
  const b = out.filter(a => !m.includes(a) && !n.includes(a));
  return {
    dims: { b: splitting ? [...b, splitting.chunk] : b, m, n, r: (r.attrs.axes as import('./ir.ts').Axis[]).map(a => a.id) },
    operands: { m: loadName(x), n: loadName(y) },
    reduce: r,
    ...(splitting && { split: { chunk: splitting.chunk } }),
  };
}

/** The member of a pointwise kernel whose reduction is a tileable contraction, with its form, or why there is none. */
export function contractionOf(f: KernelsFn, tix: TixFn, kernel: string, options: { split?: boolean } = {}) {
  const k = kernelValues(f).find(x => (x.attrs.group as FusionGroup).kernel === kernel);
  if (k?.kind !== 'pointwise') return `${kernel} is not a pointwise kernel`;
  const group = k.attrs.group as FusionGroup;
  const members = group.statements.map(n => statements(tix).find(t => t.name === n)!);
  const reducing = members.filter(m => reductions(m.expr).length);
  if (reducing.length !== 1) return `${kernel} has ${reducing.length} members with a reduction, not one`;
  const form = contractionForm(reducing[0], new Set(group.statements), options);
  return typeof form === 'string' ? `${reducing[0].name}: ${form}` : { statement: reducing[0].name, form, k };
}

const parallel = (b: Bind) => b !== 'serial' && b !== 'unroll';
/**
 * The contraction's dependence over (b, m, n, r): term r of an output adds to what term r - 1 left, distance
 * (0, 0, 0, 1). The f32 sum is the source's only when every schedule keeps it forward.
 */
const accumulation: Direction[] = distanceVector(
  dimsInOrder,
  dimsInOrder.map(d => add(variable(d), constant(d === 'r' ? 1 : 0), -1)),
).map(direction);

/** Why a variant's nest does not keep every output's accumulation order, or undefined (for every extent and factor). */
export function accumulationViolation(v: Variant): string | undefined {
  let vectors: Direction[][] = [accumulation];
  const offset = {} as Record<Dim, number>;
  for (const d of [...dimsInOrder].reverse()) {
    const levels = v.loops.filter(l => l.dim === d).length;
    for (let i = 1; i < levels; i++) vectors = stripMine(vectors, dimsInOrder.indexOf(d));
  }
  let next = 0;
  for (const d of dimsInOrder) {
    offset[d] = next;
    next += v.loops.filter(l => l.dim === d).length;
  }
  const position = (l: Loop) => offset[l.dim] + l.level;
  const found = orderViolation(
    vectors,
    v.loops.map(l => ({ position: position(l), parallel: parallel(l.bind) })),
  );
  if (!found) return undefined;
  const loop = v.loops.find(l => position(l) === found.position)!;
  return found.kind === 'parallel'
    ? `reduction loop ${loop.id} is bound to ${loop.bind}: its iterations depend on each other (a reassociation)`
    : `loop ${loop.id} is outside the loops that order it (nest ${v.loops.map(l => l.id).join(' ')}, ` +
        `dependence ${found.vector.join(' ')}): an output would not accumulate its terms in the source's order`;
}

const sharedTileLimit = 48 * 1024;
/** Elements of an operand tile staged at `at`: every point of the loops inside it and of the block's thread loops. */
export function tileElements(v: Variant, operand: 'm' | 'n', at: string): number | undefined {
  const inside = v.loops.slice(v.loops.findIndex(l => l.id === at) + 1);
  const covered = v.loops.filter(
    l => (l.dim === operand || l.dim === 'r') && (inside.includes(l) || l.bind.startsWith('thread.')),
  );
  return covered.some(l => l.factor === null) ? undefined : covered.reduce((p, l) => p * l.factor!, 1);
}

/** Why a variant is not a legal schedule of a contraction, or undefined. */
export function variantViolation(v: Variant): string | undefined {
  const ids = new Set(v.loops.map(l => l.id));
  if (ids.size !== v.loops.length) return 'Duplicate loop id';
  for (const d of dimsInOrder) {
    const levels = v.loops.filter(l => l.dim === d).sort((a, b) => a.level - b.level);
    if (!levels.length) return `No loop over dim ${d}`;
    for (const [i, l] of levels.entries()) {
      if (l.level !== i || l.id !== `${d}.${i}`) return 'Invalid loop levels';
      const ok =
        i === 0
          ? l.factor === null || (Number.isSafeInteger(l.factor) && l.factor > 0)
          : Number.isSafeInteger(l.factor) && l.factor! > 0;
      if (!ok) return 'Invalid loop factor';
      if (!binds.includes(l.bind)) return 'Invalid loop binding';
    }
  }
  const open = v.loops.find(l => l.level === 0 && l.factor !== null);
  if (open) return `${open.id} has a fixed number of iterations, so it does not cover every extent`;
  for (const l of v.loops) {
    if ((l.bind.startsWith('thread.') || l.bind === 'unroll') && l.factor === null)
      return `${l.id} is bound to ${l.bind} and has no fixed number of iterations`;
    if (parallel(l.bind) && l.bind !== 'thread' && v.loops.some(x => x !== l && x.bind === l.bind))
      return `${l.bind} is bound twice`;
  }
  const order = accumulationViolation(v);
  if (order) return order;
  for (const [i, st] of v.stages.entries()) {
    if (v.loops.find(l => l.id === st.at)?.dim !== 'r') return `${st.at} is not a reduction loop`;
    if (v.stages.findIndex(x => x.operand === st.operand) !== i) return `the ${st.operand} operand is staged twice`;
    if (st.fast !== 'r' && st.fast !== st.operand) return `the ${st.operand} operand does not vary with ${st.fast}`;
    const n = tileElements(v, st.operand, st.at);
    if (n === undefined) return 'a loop inside the stage has no fixed number of iterations';
    if (n * 4 * 2 > sharedTileLimit) return `the tile (${n} floats) does not fit ${sharedTileLimit} bytes`;
  }
  return undefined;
}

/** Why a launch rule is not total and minimal over its variants, or undefined. */
export function selectionViolation(kernel: string, variants: readonly Variant[], select: LaunchSelect<VariantArm>) {
  if (!Array.isArray(select) || select.length === 0)
    return `${kernel}: uncovered launch with no tiled variant fitting; the last entry must be the plain fallback`;
  const earlier: VariantArm[] = [];
  const reached = new Set<number>();
  for (const [index, arm] of select.entries()) {
    if (!Number.isSafeInteger(arm.variant) || !variants[arm.variant]) return `${kernel}: the launch rule names a missing variant`;
    if (![arm.minBlocks, arm.minTerms ?? 0].every(n => Number.isSafeInteger(n) && n >= 0))
      return `${kernel}: variant ${arm.variant} has invalid launch bounds`;
    if (arm.variant === 0 && (arm.minBlocks !== 0 || arm.minTerms)) return `${kernel}: the plain variant must be unconditional`;
    if (
      earlier.some(
        e =>
          e.variant === 0 ||
          (e.variant === arm.variant && e.minBlocks <= arm.minBlocks && (e.minTerms ?? 0) <= (arm.minTerms ?? 0)),
      )
    )
      return `${kernel}: unreachable launch arm ${index} (variant ${arm.variant})`;
    earlier.push(arm);
    reached.add(arm.variant);
  }
  if (!reached.has(0))
    return `${kernel}: uncovered launch with no tiled variant fitting; the last entry must be the plain fallback`;
  const missing = variants.findIndex((_, index) => !reached.has(index));
  if (missing !== -1) return `${kernel}: variant ${missing} has no launch arm`;
  return undefined;
}

/** The loop nests of a kernel's variants and its launch rule. */
export interface KernelLoops {
  kernel: string;
  variants: Variant[];
  select: LaunchSelect<VariantArm>;
  /** the kernel's contraction is a split one */
  split?: boolean;
}
export interface LoopPlan {
  kernels: KernelLoops[];
}

/**
 * Loop scheduling: each pointwise kernel the plan names becomes a contraction kernel with the plan's variants and
 * launch rule (`replaceWith`, so its outs read the new kernel). A plan that is not legal throws: every variant keeps
 * the accumulation order and fits its bindings and tiles, and the launch rule is total.
 */
export function tilePass(tix: TixFn, plan: LoopPlan) {
  return tk.pass('tile').doc({ summary: 'give contraction kernels the loop nests, staged tiles and launch rule of the plan' }).run(fn => {
    const f = fn as KernelsFn;
    for (const entry of plan.kernels) {
      const found = contractionOf(f, tix, entry.kernel, { split: entry.split === true });
      if (typeof found === 'string') throw Error(`tile: ${found}`);
      for (const [i, v] of entry.variants.entries()) {
        const why = variantViolation(v);
        if (why) throw Error(`tile: ${entry.kernel} variant ${i}: ${why}`);
      }
      const violation = selectionViolation(entry.kernel, entry.variants, entry.select);
      if (violation) throw Error(`tile: ${violation}`);
      const { statement, form, k } = found;
      k.replaceWith((b: any) =>
        b.contraction(...k.args, {
          group: k.attrs.group,
          contraction: statement,
          dims: form.dims,
          operands: form.operands,
          variants: entry.variants.map(v => ({ loops: v.loops.map(l => ({ ...l })), stages: v.stages.map(s => ({ ...s })) })),
          select: entry.select.map(a => ({ ...a })),
          ...(form.split && { split: { chunk: form.split.chunk, fold: 'serial' as const } }),
        }),
      );
    }
  });
}

/** Whether `e` is a split reduction: one `blocks` axis whose body is the same reduction over its `tail`. */
export function isSplitReduce(e: AnyValue): boolean {
  if (!isReduce(e) || e.attrs.axes.length !== 1 || e.attrs.axes[0].extent.kind !== 'blocks') return false;
  const inner = e.arg(0);
  return (
    inner.kind === e.kind &&
    inner.attrs.axes.length === 1 &&
    inner.attrs.axes[0].extent.kind === 'tail' &&
    inner.attrs.axes[0].extent.block === e.attrs.axes[0].id
  );
}
/** Why a kernel cannot have warp lanes: it must be a one-statement pointwise or rows kernel with an outermost split. */
export function warpViolation(f: KernelsFn, tix: TixFn, kernel: string): string | undefined {
  const k = kernelValues(f).find(x => (x.attrs.group as FusionGroup).kernel === kernel);
  if (!k || k.kind === 'contraction') return `${kernel} is not a pointwise or rows kernel`;
  const group = k.attrs.group as FusionGroup;
  if (group.statements.length !== 1) return `${kernel} has ${group.statements.length} statements, not one`;
  const st = statements(tix).find(t => t.name === group.statements[0])!;
  return outerReductions(st.expr).some(isSplitReduce) ? undefined : `${st.name} has no outermost split reduction`;
}
/** Warp lanes: the named one-statement kernels are printed with one warp per element for their split reductions. */
export function warpPass(tix: TixFn, kernels: readonly string[]) {
  return tk.pass('warp').doc({ summary: 'one warp per element for the split reductions of the named kernels' }).run(fn => {
    const f = fn as KernelsFn;
    for (const name of kernels) {
      const why = warpViolation(f, tix, name);
      if (why) throw Error(`warp: ${why}`);
      kernelValues(f)
        .find(x => (x.attrs.group as FusionGroup).kernel === name)!
        .setAttr('warp', true);
    }
  });
}

// ---- reading a schedule ----

const loopText = (l: Loop) => `${l.id} ${l.bind}${l.factor === null ? '' : ` x${l.factor}`}`;
const armText = (a: VariantArm) =>
  a.variant === 0 && a.minBlocks === 0
    ? 'else variant 0'
    : `variant ${a.variant} if blocks >= ${a.minBlocks} per SM${a.minTerms ? ` and terms >= ${a.minTerms}` : ''}`;
/**
 * The schedule in words, kernel by kernel, in launch order: what each kernel computes and reads, why its statements
 * share it, and for a contraction its loop nests (outermost first) and launch rule; for a gated rows kernel its gate.
 */
export function scheduleText(f: KernelsFn): string {
  const lines: string[] = [];
  for (const k of kernelValues(f)) {
    const g = k.attrs.group as FusionGroup;
    lines.push(
      `${g.kernel}: ${k.kind}${k.attrs.warp ? ' (one warp per element)' : ''} [${g.statements.join(', ')}] ` +
        `reads ${k.args.map(a => a.name).join(', ') || 'nothing'}, stores ${g.stored.join(', ')}`,
    );
    for (const r of g.reasons) lines.push(`  - ${r}`);
    if (k.kind === 'rows' && k.attrs.select) {
      const { guard } = (k.attrs.select as GateSelect)[0];
      lines.push(
        `  gate: fused if the longest row >= ${guard.fullRow} or the grid <= ${guard.smallGrid} blocks` +
          (guard.heavy.length ? `, and ${guard.heavy.join(', ')} fill >= ${guard.heavyLanes[0]}/${guard.heavyLanes[1]} of the SM's threads` : '') +
          '; else the members one by one',
      );
    }
    if (k.kind === 'contraction') {
      const d = k.attrs.dims as Record<Dim, string[]>;
      lines.push(
        `  contraction ${k.attrs.contraction}: m=(${d.m}) n=(${d.n}) b=(${d.b}) r=(${d.r})` +
          (k.attrs.split ? `, split: chunk ${k.attrs.split.chunk} folded in order` : ''),
      );
      for (const [i, v] of (k.attrs.variants as Variant[]).entries()) {
        const staged = v.stages.map(s => `${s.operand} tile staged at ${s.at} (fast ${s.fast})`).join(', ');
        lines.push(`  variant ${i}: ${v.loops.map(loopText).join(', ')}${staged ? `; ${staged}` : ''}`);
      }
      lines.push(`  launch: ${(k.attrs.select as VariantArm[]).map(armText).join('; ')}`);
    }
  }
  return lines.join('\n');
}
