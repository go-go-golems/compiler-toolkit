// planner.ts — the cost-based decisions: the join order of every reorderable block, and the physical operator of
// every join and aggregate.
//
// Join order, per block (`blocksOf`): the leaves are estimated with their one-leaf conjuncts applied as the rebuild
// places them; the join graph has an edge for every conjunct reading exactly two leaves (a conjunct reading more is
// applied at the lowest join covering it, not an edge). When the graph is disconnected, every pair of leaves in
// different components gets an edge, so cross products appear only between components.
//   - up to `DP_LIMIT` (10) leaves: DPccp over the csg-cmp pairs (`dpccp.ts`), combined by increasing size of their
//     union, so both sides' best plans are final. Bushy.
//   - above: greedy operator ordering (Fegaras, DEXA 1998): join the adjacent pair of current trees whose join has
//     the fewest estimated rows (then the lower cost), until one tree is left. Bushy.
// A join costs its cheapest operator by the cost table (`cheapestJoin`); a leaf its scan and its selections. If the
// best tree is not cheaper than the block's current one by the relative margin `MARGIN`, the current tree is kept.
//
// `joinOrder` is the pass that rebuilds each planned block on its tree, every conjunct at the lowest join covering
// the leaves it reads. A rebuilt join covering the leaves of an old join keeps that join's id, the block's root keeps
// its id, a selection keeps the id of the operator its conjuncts came from; others are minted.
//
// Operator choice, per operator (`physicalChoice`): the cheapest join operator, and `hashagg` or `sortagg` by the
// cost table (`sortagg` on a tie, and whenever a later operator reads a FLOAT sum added in arrival order). Merge joins
// are not chosen: with the cost table, a hash join is never more expensive than a merge join that needs a sort.
import { tk } from '@go-go-golems/compiler-toolkit';
import { cardinality, joinCost, joinEstimate, selectEstimate, sortCost } from './cost.ts';
import type { Estimates, NodeEstimate } from './cost.ts';
import { canOverflow, canonical, conjunction, conjuncts } from './expr.ts';
import { catalogOf } from './logical.ts';
import type { LogicalFn, LogicalValue } from './logical.ts';
import { csgCmpPairs, neighbours } from './dpccp.ts';
import { idOf, root, shapes } from './plan.ts';
import {
  bits,
  blocksOf,
  floatSum,
  joinConjuncts,
  leafGroups,
  observesRunning,
  splitJoin,
} from './planning.ts';
import type { Block, JoinOrders, JoinTree } from './planning.ts';
import type { Expr } from './model.ts';

/** The largest block the dynamic program plans; larger blocks are planned greedily. */
export const DP_LIMIT = 10;
/**
 * The relative margin by which a tree must be cheaper than the block's current one to replace it: two association
 * orders of the same sums and products differ by a relative error below (terms + factors)·2⁻⁵³ < 1e-13 for blocks of
 * ten tables.
 */
export const MARGIN = 1e-9;

export type OperatorChoice =
  | { readonly op: 'nljoin' | 'mergejoin' | 'sortagg' | 'hashagg' }
  | { readonly op: 'hashjoin'; readonly build: 'left' | 'right' };
type JoinChoice = { readonly op: 'nljoin' } | { readonly op: 'hashjoin'; readonly build: 'left' | 'right' };

/** The cheapest join operator by the cost table: a hash join (with an equality key) builds on the smaller input. */
export function cheapestJoin(
  l: number,
  r: number,
  out: number,
  keyed: boolean,
  strictResidual: boolean,
): { readonly choice: JoinChoice; readonly cost: number } {
  const nested = joinCost('nljoin', l, r, out);
  if (!keyed) return { choice: { op: 'nljoin' }, cost: nested };
  const build = l < r ? 'left' : 'right';
  const hash = joinCost('hashjoin', l, r, out, build, strictResidual);
  return hash < nested ? { choice: { op: 'hashjoin', build }, cost: hash } : { choice: { op: 'nljoin' }, cost: nested };
}

/** A sub-plan of a block: the leaves it covers (a bit set), its tree, its estimate and its cost. */
interface Item {
  readonly mask: number;
  readonly tree: JoinTree;
  readonly est: NodeEstimate;
  readonly cost: number;
}
export interface BlockPlan {
  readonly tree: JoinTree;
  /** the block's estimated cost: its joins, and its scans and selections */
  readonly cost: number;
  readonly rows: number;
  /** `current` when no tree was cheaper than the block's own */
  readonly method: 'dpccp' | 'greedy' | 'current';
  /** the block's own tree and its cost */
  readonly current: { readonly tree: JoinTree; readonly cost: number };
}

const lowest = (mask: number) => 31 - Math.clz32(mask & -mask);

/** The block's join graph: an edge per two-leaf conjunct; when disconnected, every pair across components too. */
export function joinGraph(block: Block): number[] {
  const n = block.leaves.length;
  const adj = new Array<number>(n).fill(0);
  for (const c of block.conjuncts)
    if (bits(c.reads) === 2) {
      const i = lowest(c.reads),
        j = lowest(c.reads & ~(1 << i));
      adj[i] |= 1 << j;
      adj[j] |= 1 << i;
    }
  const component = new Array<number>(n).fill(0);
  for (let v = 0; v < n; v++) {
    if (component[v]) continue;
    let seen = 1 << v;
    for (let grown = seen; grown; ) {
      const next = neighbours(adj, seen);
      grown = next & ~seen;
      seen |= next;
    }
    for (let m = seen; m; m &= m - 1) component[lowest(m)] = seen;
  }
  for (let i = 0; i < n; i++) adj[i] |= ((1 << n) - 1) & ~component[i];
  return adj;
}

/** Plan one block (`dpLimit` lowers the dynamic program's limit, to test the greedy fallback). */
export function planBlock(block: Block, estimates: Estimates, options: { readonly dpLimit?: number } = {}): BlockPlan {
  const n = block.leaves.length,
    all = (1 << n) - 1;
  const adj = joinGraph(block);
  const leaf = (i: number): Item => {
    const v = block.leaves[i];
    let est = estimates.get(v)!;
    // a non-scan leaf's own subtree costs the same in every tree: it is left out
    let cost = v.kind === 'scan' ? est.rows : 0;
    for (const g of leafGroups(block, i)) {
      cost += est.rows;
      est = selectEstimate(est, conjunction(g.exprs));
    }
    return { mask: 1 << i, tree: { leaf: idOf(v) }, est, cost };
  };
  const join = (a: Item, b: Item, orient = true): Item => {
    const cond = conjunction(joinConjuncts(block, a.mask, b.mask));
    const est = joinEstimate(a.est, b.est, cond);
    const { keys, residual } = splitJoin(cond, new Map(Object.entries(a.est.columns)), new Map(Object.entries(b.est.columns)));
    const { cost } = cheapestJoin(a.est.rows, b.est.rows, est.rows, keys.length > 0, !!residual && canOverflow(residual));
    // the larger input on the left: the hash join probes with it
    const [l, r] = orient && b.est.rows > a.est.rows ? [b, a] : [a, b];
    return { mask: a.mask | b.mask, tree: { join: [l.tree, r.tree] }, est, cost: a.cost + b.cost + cost };
  };
  const leaves = block.leaves.map((_, i) => leaf(i));

  let best: Item, method: BlockPlan['method'];
  if (n <= (options.dpLimit ?? DP_LIMIT)) {
    // number the vertices breadth first from vertex 0 (the graph is connected)
    const order = [0];
    for (let k = 0, seen = 1; k < order.length; k++)
      for (let m = adj[order[k]] & ~seen; m; m &= m - 1) {
        order.push(lowest(m));
        seen |= m & -m;
      }
    const position = new Map(order.map((v, i) => [v, i]));
    const renumbered = order.map(v => {
      let m = 0;
      for (let a = adj[v]; a; a &= a - 1) m |= 1 << position.get(lowest(a))!;
      return m;
    });
    const back = (set: number) => {
      let m = 0;
      for (let s = set; s; s &= s - 1) m |= 1 << order[lowest(s)];
      return m;
    };
    const table = new Map<number, Item>(leaves.map(x => [x.mask, x]));
    const pairs = csgCmpPairs(renumbered)
      .map(([a, b]) => [back(a), back(b)] as const)
      .sort((x, y) => bits(x[0] | x[1]) - bits(y[0] | y[1]));
    for (const [a, b] of pairs) {
      const item = join(table.get(a)!, table.get(b)!);
      const known = table.get(item.mask);
      if (!known || item.cost < known.cost) table.set(item.mask, item);
    }
    best = table.get(all)!;
    method = 'dpccp';
  } else {
    let items = leaves;
    while (items.length > 1) {
      let pick: { i: number; j: number; item: Item } | undefined;
      for (let i = 0; i < items.length; i++)
        for (let j = i + 1; j < items.length; j++) {
          if (!(neighbours(adj, items[i].mask) & items[j].mask)) continue;
          const item = join(items[i], items[j]);
          if (!pick || item.est.rows < pick.item.est.rows || (item.est.rows === pick.item.est.rows && item.cost < pick.item.cost))
            pick = { i, j, item };
        }
      items = [...items.filter((_, k) => k !== pick!.i && k !== pick!.j), pick!.item];
    }
    best = items[0];
    method = 'greedy';
  }

  // the block's current tree, if it is in the search space (no join without an edge between its sides)
  let legal = true;
  const ids = block.leaves.map(idOf);
  const current = (function walk(t: JoinTree): Item {
    if ('leaf' in t) return leaves[ids.indexOf(t.leaf)];
    const a = walk(t.join[0]),
      b = walk(t.join[1]);
    if (!(neighbours(adj, a.mask) & b.mask)) legal = false;
    return { ...join(a, b, false), tree: t };
  })(block.tree);
  const own = { tree: current.tree, cost: current.cost };
  if (legal && !(best.cost < current.cost * (1 - MARGIN)))
    return { tree: current.tree, cost: current.cost, rows: current.est.rows, method: 'current', current: own };
  return { tree: best.tree, cost: best.cost, rows: best.est.rows, method, current: own };
}

/** The planned blocks of a query: each reorderable block with its plan. */
export function planBlocks(fn: LogicalFn, options: { readonly dpLimit?: number } = {}) {
  const estimates = fn.get(cardinality);
  return blocksOf<LogicalValue>(fn, catalogOf(fn.module!))
    .filter(b => !b.refusal)
    .map(block => ({ block, plan: planBlock(block, estimates, options) }));
}
/** A join tree as text, a scan leaf by its alias: `(f ⋈ b) ⋈ (p ⋈ c)`. */
export function showTree(t: JoinTree, block: Block<LogicalValue>): string {
  const label = (id: string) => {
    const leaf = block.leaves.find(l => idOf(l) === id)!;
    return leaf.is('scan') ? leaf.alias : id;
  };
  const show = (t: JoinTree, top: boolean): string =>
    'leaf' in t ? label(t.leaf) : `${top ? '' : '('}${show(t.join[0], false)} ⋈ ${show(t.join[1], false)}${top ? '' : ')'}`;
  return show(t, true);
}

/** The planner's view of a query, as text: every block, its tree and cost, the tree chosen, or why it is refused. */
export function describeBlocks(fn: LogicalFn, options: { readonly dpLimit?: number } = {}): string[] {
  const estimates = fn.get(cardinality);
  return blocksOf<LogicalValue>(fn, catalogOf(fn.module!)).map(block => {
    const head = `block ${idOf(block.root)}, ${block.leaves.length} tables`;
    if (block.refusal) return `${head}: not reordered, ${block.refusal}`;
    const plan = planBlock(block, estimates, options);
    const lines = [`${head}, planned by ${plan.method === 'current' ? (block.leaves.length <= (options.dpLimit ?? DP_LIMIT) ? 'dpccp' : 'greedy') : plan.method}`];
    lines.push(`  as bound  ${showTree(plan.current.tree, block)}  [cost ${plan.current.cost}]`);
    lines.push(
      plan.method === 'current'
        ? '  kept: no tree is cheaper'
        : `  chosen    ${showTree(plan.tree, block)}  [cost ${plan.cost}, rows ${plan.rows}]`,
    );
    return lines.join('\n');
  });
}

/** The planner's join orders for a query: per block root id, its tree. */
export const planJoins = (fn: LogicalFn, options: { readonly dpLimit?: number } = {}): JoinOrders =>
  Object.fromEntries(planBlocks(fn, options).map(({ block, plan }) => [idOf(block.root), plan.tree]));

// ---------- the rebuild ----------

type Node = { op: 'select'; input: string; pred: Expr } | { op: 'join'; left: string; right: string; cond: Expr };

/** A block rebuilt on `tree`, as operator records by id (the root first), its ids chosen as described above. */
function rebuildBlock(block: Block<LogicalValue>, tree: JoinTree, used: Set<string>): Map<string, Node> {
  const index = new Map(block.leaves.map((l, i) => [idOf(l), i]));
  const maskOf = (t: JoinTree): number => ('leaf' in t ? 1 << index.get(t.leaf)! : maskOf(t.join[0]) | maskOf(t.join[1]));
  const rootId = idOf(block.root);
  // old joins by the leaves they cover
  const oldJoins = new Map<number, string>();
  (function visit(t: JoinTree, v: LogicalValue) {
    if (v.kind === 'select') return visit(t, v.args[0]);
    if (v.kind === 'join' && 'join' in t) {
      oldJoins.set(maskOf(t), idOf(v));
      visit(t.join[0], v.args[0]);
      visit(t.join[1], v.args[1]);
    }
  })(block.tree, block.root);
  const fresh = (base: string) => {
    let k = 1;
    while (used.has(`${base}.${k}`)) k++;
    used.add(`${base}.${k}`);
    return `${base}.${k}`;
  };
  // join ids: the root keeps the block's; a join covering an old join's leaves keeps its id; the rest take the
  // remaining old ids, in post-order
  const newJoins: JoinTree[] = [];
  (function collect(t: JoinTree) {
    if ('leaf' in t) return;
    collect(t.join[0]);
    collect(t.join[1]);
    newJoins.push(t);
  })(tree);
  const joinIds = new Map<JoinTree, string>([[tree, rootId]]);
  const taken = new Set([rootId]);
  for (const t of newJoins) {
    const id = oldJoins.get(maskOf(t));
    if (!joinIds.has(t) && id !== undefined && !taken.has(id)) (joinIds.set(t, id), taken.add(id));
  }
  const spare = [...oldJoins.values()].filter(id => !taken.has(id));
  for (const t of newJoins) if (!joinIds.has(t)) joinIds.set(t, spare.shift() ?? fresh(rootId));
  const nodes = new Map<string, Node>();
  const selectIds = new Set(block.interior.filter(v => v.kind === 'select' && v !== block.root).map(idOf));
  (function build(t: JoinTree): string {
    if ('leaf' in t) {
      let below = t.leaf;
      for (const g of leafGroups(block, index.get(t.leaf)!)) {
        const id = selectIds.has(g.origin) ? g.origin : fresh(g.origin);
        selectIds.delete(g.origin);
        nodes.set(id, { op: 'select', input: below, pred: conjunction(g.exprs) });
        below = id;
      }
      return below;
    }
    const [l, r] = t.join;
    const left = build(l),
      right = build(r);
    const id = joinIds.get(t)!;
    nodes.set(id, { op: 'join', left, right, cond: conjunction(joinConjuncts(block, maskOf(l), maskOf(r))) });
    return id;
  })(tree);
  return nodes;
}

/** A block's operators as the records `rebuildBlock` makes. */
const records = (block: Block<LogicalValue>) =>
  new Map(
    block.interior.map(v => [
      idOf(v),
      v.kind === 'select'
        ? ({ op: 'select', input: idOf(v.args[0]), pred: v.attrs.pred } as Node)
        : ({ op: 'join', left: idOf(v.args[0]), right: idOf(v.args[1]), cond: v.attrs.cond } as Node),
    ]),
  );
const sameRecords = (a: Map<string, Node>, b: Map<string, Node>) =>
  canonical(Object.fromEntries(a)) === canonical(Object.fromEntries(b));

/** Rebuild each block of a query on the tree `trees` gives its root; returns the ids of the blocks it changed. */
export function rebuild(fn: LogicalFn, trees: JoinOrders): string[] {
  const used = new Set(fn.values().flatMap(v => (v.name ? [v.name] : [])));
  const changed: string[] = [];
  for (const block of blocksOf<LogicalValue>(fn, catalogOf(fn.module!))) {
    const tree = trees[idOf(block.root)];
    if (!tree) continue;
    const nodes = rebuildBlock(block, tree, used);
    if (sameRecords(records(block), nodes)) continue;
    const byId = new Map<string, LogicalValue>(block.leaves.map(l => [idOf(l), l]));
    const old = new Map(block.interior.map(v => [idOf(v), v]));
    const b = fn.builder(block.root);
    // records in post-order: inputs are built first. Each new operator records the old operators whose conjuncts it
    // applies (a cross product: the old operator of its id, or the block's root), so its trace reaches the SQL text.
    const from = new Map<string, Set<LogicalValue>>();
    for (const c of block.conjuncts) {
      const k = canonical(c.expr);
      if (!from.has(k)) from.set(k, new Set());
      from.get(k)!.add(old.get(c.origin)!);
    }
    const originsOf = (id: string, e: Expr) => {
      const vs = new Set(conjuncts(e).flatMap(c => [...(from.get(canonical(c)) ?? [])]));
      return vs.size ? [...vs] : [old.get(id) ?? block.root];
    };
    const built = (id: string): LogicalValue => {
      const known = byId.get(id);
      if (known) return known;
      const n = nodes.get(id)!;
      const left = n.op === 'select' ? built(n.input) : built(n.left);
      const right = n.op === 'join' ? built(n.right) : undefined;
      b.origin(...originsOf(id, n.op === 'select' ? n.pred : n.cond));
      const v = n.op === 'select' ? b.select(left, { pred: n.pred }) : b.join(left, right!, { cond: n.cond });
      byId.set(id, v.named(id));
      return v;
    };
    const top = built(idOf(block.root));
    block.root.replaceWith(top);
    changed.push(idOf(block.root));
  }
  return changed;
}

/** The join-order pass: each reorderable block of each query rebuilt on the planner's tree. */
export const joinOrder = (options: { readonly dpLimit?: number } = {}) =>
  tk
    .pass('join-order')
    .doc({ summary: 'reorder the joins of each select-join block by DPccp and the cost table' })
    .run(fn => {
      const f = fn as LogicalFn;
      if (rebuild(f, planJoins(f, options)).length) tk.std.dce.applyTo(f);
    });

// ---------- operator choice ----------

/** The physical operator of each join and aggregate of a query, by value. */
export type PhysicalChoice = ReadonlyMap<LogicalValue, OperatorChoice>;

/** The operators by the cost table: the `cost` planner. */
export function physicalChoice(fn: LogicalFn): PhysicalChoice {
  const top = root<LogicalValue>(fn);
  const s = shapes(top, catalogOf(fn.module!)),
    est = fn.get(cardinality);
  const running = observesRunning(top, s);
  const out = new Map<LogicalValue, OperatorChoice>();
  for (const v of fn.values()) {
    if (v.kind === 'join') {
      const [l, r] = v.args;
      const { keys, residual } = splitJoin(v.attrs.cond, s.get(l)!.types, s.get(r)!.types);
      out.set(
        v,
        cheapestJoin(est.get(l)!.rows, est.get(r)!.rows, est.get(v)!.rows, keys.length > 0, !!residual && canOverflow(residual))
          .choice,
      );
    } else if (v.kind === 'aggregate') {
      const rows = est.get(v.args[0])!.rows;
      const exact = floatSum(v, s) && !running;
      // hashagg |in|; sortagg |in| and the sort that enforces its input's order
      out.set(v, { op: exact || rows + sortCost(rows) <= rows ? 'sortagg' : 'hashagg' });
    }
  }
  return out;
}

/** The fixed planners: `naive` (nested loops, sort aggregation) and `rule` (hash joins on keys, hash aggregation). */
export function fixedChoice(fn: LogicalFn, rule: boolean): PhysicalChoice {
  const top = root<LogicalValue>(fn);
  const s = shapes(top, catalogOf(fn.module!));
  const running = observesRunning(top, s);
  const out = new Map<LogicalValue, OperatorChoice>();
  for (const v of fn.values()) {
    if (v.kind === 'join') {
      const keyed = splitJoin(v.attrs.cond, s.get(v.args[0])!.types, s.get(v.args[1])!.types).keys.length > 0;
      out.set(v, rule && keyed ? { op: 'hashjoin', build: 'right' } : { op: 'nljoin' });
    }
    if (v.kind === 'aggregate') out.set(v, { op: rule && (!floatSum(v, s) || running) ? 'hashagg' : 'sortagg' });
  }
  return out;
}
