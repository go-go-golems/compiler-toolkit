// fusion.ts — which statements of a Tix function share a CUDA kernel without changing any result bit, decided from the
// Tix IR alone (the workbench's src/tensor/fusion.ts, on the toolkit's values).
//
// A group is a contiguous run of statements whose first `depth` axes have equal extents (the block domain). A
// statement joins the current group when it reads a member, and every read of a member has, in each of the first
// `depth` positions, exactly the reader's own axis there. Each block-domain point then needs only its own slice of
// every member, so the group computes its members in order, point by point:
//   - thread mode (every member has rank `depth`): one thread per point; a member is a register;
//   - block mode (some member has trailing axes): one block per point; a member's row lives in a row buffer, a member
//     with no trailing axes is computed by thread 0, and `__syncthreads()` separates the members.
// Every element is still computed by one thread with the same scalar code, so its evaluation order is unchanged.
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { distanceVector, isZero, plain, same, text, type Affine } from './affine.ts';
import { isScalar, loadName, loadsOf, metaOf, outerReductions, reduceOp, statements, type Statement, type TixFn } from './ir.ts';

export interface FusionGroup {
  kernel: string;
  /** member statements, in source order */
  statements: string[];
  /** the number of leading axes the members share (the block domain) */
  depth: number;
  mapping: 'thread' | 'block';
  /** members written to global memory: the result, those read by a later kernel, and every singleton */
  stored: string[];
  /** block mode: members read by a later member, kept in a row buffer */
  buffered: string[];
  /** block mode: other tensors whose block-domain rows are copied to a row buffer before the members run */
  staged: string[];
  /** block mode: reductions whose terms all threads compute into a term buffer before thread 0 folds them in order */
  terms: { statement: string; reduction: number }[];
  /** block mode: `statement`'s row is written over the row buffer of `over` */
  inPlace: { statement: string; over: string }[];
  /** block mode: members with trailing axes and a reduction worth staging, which the gate counts lanes for */
  heavy: string[];
  /** block mode: the host decides at launch between this kernel and its members one by one */
  gated: boolean;
  /** why the statements share this kernel */
  reasons: string[];
}
export interface FusionRefusal {
  statement: string;
  kernel: string;
  reason: string;
}
export interface FusionPlan {
  fn: string;
  groups: FusionGroup[];
  refusals: FusionRefusal[];
  /** reductions of block-mode members whose terms are not staged, with the reason */
  termRefusals: FusionRefusal[];
}
/** The fusion decision as data: the grouping, in order, and each group's shared leading axes. */
export interface FusionChoice {
  groups: { statements: string[]; depth: number; reasons: string[] }[];
  refusals: FusionRefusal[];
}

const loads = (s: Statement) => loadsOf(s.expr);

/** The deepest block domain s can share with the group's members, or 0 with the reason it cannot join. */
function joinDepth(s: Statement, members: Statement[], depth: number): { depth: number; reason: string } {
  const names = new Set(members.map(m => m.name));
  const reads = loads(s).filter(e => names.has(loadName(e)));
  if (!reads.length) return { depth: 0, reason: 'reads no tensor of the kernel (no horizontal fusion)' };
  let k = Math.min(depth, s.axes.length),
    reason = `it has ${s.axes.length} ${s.axes.length === 1 ? 'axis' : 'axes'}`;
  for (let p = 0; p < k; p++)
    if (!same(s.shape[p], members[0].shape[p])) {
      [k, reason] = [p, `its axis ${p} has extent ${text(s.shape[p])}, the kernel's ${text(members[0].shape[p])}`];
      break;
    }
  for (const r of reads) {
    const indices = r.attrs.indices as Affine[];
    const distances = distanceVector(
      s.axes.slice(0, k).map(a => a.id),
      indices.slice(0, k),
    );
    for (let p = 0; p < k; p++)
      if (!isZero(distances[p])) {
        [k, reason] = [p, `reads ${loadName(r)} at index ${text(indices[p])} in position ${p}, not its own axis there`];
        break;
      }
  }
  return { depth: k, reason };
}

/** Bodies worth a term pass: below this many single-instruction operations one thread's loop was faster. */
export const staging = { cheapOperations: 4 };
/** A body's work for one thread: the number of + - * and negations, or Infinity with anything costlier. */
function work(e: AnyValue): number {
  if (e.kind === 'reduce.sum' || e.kind === 'reduce.max') return Infinity;
  if (!isScalar(e) || e.kind === 'fma') return e.kind === 'fma' ? Infinity : 0;
  return e.args.reduce((n, a) => n + work(a), ['add', 'sub', 'mul', 'neg'].includes(e.kind) ? 1 : Infinity);
}

/** The launch gate's measured thresholds (the workbench's IRWB-030-E): row length, grid size, heavy lanes. */
export const gate = { fullRow: 96, smallGrid: 1024, heavyLanes: [19, 24] as [number, number] };

export interface FusionOptions {
  /** statements that must not be computed in block mode (tileable contractions): each starts its own kernel */
  noBlock?: ReadonlySet<string>;
}

/** The greedy choice: a statement joins the kernel before it at the deepest block domain `joinDepth` finds. */
export function decideFusion(fn: TixFn, options: FusionOptions = {}): FusionChoice {
  const noBlock = options.noBlock ?? new Set<string>();
  const runs: { members: Statement[]; depth: number; reasons: string[] }[] = [];
  const refusals: FusionRefusal[] = [];
  for (const s of statements(fn)) {
    const current = runs.length ? runs[runs.length - 1] : undefined;
    if (current && noBlock.has(s.name))
      refusals.push({
        statement: s.name,
        kernel: 'k' + (runs.length - 1),
        reason: 'it is a tileable contraction, which starts its own kernel',
      });
    else if (current) {
      const join = joinDepth(s, current.members, current.depth);
      const locked = current.members.find(m => noBlock.has(m.name));
      if (locked && join.depth > 0 && (join.depth < current.depth || s.axes.length > join.depth))
        Object.assign(join, { depth: 0, reason: `it would put the tileable contraction ${locked.name} in block mode` });
      if (join.depth > 0) {
        if (join.depth < current.depth)
          current.reasons.push(
            `${s.name} narrows the block domain to ${join.depth} ${join.depth === 1 ? 'axis' : 'axes'}: ${join.reason}`,
          );
        current.members.push(s);
        current.depth = join.depth;
        continue;
      }
      refusals.push({ statement: s.name, kernel: 'k' + (runs.length - 1), reason: join.reason });
    }
    runs.push({ members: [s], depth: s.axes.length, reasons: [] });
  }
  return {
    groups: runs.map(r => ({ statements: r.members.map(m => m.name), depth: r.depth, reasons: r.reasons })),
    refusals,
  };
}
/** Every statement alone (the workbench's "stage 2"). */
export const unfusedChoice = (fn: TixFn): FusionChoice => ({
  groups: statements(fn).map(s => ({ statements: [s.name], depth: s.axes.length, reasons: [] })),
  refusals: [],
});

/**
 * Whether a grouping is legal: the groups are the statements in order; a statement alone keeps all its axes; otherwise
 * 1 <= depth <= every member's rank with equal leading extents; and every read of a member is at the reader's own
 * point in the domain (distance zero). An explicit grouping given on the command line is checked with this.
 */
export function fusionEligible(fn: TixFn, choice: FusionChoice): { ok: boolean; reason?: string } {
  const no = (reason: string) => ({ ok: false, reason });
  const all = statements(fn);
  if (!Array.isArray(choice?.groups) || choice.groups.some(g => !Array.isArray(g?.statements)))
    return no('the plan is not a list of groups');
  const order = choice.groups.flatMap(g => g.statements);
  if (order.length !== all.length || all.some((s, i) => s.name !== order[i]))
    return no(`the groups are not the statements ${all.map(s => s.name).join(', ')} in order`);
  let at = 0;
  for (const [g, group] of choice.groups.entries()) {
    const members = all.slice(at, (at += group.statements.length));
    const { depth } = group;
    if (!members.length) return no(`group ${g} is empty`);
    if (members.length === 1) {
      if (depth !== members[0].axes.length)
        return no(`${members[0].name} is alone in group ${g}, whose domain must be all its axes`);
      continue;
    }
    if (!Number.isInteger(depth) || depth < 1) return no(`group ${g} shares no leading axis`);
    for (const s of members) {
      if (s.axes.length < depth) return no(`${s.name} has ${s.axes.length} axes, group ${g}'s domain has ${depth}`);
      const p = s.shape.slice(0, depth).findIndex((d, q) => !same(d, members[0].shape[q]));
      if (p >= 0)
        return no(`axis ${p} of ${s.name} has extent ${text(s.shape[p])}, group ${g}'s ${text(members[0].shape[p])}`);
    }
    const names = new Set(members.map(m => m.name));
    for (const s of members) {
      const axes = s.axes.slice(0, depth).map(a => a.id);
      for (const r of loads(s).filter(e => names.has(loadName(e)))) {
        const indices = r.attrs.indices as Affine[];
        const p = distanceVector(axes, indices.slice(0, depth)).findIndex(d => !isZero(d));
        if (p >= 0)
          return no(`${s.name} reads ${loadName(r)} at index ${text(indices[p])} in position ${p}, not its own axis there`);
      }
    }
  }
  return { ok: true };
}

/** The kernels of a grouping: what each stores, buffers and stages, derived from the function. */
export function fusionPlan(fn: TixFn, choice: FusionChoice): FusionPlan {
  const all = statements(fn);
  const byName = new Map(all.map(s => [s.name, s]));
  const runs = choice.groups.map(g => ({
    members: g.statements.map(n => byName.get(n)!),
    depth: g.depth,
    reasons: g.reasons,
  }));
  const { refusals } = choice;
  const termRefusals: FusionRefusal[] = [];
  const readers = new Map<string, number[]>();
  runs.forEach((run, g) =>
    run.members.forEach(s =>
      loads(s).forEach(e => readers.set(loadName(e), [...(readers.get(loadName(e)) ?? []), g])),
    ),
  );
  const result = metaOf(fn).result;
  const tensors = new Map<string, { shape: Affine[] }>([
    ...metaOf(fn).params.map(p => [p.name, p] as [string, { shape: Affine[] }]),
    ...all.map(s => [s.name, s] as [string, { shape: Affine[] }]),
  ]);
  const groups = runs.map(({ members, depth, reasons }, g): FusionGroup => {
    const names = new Set(members.map(m => m.name));
    const single = members.length === 1;
    const stored = members
      .filter(m => single || m.name === result || (readers.get(m.name) ?? []).some(r => r > g))
      .map(m => m.name);
    const block = members.some(m => m.axes.length > depth);
    const buffered = block
      ? members.filter((m, i) => members.slice(i + 1).some(r => loads(r).some(e => loadName(e) === m.name)))
      : [];
    const staged = new Set<string>();
    if (block)
      for (const m of members)
        for (const e of loads(m)) {
          const t = tensors.get(loadName(e))!;
          if (names.has(loadName(e)) || t.shape.length <= depth) continue;
          const rows = members[0].shape.slice(0, depth);
          const indices = e.attrs.indices as Affine[];
          if (rows.every((d, p) => same(d, t.shape[p]) && plain(indices[p]) === m.axes[p].id)) staged.add(loadName(e));
        }
    // Term staging: a member with no trailing axes has one element per block, computed by thread 0 while the others
    // wait. Its outermost reductions' bodies do not depend on the accumulator, so all threads compute the terms and
    // thread 0 folds them in order. A body that is one load from a row buffer is already a term in shared memory.
    const terms: FusionGroup['terms'] = [],
      heavy = new Set<string>();
    const rowBuffers = new Set([...staged, ...buffered.map(m => m.name)]);
    if (block)
      for (const m of members) {
        const ownRow = (e: AnyValue) =>
          rowBuffers.has(loadName(e)) &&
          (e.attrs.indices as Affine[]).slice(0, depth).every((a, p) => plain(a) === m.axes[p].id);
        outerReductions(m.expr).forEach((r, reduction) => {
          const refuse = (reason: string) =>
            termRefusals.push({ statement: m.name, kernel: 'k' + g, reason: `${reduceOp(r)} ${reduction}: ${reason}` });
          const body = r.arg(0);
          if (body.kind === 'load' && ownRow(body)) return;
          const n = work(body);
          if (m.axes.length > depth) {
            if (n >= staging.cheapOperations) heavy.add(m.name);
            return refuse('every thread of the block computes elements of the row, so none is idle');
          }
          if (r.attrs.fused) return refuse("a fused sum's terms are exact products, not binary32 values");
          if (n < staging.cheapOperations)
            return refuse(
              `the body is ${n} single-instruction operation${n === 1 ? '' : 's'}; below ${staging.cheapOperations} one thread's loop is faster`,
            );
          terms.push({ statement: m.name, reduction });
        });
      }
    // Writing a member over the row it is computed from: B takes A's buffer when both rows have the same extents,
    // every read of A in B is at B's own element, and no later member reads A.
    const inPlace: FusionGroup['inPlace'] = [];
    if (block)
      members.forEach((b, at) => {
        if (b.axes.length === depth || !rowBuffers.has(b.name)) return;
        const own = (e: AnyValue) => {
          const indices = e.attrs.indices as Affine[];
          return indices.length === b.axes.length && indices.every((a, p) => plain(a) === b.axes[p].id);
        };
        const over = [...rowBuffers].find(a => {
          const reads = loads(b).filter(e => loadName(e) === a);
          const rest = tensors.get(a)!.shape.slice(depth);
          return (
            a !== b.name &&
            reads.length > 0 &&
            reads.every(own) &&
            rest.length === b.shape.length - depth &&
            rest.every((d, p) => same(d, b.shape[depth + p])) &&
            !members.slice(at + 1).some(m => loads(m).some(e => loadName(e) === a))
          );
        });
        if (over) inPlace.push({ statement: b.name, over });
      });
    const axes = members[0].shape.slice(0, depth).map(text).join(', ');
    const why = single
      ? []
      : block
        ? [
            `one block per point of [${axes}] instead of one thread per element; the members run in order, ` +
              'separated by barriers, each element by one thread',
            ...members
              .filter(m => m.axes.length === depth)
              .map(m => `thread 0 computes ${m.name} (one element per row) in the meaning's order`),
            ...(staged.size ? [`rows of ${[...staged].join(', ')} are staged in the row buffer`] : []),
            ...inPlace.map(p => `${p.statement} is written over the row of ${p.over}`),
            ...terms.map(
              t => `all threads compute the terms of ${t.statement}'s reduction ${t.reduction}; thread 0 folds them in order`,
            ),
          ]
        : [`one thread per element of [${axes}] computes ${members.map(m => m.name).join(', ')} in registers`];
    return {
      kernel: 'k' + g,
      statements: members.map(m => m.name),
      depth,
      mapping: block ? 'block' : 'thread',
      stored,
      buffered: buffered.map(m => m.name),
      staged: [...staged],
      terms,
      inPlace,
      heavy: [...heavy],
      gated: block,
      reasons: [...why, ...reasons],
    };
  });
  return { fn: fn.name, groups, refusals, termRefusals };
}

/** One thread-mode kernel per statement. */
export function unfusedPlan(fn: TixFn): FusionPlan {
  return {
    fn: fn.name,
    groups: statements(fn).map((s, g) => ({
      kernel: 'k' + g,
      statements: [s.name],
      depth: s.axes.length,
      mapping: 'thread',
      stored: [s.name],
      buffered: [],
      staged: [],
      terms: [],
      inPlace: [],
      heavy: [],
      gated: false,
      reasons: [],
    })),
    refusals: [],
    termRefusals: [],
  };
}
