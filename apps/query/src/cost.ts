// cost.ts — cardinality estimation and the cost table.
//
// Estimation is System R's (Selinger et al., SIGMOD 1979) with the independence assumption. Every operator gets an
// estimate: its rows and, per column it produces, the distinct non-NULL values, the NULL fraction and a numeric
// range. A scan's distinct counts are the catalog's, bounded by the column's domain (two for BOOL, the integers of a
// declared range for INT). Distinct counts are capped by the rows after every operator except a join, which keeps its
// inputs': the estimated rows of a set of joined tables is then the product of the leaves' rows and of the
// selectivities of the conjuncts the set covers, whatever the join tree, which is what the join-order dynamic program
// needs (one cardinality per subset of tables).
//
// The cost of a physical plan is counted in rows touched, the quantities the executor's `work` adds operator by
// operator: with each node's true row count, `planCost` equals the executor's work, and the gap between an estimate
// and the work is the estimator's error.
//
// `cardinality` is the estimate as a toolkit analysis of a query function (logical or physical), cached by the
// function's revision.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Agg, Catalog, ColumnId, Expr, Table } from './model.ts';
import { canOverflow } from './expr.ts';
import { compare } from './values.ts';
import { postorder, root } from './plan.ts';
import type { PlanNode } from './plan.ts';

export interface ColumnEstimate {
  /** distinct non-NULL values */
  readonly ndv: number;
  /** fraction of NULLs */
  readonly nulls: number;
  readonly range?: readonly [number, number];
}
export interface NodeEstimate {
  readonly rows: number;
  readonly columns: Readonly<Record<ColumnId, ColumnEstimate>>;
}
/** A query's estimates, by operator. */
export type Estimates = ReadonlyMap<PlanNode, NodeEstimate>;

/** The selectivity of a predicate the table does not cover. */
const OTHER = 1 / 3;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const MIRROR = { '<': '>', '<=': '>=', '>': '<', '>=': '<=', '=': '=', '<>': '<>' } as const;

function rangeFraction(op: '<' | '<=' | '>' | '>=', [lo, hi]: readonly [number, number], c: number): number {
  if (hi === lo) return Number(op === '<' ? lo < c : op === '<=' ? lo <= c : op === '>' ? lo > c : lo >= c);
  return clamp(op === '<' || op === '<=' ? (c - lo) / (hi - lo) : (hi - c) / (hi - lo));
}

function comparison(e: Extract<Expr, { kind: 'cmp' }>, cols: NodeEstimate['columns']): number {
  let [a, b] = e.args,
    op: keyof typeof MIRROR = e.op;
  if (a.kind === 'lit') [a, b, op] = [b, a, MIRROR[op]];
  if (a.kind !== 'col') return OTHER;
  const ca = cols[a.id];
  if (b.kind === 'col') {
    const cb = cols[b.id];
    return op === '=' && ca && cb ? 1 / Math.max(1, ca.ndv, cb.ndv) : OTHER;
  }
  if (!ca || b.kind !== 'lit') return OTHER;
  const live = 1 - ca.nulls,
    ndv = Math.max(1, ca.ndv);
  if (op === '=') return live / ndv;
  if (op === '<>') return live * (1 - 1 / ndv);
  return ca.range && typeof b.value === 'number' ? live * rangeFraction(op, ca.range, b.value) : OTHER;
}

/** The estimated fraction of rows on which `e` is true. */
export function selectivity(e: Expr, cols: NodeEstimate['columns']): number {
  return truthFraction(e, cols, true);
}

/** A NOT keeps only rows on which its input is false. SQL's unknown contributes to neither fraction. */
function truthFraction(e: Expr, cols: NodeEstimate['columns'], truth: boolean): number {
  switch (e.kind) {
    case 'lit':
      return Number(e.value === truth);
    case 'col': {
      const c = cols[e.id];
      const yes = c ? 1 / Math.max(1, c.ndv) : OTHER;
      return (1 - (c?.nulls ?? 0)) * (truth ? yes : 1 - yes);
    }
    case 'cmp': {
      const [left, right] = e.args;
      if (left.kind === 'lit' && right.kind === 'lit')
        return Number(compare(e.op, left.value, right.value) === (truth ? 'true' : 'false'));
      if (e.args.some(arg => arg.kind === 'lit' && arg.value === null)) return 0;
      const yes = comparison(e, cols);
      if (truth) return yes;
      const live = e.args.reduce((fraction, arg) => fraction * (arg.kind === 'col' ? 1 - (cols[arg.id]?.nulls ?? 0) : 1), 1);
      return Math.max(0, live - yes);
    }
    case 'and':
    case 'or': {
      const requiresAll = (e.kind === 'and') === truth;
      return e.args.reduce(
        (fraction, arg) => {
          const next = truthFraction(arg, cols, truth);
          return requiresAll ? fraction * next : fraction + next - fraction * next;
        },
        requiresAll ? 1 : 0,
      );
    }
    case 'not':
      return truthFraction(e.arg, cols, !truth);
    case 'isnull': {
      const c = e.arg.kind === 'col' ? cols[e.arg.id] : undefined;
      const nulls = c ? c.nulls : OTHER;
      return e.negated === truth ? 1 - nulls : nulls;
    }
    default:
      return truth ? OTHER : 1 - OTHER;
  }
}

/** The estimate with `rows` rows and every distinct count capped by them. */
function capped(columns: NodeEstimate['columns'], rows: number): NodeEstimate {
  return {
    rows,
    columns: Object.fromEntries(Object.entries(columns).map(([id, c]) => [id, { ...c, ndv: Math.min(c.ndv, rows) }])),
  };
}
const computed = (rows: number): ColumnEstimate => ({ ndv: rows, nulls: 0 });

/** The distinct values a column's type allows: two for BOOL, the integers of a declared range for INT. */
function domainSize(table: Table, column: string): number {
  const type = table.columns.find(c => c.name === column)?.type;
  const range = table.stats.range[column];
  return type === 'bool' ? 2 : type === 'int' && range ? Math.floor(range[1]) - Math.ceil(range[0]) + 1 : Infinity;
}
export function scanEstimate(table: Table, alias: string, columns: readonly string[]): NodeEstimate {
  const { rows, ndv, nulls, range } = table.stats;
  return capped(
    Object.fromEntries(
      columns.map(c => [
        `${alias}.${c}`,
        { ndv: Math.min(ndv[c] ?? rows, domainSize(table, c)), nulls: nulls[c] ?? 0, ...(range[c] ? { range: range[c] } : {}) },
      ]),
    ),
    rows,
  );
}
export function selectEstimate(input: NodeEstimate, pred: Expr): NodeEstimate {
  return capped(input.columns, input.rows * selectivity(pred, input.columns));
}
/** A join keeps its inputs' distinct counts (see above). */
export function joinEstimate(left: NodeEstimate, right: NodeEstimate, cond: Expr): NodeEstimate {
  const columns = { ...left.columns, ...right.columns };
  return { rows: left.rows * right.rows * selectivity(cond, columns), columns };
}
function aggregateEstimate(input: NodeEstimate, group: readonly ColumnId[], aggs: readonly Agg[]): NodeEstimate {
  const rows = group.length ? Math.min(input.rows, group.reduce((p, g) => p * (input.columns[g]?.ndv ?? input.rows), 1)) : 1;
  return capped(
    Object.fromEntries([
      ...group.map(g => [g, input.columns[g] ?? computed(rows)] as const),
      ...aggs.map(a => [a.id, computed(rows)] as const),
    ]),
    rows,
  );
}

/** The condition a hash or merge join evaluates: its keys' equalities and its residual. */
export function keyCondition(keys: readonly (readonly [Expr, Expr])[], residual?: Expr): Expr {
  const args: Expr[] = keys.map(args => ({ kind: 'cmp', op: '=', args }));
  return { kind: 'and', args: residual ? [...args, residual] : args };
}

/** Every operator's estimate, for a logical or a physical plan (the physical operators rename the logical ones). */
export function estimatePlan(top: PlanNode, catalog: Catalog): Estimates {
  const out = new Map<PlanNode, NodeEstimate>();
  for (const v of postorder(top)) {
    const a = v.attrs;
    const input = () => out.get(v.args[0])!;
    let e: NodeEstimate;
    switch (v.kind) {
      case 'scan':
      case 'seqscan':
        e = scanEstimate(catalog.tables[a.table], a.alias, a.columns);
        break;
      case 'select':
      case 'filter':
        e = selectEstimate(input(), a.pred);
        break;
      case 'join':
      case 'nljoin':
        e = joinEstimate(input(), out.get(v.args[1])!, a.cond);
        break;
      case 'hashjoin':
      case 'mergejoin':
        e = joinEstimate(input(), out.get(v.args[1])!, keyCondition(a.keys, a.residual));
        break;
      case 'project': {
        const i = input();
        e = {
          rows: i.rows,
          columns: Object.fromEntries(
            a.exprs.map((x: { id: string; expr: Expr }) => [x.id, (x.expr.kind === 'col' && i.columns[x.expr.id]) || computed(i.rows)]),
          ),
        };
        break;
      }
      case 'aggregate':
      case 'hashagg':
      case 'sortagg':
        e = aggregateEstimate(input(), a.group, a.aggs);
        break;
      case 'distinct':
      case 'hashdistinct': {
        const i = input();
        const all = Object.values(i.columns).reduce((p, c) => p * Math.max(1, c.ndv), 1);
        e = capped(i.columns, Math.min(i.rows, all));
        break;
      }
      case 'sort':
        e = input();
        break;
      case 'limit': {
        const i = input();
        e = capped(i.columns, Math.min(a.count, i.rows));
        break;
      }
      default:
        throw new Error(`no estimate for a ${v.kind}`);
    }
    out.set(v, e);
  }
  return out;
}

/** The catalog of the module a function belongs to. */
const catalogOfFn = (fn: { module: { meta: Record<string, any> } | null }): Catalog => fn.module!.meta.catalog;

/** The cardinality estimates of a query function, logical or physical: an analysis, cached by revision. */
export const cardinality = tk.analysis('cardinality', fn => estimatePlan(root<PlanNode>(fn), catalogOfFn(fn)));

// ---------- the cost table: rows touched, as the executor's work counts them ----------

/** A sort of `n` rows: n·⌈log₂ n⌉ comparisons, none for zero or one row. */
export const sortCost = (n: number) => (n > 1 ? n * Math.ceil(Math.log2(n)) : 0);

/**
 * A join of `l` and `r` rows giving `out`: `nljoin` |L|·|R|; `hashjoin` 2|build| + |probe| + |out|; `mergejoin`
 * |L| + |R| + |out|. A residual that can raise is evaluated strictly on every pair by a hash or merge join: |L|·|R|.
 */
export function joinCost(
  op: 'nljoin' | 'hashjoin' | 'mergejoin',
  l: number,
  r: number,
  out: number,
  build: 'left' | 'right' = 'right',
  strictResidual = false,
): number {
  if (op === 'nljoin') return l * r;
  const strict = strictResidual ? l * r : 0;
  if (op === 'mergejoin') return l + r + out + strict;
  return (build === 'left' ? 2 * l + r : 2 * r + l) + out + strict;
}

/** A node's rows and its own cost (not its inputs'). */
export interface Estimate {
  readonly rows: number;
  readonly cost: number;
}
export interface PlanCost {
  readonly total: number;
  readonly nodes: ReadonlyMap<PlanNode, Estimate>;
}

/**
 * The cost of a physical plan: the sum over its operators, in post-order, of the cost table, on the estimator's rows
 * or on the rows `rowsOf` gives (with every node's true row count on a database, the total is the executor's work).
 */
export function planCost(fn: { entry: any; module: any }, rowsOf?: (v: PlanNode) => number): PlanCost {
  const top = root<PlanNode>(fn);
  const estimates = rowsOf ? undefined : estimatePlan(top, catalogOfFn(fn));
  const rows = rowsOf ?? ((v: PlanNode) => estimates!.get(v)!.rows);
  const order = postorder(top);
  // the executor sorts a merge join's enforcers only when both of the join's inputs have rows
  const idle = new Set<PlanNode>();
  for (const v of order)
    if (v.kind === 'mergejoin' && (rows(v.args[0]) === 0 || rows(v.args[1]) === 0))
      for (const side of v.args) if (side.kind === 'sort' && side.attrs.enforcer) idle.add(side);
  const nodes = new Map<PlanNode, Estimate>();
  let total = 0;
  for (const v of order) {
    const out = rows(v);
    const a = v.attrs;
    let cost: number;
    switch (v.kind) {
      case 'seqscan':
        cost = out;
        break;
      case 'nljoin':
      case 'hashjoin':
      case 'mergejoin':
        cost = joinCost(
          v.kind,
          rows(v.args[0]),
          rows(v.args[1]),
          out,
          v.kind === 'hashjoin' ? a.build : undefined,
          v.kind !== 'nljoin' && !!a.residual && canOverflow(a.residual),
        );
        break;
      case 'sort':
        cost = idle.has(v) ? 0 : sortCost(rows(v.args[0]));
        break;
      case 'limit':
        cost = Math.min(a.count, rows(v.args[0]));
        break;
      default:
        cost = rows(v.args[0]);
    }
    nodes.set(v, { rows: out, cost });
    total += cost;
  }
  return { total, nodes };
}
