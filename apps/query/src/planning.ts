// planning.ts — plan properties the join-order planner and the operator choice share: a join's equality keys, the
// FLOAT sums an aggregate adds in arrival order, and the blocks of select and join operators a reordering may change.
import type { Catalog, ColumnId, Expr, QueryMeta } from './model.ts';
import { conjuncts, inScope, reads, readsAny, safe } from './expr.ts';
import { floatAggregate, idOf, postorder, root, shapes } from './plan.ts';
import type { PlanNode, Shape } from './plan.ts';

export type JoinKeys = readonly (readonly [Expr, Expr])[];

function joinConjunctTerms(e: Expr): Expr[] {
  return e.kind === 'and' ? e.args.flatMap(joinConjunctTerms) : [e];
}
/**
 * A join condition as equality keys (each `left = right`, one side's expression reading only the left input, the
 * other only the right) and the residual: what a hash or a merge join needs.
 */
export function splitJoin(
  cond: Expr,
  left: ReadonlyMap<ColumnId, unknown>,
  right: ReadonlyMap<ColumnId, unknown>,
): { keys: JoinKeys; residual?: Expr } {
  const keys: [Expr, Expr][] = [],
    rest: Expr[] = [];
  for (const e of joinConjunctTerms(cond)) {
    if (e.kind === 'cmp' && e.op === '=') {
      const [a, b] = e.args;
      if (inScope(a, left) && inScope(b, right)) {
        keys.push([a, b]);
        continue;
      }
      if (inScope(b, left) && inScope(a, right)) {
        keys.push([b, a]);
        continue;
      }
    }
    rest.push(e);
  }
  return {
    keys,
    ...(rest.length ? { residual: rest.length === 1 ? rest[0] : { kind: 'and' as const, args: rest } } : {}),
  };
}

/** Whether an aggregate operator sums FLOATs. */
export const floatSum = (v: PlanNode, s: ReadonlyMap<PlanNode, Shape>) =>
  v.attrs.aggs.some((g: Parameters<typeof floatAggregate>[0]) => floatAggregate(g, s.get(v.args[0])!.types));

/**
 * The columns an operator's rows are unique on, when it is known: an aggregate's group columns (two groups differ on
 * one of them under ORDER BY's comparison too, since GROUP BY's equality is NULL = NULL and -0 = 0, as the sort's
 * is), kept by the operators that only remove or pass rows and by a projection that passes each of them up.
 */
function uniqueOn(v: PlanNode, input: ReadonlySet<ColumnId> | undefined): ReadonlySet<ColumnId> | undefined {
  switch (v.kind) {
    case 'aggregate':
    case 'hashagg':
    case 'sortagg':
      return new Set(v.attrs.group);
    case 'select':
    case 'filter':
    case 'sort':
    case 'limit':
    case 'distinct':
    case 'hashdistinct':
      return input;
    case 'project': {
      if (!input) return undefined;
      const passed = [...input].map(
        id => v.attrs.exprs.find((x: { id: string; expr: Expr }) => x.expr.kind === 'col' && x.expr.id === id)?.id,
      );
      return passed.every(id => id !== undefined) ? new Set(passed) : undefined;
    }
    default:
      return undefined;
  }
}
/**
 * Whether a sort never compares on its keys that read the bounded columns: the keys before the first of them include
 * every column its rows are unique on, so no two rows tie on those keys. The binder appends every output column to an
 * ORDER BY as tie-breakers; `ORDER BY g` over `GROUP BY g` orders the rows before a tie-breaker that reads a sum.
 */
function sortedBefore(keys: readonly { expr: Expr }[], bounded: ReadonlySet<ColumnId>, unique: ReadonlySet<ColumnId> | undefined) {
  const covered = new Set<ColumnId>();
  for (const { expr } of keys) {
    if (unique && [...unique].every(id => covered.has(id))) return true;
    if (readsAny(expr, bounded)) return false;
    if (expr.kind === 'col') covered.add(expr.id);
  }
  return true;
}

/**
 * Whether a FLOAT sum added in arrival order is only observed: no operator above an aggregate decides anything with
 * it. A limit passes rows up; a selection or a projection may pass the sum up while it reads other columns; a sort may
 * while its keys order the rows before any key that reads the sum (`sortedBefore`). A sort that compares on the sum
 * decides with it: a running sum can order two groups the other way, and a LIMIT above then keeps another group.
 * Then a hash aggregate's running sum is within the reference evaluator's bound of the result; otherwise the exact
 * `sortagg` keeps every decision exact.
 */
export function observesRunning(top: PlanNode, s: ReadonlyMap<PlanNode, Shape>): boolean {
  const unique = new Map<PlanNode, ReadonlySet<ColumnId> | undefined>();
  for (const v of postorder(top)) {
    unique.set(v, uniqueOn(v, v.args.length === 1 ? unique.get(v.args[0]) : undefined));
    if (v.args.length !== 1 || v.kind === 'limit') continue;
    const input = s.get(v.args[0])!;
    if (!input.bounded.size) continue;
    const unbounded = new Map([...input.types].filter(([id]) => !input.bounded.has(id)));
    if (v.kind === 'sort' && sortedBefore(v.attrs.keys, input.bounded, unique.get(v.args[0]))) continue;
    if (v.kind === 'select' && inScope(v.attrs.pred, unbounded)) continue;
    if (v.kind === 'project' && v.attrs.exprs.every((x: { expr: Expr }) => x.expr.kind === 'col' || inScope(x.expr, unbounded)))
      continue;
    return false;
  }
  return true;
}

// ---------- blocks ----------

export type JoinTree = { readonly leaf: string } | { readonly join: readonly [JoinTree, JoinTree] };
/** The planner's proposal for a query: per block root id, a join tree over the block's leaves. */
export type JoinOrders = Readonly<Record<string, JoinTree>>;

export interface Conjunct {
  readonly expr: Expr;
  /** the id of the operator it came from (a selection or a join of the block) */
  readonly origin: string;
  /** the leaves it reads, as a bit set over `Block.leaves` */
  readonly reads: number;
  /** where it is placed: `reads`, or every leaf for a conjunct that reads none (it goes to the root join) */
  readonly mask: number;
}
export interface Block<V extends PlanNode = PlanNode> {
  readonly root: V;
  readonly leaves: readonly V[];
  /** its selections and joins, in pre-order (the root first) */
  readonly interior: readonly V[];
  readonly conjuncts: readonly Conjunct[];
  /** its current join tree, over the leaves' ids */
  readonly tree: JoinTree;
  /** why it may not be reordered, if it may not */
  readonly refusal?: string;
}

/** The largest block the planner and the rebuild handle: leaf sets are bit sets in a 32-bit integer. */
export const MAX_LEAVES = 30;
const isSPJ = (v: PlanNode) => v.kind === 'select' || v.kind === 'join';
export const bits = (mask: number) => {
  let k = 0;
  for (let m = mask; m; m &= m - 1) k++;
  return k;
};

/** Whether an operator's input row order can reach the observation through it. */
export function orderReaches(meta: QueryMeta, v: PlanNode, ordered: boolean): boolean {
  if (v.kind === 'limit') return true;
  if (v.kind !== 'sort') return ordered;
  return ordered && !meta.output.every(c => v.attrs.keys.some((k: { expr: Expr }) => k.expr.kind === 'col' && k.expr.id === c.id));
}

/**
 * The blocks of a query with at least two leaves: maximal sub-plans of selections and joins. As a bag a block is the
 * product of its leaves filtered by its conjuncts, so any join tree over the same leaves with the same conjuncts gives
 * the same bag. A block is refused for reordering when a conjunct can raise (a reordering evaluates it on other rows)
 * or when its row order reaches the observation (a reordering changes the order a join produces).
 */
export function blocksOf<V extends PlanNode>(
  fn: { entry: any; meta: Record<string, any> },
  catalog: Catalog,
): Block<V>[] {
  const meta = fn.meta as QueryMeta;
  const top = root<V>(fn);
  const parent = new Map<PlanNode, PlanNode>();
  const all = postorder(top);
  for (const v of all) for (const i of v.args) parent.set(i, v);
  const s = shapes(top, catalog);
  const ordered = new Map<PlanNode, boolean>();
  (function visit(v: PlanNode, reaches: boolean) {
    ordered.set(v, reaches);
    const inputOrder = orderReaches(meta, v, reaches);
    for (const input of v.args) visit(input, inputOrder);
  })(top, meta.ordered);
  const out: Block<V>[] = [];
  for (const blockRoot of all) {
    const up = parent.get(blockRoot);
    if (!isSPJ(blockRoot) || (up !== undefined && isSPJ(up))) continue;
    const leaves: V[] = [],
      interior: V[] = [],
      found: { expr: Expr; origin: string }[] = [];
    const tree = (function visit(v: V): JoinTree {
      if (v.kind === 'select') {
        interior.push(v);
        for (const expr of conjuncts(v.attrs.pred)) found.push({ expr, origin: idOf(v) });
        return visit(v.args[0] as V);
      }
      if (v.kind === 'join') {
        interior.push(v);
        for (const expr of conjuncts(v.attrs.cond)) found.push({ expr, origin: idOf(v) });
        return { join: [visit(v.args[0] as V), visit(v.args[1] as V)] };
      }
      leaves.push(v);
      return { leaf: idOf(v) };
    })(blockRoot as V);
    if (leaves.length < 2) continue;
    const every = (1 << leaves.length) - 1;
    const owner = new Map<string, number>();
    leaves.forEach((leaf, i) => {
      for (const column of s.get(leaf)!.types.keys()) owner.set(column, i);
    });
    const blockConjuncts = found.map(({ expr, origin }) => {
      let mask = 0;
      for (const column of reads(expr)) mask |= 1 << owner.get(column)!;
      return { expr, origin, reads: mask, mask: mask || every };
    });
    const refusal =
      leaves.length > MAX_LEAVES
        ? `more than ${MAX_LEAVES} tables (leaf sets are 32-bit sets)`
        : blockConjuncts.some(c => !safe(c.expr))
          ? 'a conjunct can raise (arithmetic): a reordering evaluates it on other rows'
          : ordered.get(blockRoot)
            ? 'the order of its rows reaches the observation'
            : undefined;
    out.push({ root: blockRoot as V, leaves, interior, conjuncts: blockConjuncts, tree, ...(refusal ? { refusal } : {}) });
  }
  return out;
}

/**
 * The selections a leaf carries after a rebuild, bottom-up: the conjuncts placed on it (those reading only it),
 * grouped by the operator they came from, the group from the deepest origin nearest the leaf.
 */
export function leafGroups(block: Block, leaf: number): { origin: string; exprs: Expr[] }[] {
  const groups: { origin: string; exprs: Expr[] }[] = [];
  for (const c of block.conjuncts) {
    if (c.mask !== 1 << leaf) continue;
    const g = groups.find(g => g.origin === c.origin);
    if (g) g.exprs.push(c.expr);
    else groups.push({ origin: c.origin, exprs: [c.expr] });
  }
  return groups.reverse();
}

/** The conjuncts a join of the leaf sets `a` and `b` applies: those it covers and neither side covers alone. */
export const joinConjuncts = (block: Block, a: number, b: number): Expr[] =>
  block.conjuncts
    .filter(c => (c.mask & (a | b)) === c.mask && (c.mask & a) !== c.mask && (c.mask & b) !== c.mask)
    .map(c => c.expr);

/** The leaves of a tree, in order. */
export function treeLeaves(t: JoinTree): string[] {
  return 'leaf' in t ? [t.leaf] : [...treeLeaves(t.join[0]), ...treeLeaves(t.join[1])];
}
